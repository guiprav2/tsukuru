// node --test tests/*.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import Module from '../core/module.js';
import Stack from '../core/stack.js';

let sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function setup() {
  let log = [], shown = [];
  let kind = (name, extra = {}) => {
    let Kind = class extends Module {
      enter() { log.push(`${name} enter`); return `${name} root`; }
      async pause() { await sleep(5); log.push(`${name} pause`); }
      resume() { log.push(`${name} resume, showing ${shown.at(-1)}`); }
      exit() { log.push(`${name} exit`); }
      reset() { log.push(`${name} reset`); }
    };
    Object.assign(Kind.prototype, extra);
    return Kind;
  };
  let stack = new Stack({ make: (Kind, props) => new Kind(null, props), show: root => shown.push(root) });
  return { log, shown, kind, stack };
}

test('push pauses the one below, and pop restores its root before resuming it', async () => {
  let { log, shown, kind, stack } = setup();
  await stack.push(kind('a'));
  await stack.push(kind('b'));
  assert.deepEqual(log, ['a enter', 'a pause', 'b enter']);
  await stack.pop();
  assert.deepEqual(log.slice(3), ['b exit', 'a resume, showing a root']);
  assert.deepEqual(shown, ['a root', 'b root', 'a root']);
});

test('changes at the same time take turns', async () => {
  let { log, kind, stack } = setup();
  await Promise.all([stack.push(kind('a')), stack.push(kind('b')), stack.push(kind('c'))]);
  assert.deepEqual(log, ['a enter', 'a pause', 'b enter', 'b pause', 'c enter']);
  assert.equal(stack.list.length, 3);
});

test('modules without the optional methods work', async () => {
  let { stack } = setup();
  class Bare { enter() { return 'bare'; } }
  await stack.push(Bare);
  await stack.push(Bare);
  await stack.pop();
  await stack.reset();
  assert.equal(stack.list.length, 1);
});

test('run gives the result, and what a pop takes along gives nothing', async () => {
  let { kind, stack } = setup();
  await stack.push(kind('a'));
  let b = stack.run(kind('b')), c = stack.run(kind('c'));
  await stack.queue;
  await stack.pop('done', stack.list[1]);
  assert.deepEqual(await Promise.all([b, c]), ['done', undefined]);
  assert.equal(stack.list.length, 1);
});

test('a module that fails to enter leaves the one below running', async () => {
  let { log, kind, stack } = setup();
  await stack.push(kind('a'));
  await assert.rejects(stack.push(kind('b', { enter() { throw new Error('no') } })), /no/);
  assert.equal(stack.list.length, 1);
  assert.equal(log.at(-1), 'a resume, showing a root');
  await stack.push(kind('c'));
  assert.equal(stack.list.length, 2);
});

test('replace swaps the top without resuming the one below', async () => {
  let { log, kind, stack } = setup();
  await stack.push(kind('a'));
  await stack.push(kind('b'));
  await stack.replace(kind('c'));
  assert.deepEqual(log.slice(3), ['b exit', 'c enter']);
  assert.equal(stack.list.length, 2);
});

test('replace takes the place of the first module too', async () => {
  let { log, kind, stack } = setup();
  let a = await stack.push(kind('a'));
  await stack.replace(kind('b'), {}, a);
  assert.deepEqual(log.slice(1), ['a exit', 'b enter']);
  assert.equal(stack.list.length, 1);
});

test('reset exits all but the first, top first, and starts it over without its old timers', async () => {
  let { log, kind, stack } = setup(), late = 0;
  let a = await stack.push(kind('a'));
  a.setTimeout(() => late++, 20);
  await stack.push(kind('b'));
  await stack.push(kind('c'));
  log.length = 0;
  await stack.reset();
  assert.deepEqual(log, ['c exit', 'b exit', 'a reset']);
  a.setTimeout(() => (late += 10), 5);
  await sleep(50);
  assert.equal(late, 10);
  await assert.rejects(stack.pop(), /first module/);
});

test('timers stand still while paused, go on with the time they had left, and end on exit', async () => {
  let { kind, stack } = setup(), fired = [];
  let a = await stack.push(kind('a'));
  a.setTimeout(() => fired.push('once'), 60);
  a.setInterval(() => fired.push('tick'), 40);
  await sleep(20);
  let b = await stack.push(kind('b'));
  b.setInterval(() => fired.push('b'), 10);
  await sleep(100);
  assert.ok(!fired.includes('once') && !fired.includes('tick'));
  await stack.pop();
  let count = fired.length;
  await sleep(25);
  assert.ok(fired.includes('tick') && !fired.includes('once'));
  await sleep(35);
  assert.ok(fired.includes('once'));
  assert.equal(fired.filter(x => x === 'b').length, fired.slice(0, count).filter(x => x === 'b').length);
  await stack.clear();
});

test('a timer can clear itself, and wait() counts only running time', async () => {
  let { kind, stack } = setup(), n = 0;
  let a = await stack.push(kind('a')), id = a.setInterval(() => ++n === 2 && a.clearInterval(id), 5);
  await sleep(50);
  assert.equal(n, 2);
  let done = false;
  a.wait(20).then(() => (done = true));
  await stack.push(kind('b'));
  await sleep(40);
  assert.equal(done, false);
  await stack.pop();
  await sleep(40);
  assert.equal(done, true);
});
