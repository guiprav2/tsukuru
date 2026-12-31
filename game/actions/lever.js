// The heart, then the north one, then the one that remains. See the diagrams on the wall. "Beneath the green stairs" is
// the lever right under them.
let ORDER = ['heart', 'north', 'south'];

export default async event => {
  event.preventDefault(); // it changes states by itself
  let s = event.detail;
  let { which } = s.params, pulled = (s.vars.levers ||= []);
  if (s.flags.gate_2) return s.say(null, 'The lever has done its work.');
  if (pulled.includes(which)) return s.say(null, 'It is down already, and humming.');
  s.sfx('lever');
  s.state('Lever ' + which, 'Pulled');
  pulled.push(which);
  await s.wait(300);
  if (which !== ORDER[pulled.length - 1]) {
    s.sfx('wrong');
    await s.wait(500);
    for (let x of ORDER) s.state('Lever ' + x, 'Up');
    s.vars.levers = [];
    await s.say(null, 'Something groans under the floor, and every lever snaps back up.');
    if (!s.flags.lever_hint) {
      s.set('lever_hint');
      await s.say('tock', 'A fine try! Have you considered the correct order? It is written on the walls, for people who enjoy cheating.');
    }
    return;
  }
  if (pulled.length < 3) return s.toast('Below, one great gear begins to turn.');
  s.look({ x: 780, y: 230 });
  await s.wait(700);
  s.sfx('gate');
  s.state('Gate', 'Open');
  s.set('gate_2');
  await s.wait(800);
  await s.say('tock', 'This tower used to be so lively! Tick, tock, tick, tock… and then they all stopped.', 'Why did they stop?');
  await s.say('kael', 'Tock? What happened here?');
  await s.say('tock', 'Hee! Hee hee! Look, stairs!');
  s.look(null);
};
