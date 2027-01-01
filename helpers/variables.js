// Variables of models: what a model can have in several ways at once, such as what a character holds in each hand.
//   variables: [{ name: 'Right Hand', values: ['Empty', 'Iron Sword', ...], value: the usual one, the first if not given }, ...]
//   if: { 'Right Hand': ['Iron Sword'] }   on a part, group, glow or model in a model: it's only there while each of those variables has one of
//     its values there. That's on top of `when`, since states and animations go on whatever the variables are.
// Whoever shows a model keeps `values`, { [name]: value }, for it: sprites and boxes in rooms, and models in models. Whatever isn't in there is as
// usual, and so is what the model doesn't know (any more).
let same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// The value of each variable: { [name]: value }
export let valuesOf = ({ variables = [] }, values) => Object.fromEntries(variables.map(v => { let want = values && Object.hasOwn(values, v.name) ? values[v.name] : undefined; return [v.name, v.values.includes(want) ? want : v.values.includes(v.value) ? v.value : v.values[0]]; }));
// Only those that the model knows, and that aren't as usual, or undefined if none is left: what's worth keeping
export function unusual(model, values) {
  let usual = valuesOf(model), list = Object.entries(valuesOf(model, values)).filter(([k, v]) => v !== usual[k]);
  return list.length ? Object.fromEntries(list) : undefined;
}
export let allows = (part, now) => !part.if || Object.entries(part.if).every(([name, list]) => !Object.hasOwn(now, name) || list.includes(now[name]));

// The model with only the parts that are there with these values, and no variables left. The same object each time, as meshes are kept by that.
let known = new WeakMap(), origins = new WeakMap();
export function withValues(model, values) {
  if (!model?.variables?.length) return model;
  let now = valuesOf(model, values), key = JSON.stringify(Object.values(now)), all = known.get(model) || known.set(model, new Map()).get(model);
  if (!all.has(key)) {
    let seen = new Map(); // characters have the same parts in every pose, and have to go on sharing them
    let only = parts => { let left = parts.filter(p => allows(p, now)).map(one); return same(left, parts) ? parts : left; };
    let one = p => { if (!p.parts) return p; if (!seen.has(p)) { let parts = only(p.parts); seen.set(p, parts === p.parts ? p : { ...p, parts }); } return seen.get(p); };
    let { variables, ...rest } = model, out = { ...rest, parts: only(model.parts) };
    all.set(key, out), origins.set(out, model);
  }
  return all.get(key);
}
// The model that one of those was made from, or itself
export let wholeOf = model => origins.get(model) || model;

// From files, which can come from anyone. ok, label: as in cleanModel (helpers/model.js)
export function cleanVariables(list, { ok, label }) {
  ok(Array.isArray(list), 'Its variables');
  let names = new Set();
  return list.map(v => {
    let name = label(v?.name, "A variable's name");
    ok(name && !names.has(name), `Its variables, which all need a name of their own: ${name || 'one has none'}. That`), names.add(name);
    ok(Array.isArray(v.values) && v.values.length, `The values of ${name}`);
    let values = v.values.map(x => label(x, `The values of ${name}`));
    ok(values.every(Boolean) && new Set(values).size === values.length, `The values of ${name}, which all have to be different,`);
    let value = v.value === undefined || v.value === null ? values[0] : label(v.value, `The usual value of ${name}`);
    ok(values.includes(value), `The usual value of ${name}`);
    return { name, values, ...(value !== values[0] && { value }) };
  });
}
export function cleanIf(x, what, { ok, label }) {
  ok(x && typeof x === 'object' && !Array.isArray(x), `What ${what} depends on`);
  let out = Object.entries(x).map(([name, list]) => [label(name, `What ${what} depends on`), [...new Set([].concat(list).map(v => label(v, `What ${what} depends on`)))]]).filter(([name, list]) => name && list.length);
  return out.length ? Object.fromEntries(out) : undefined;
}
// What a sprite or a box keeps, without looking at its model: undefined if there's nothing right in it
export function cleanValues(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return undefined;
  let out = Object.entries(x).filter(([k, v]) => k.trim() && k.length <= 60 && typeof v === 'string' && v.trim() && v.length <= 60);
  return out.length ? Object.fromEntries(out) : undefined;
}

// Changes for the model editor, each giving a new model. Parts that say a name or a value follow when it gets another one.
let ordered = ({ variables: _, parts, ...rest }, variables, now = parts) => ({ ...rest, ...(variables.length && { variables }), parts: now });
let follow = (parts, fn) => { let out = parts.map(p => { let own = p.if ? fn(p.if) : p.if, inner = p.parts && p.type !== 'model' ? follow(p.parts, fn) : p.parts; if (own === p.if && inner === p.parts) return p; let { if: _, ...rest } = p; return { ...rest, ...(own && Object.keys(own).length && { if: own }), ...(p.parts && { parts: inner }) }; }); return same(out, parts) ? parts : out; };
let freeName = (name, taken) => { let out = name; for (let i = 2; taken.includes(out); i++) out = `${name} ${i}`; return out; };
export function addVariable(model, { name, values = ['Empty'], value } = {}) {
  let list = model.variables || [];
  return ordered(model, [...list, { name: name || freeName('Variable', list.map(v => v.name)), values, ...(value !== undefined && { value }) }]);
}
export function setVariable(model, name, { name: to = name, ...change }) {
  let list = model.variables.map(v => (v.name === name ? { ...v, ...change, name: to } : v));
  return ordered(model, list, to === name ? model.parts : follow(model.parts, x => (Object.hasOwn(x, name) ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k === name ? to : k, v])) : x)));
}
// Parts that depended on it are always there from then on
export let removeVariable = (model, name) => ordered(model, model.variables.filter(v => v.name !== name), follow(model.parts, x => { if (!Object.hasOwn(x, name)) return x; let { [name]: _, ...rest } = x; return rest; }));
export function addValue(model, name, value) {
  let { values } = model.variables.find(v => v.name === name);
  return setVariable(model, name, { values: [...values, value || freeName('Value', values)] });
}
export function renameValue(model, name, from, to) {
  let v = model.variables.find(v => v.name === name), out = setVariable(model, name, { values: v.values.map(x => (x === from ? to : x)), ...(v.value === from && { value: to }) });
  return { ...out, parts: follow(out.parts, x => (x[name]?.includes(from) ? { ...x, [name]: x[name].map(y => (y === from ? to : y)) } : x)) };
}
// What was only there with that one is kept, and never shows until it gets another
export function removeValue(model, name, value) {
  let v = model.variables.find(v => v.name === name), out = setVariable(model, name, { values: v.values.filter(x => x !== value) });
  return { ...out, variables: out.variables.map(x => { if (x.name !== name || x.value !== value) return x; let { value: _, ...rest } = x; return rest; }) };
}
// Has a part be there with a value or not. With none left, it's there with all of them
export function toggleIf(part, name, value) {
  let was = part.if?.[name] || [], now = was.includes(value) ? was.filter(x => x !== value) : [...was, value], { if: _, ...rest } = part, { [name]: gone, ...others } = part.if || {}, all = now.length ? { ...others, [name]: now } : others;
  return Object.keys(all).length ? { ...rest, if: all } : rest;
}
