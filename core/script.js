// What a room's scripts can do. Those are the functions of what rectangles, characters and rooms do, which get an event (helpers/room_events.js)
// with this as its detail:
//   export default async event => {
//     let s = event.detail;
//     if (s.has('key')) return;                                          // what usually happens: the door opens, or the portal takes them through
//     event.preventDefault();                                            // not this time
//     event.target.setState('Rattling');                                 // any state it has, or none
//     await s.say(null, "It's locked.");
//   }
// Kits add more of their own (kits/<name>/index.js).
//   s.params, s.from, s.button       as set in the room, the rectangle or character it belongs to, and what was pressed
//   s.event, s.target                the event, and what it happened to
//   s.play, s.flags, s.vars          the game's state, all of it saved
//   await s.say(who, text, ...)      someone says it. More texts are more pages. who can be null
//                                    Whatever shows text takes { font: 'Pirata One' } last, instead of the game's font
//   await s.tell(text, ...)          the narrator, without fading the room in first
//   await s.choose(who, text, [..])  gives the index of the choice picked, or -1 for L
//   s.set(flag, on = true)           characters whose conditions change come and go when the script is done, or on s.cast()
//   s.state(name), s.state(name, x)  what state a thing is in, and changing that
//   s.effect(name, { kind, x, y, w, h, color, strength })     a light (helpers/ambience.js) while in this room. null ends it.
//                                    It's in px of the picture, which s.spot(x, y) gives as [x, y] for a place on the floor.
//                                    s.height(x, y) is how high the ground is there, in an isometric room. Where there's a
//                                    bridge, both go by its top, or by the ground under it with 0 as a third argument
//   await s.go(room, { at, dir })    to another room. End the script after it
//   await s.walk(who, [dir, px], …)  someone, or 'hero', walks. s.face(who, dir) turns them. dir is
//                                    down, right, up, left, or between two, as down-right, or whole degrees from down (helpers/ways.js)
//   await s.add({ name, sheet, x, y, .. }), s.leave(who)  someone who's only in this scene. s.change(who, {...}) changes how
//                                    they are: x, y, up (their ground's height, to put them under a bridge: 0), dir, height, lying, float (px up), filter (CSS), alpha, z (depth), solid
//   await s.vary(who, { 'Right Hand': 'Iron Sword' })   changes variables of a 3D model (helpers/variables.js), such as what someone
//                                    holds. 'hero' and those with a name keep it in all rooms, and in saved games: s.play.values
//   await s.wait(ms), s.fade(dark, ms), s.toast(text, { font }), s.sfx(name), s.music(name), s.look(who or {x, y} or null)
//   s.join(who), s.part(who)         someone follows the hero, or stops
//   await s.run(path, params)        another script, for the same event and target. If it prevents the default, so does this one

export function makeScript(room, { from = null, target = null, params = {}, button = null } = {}) {
  let { engine } = room, light = () => room.dark && room.fade(false);
  let person = who => (who === 'hero' ? room.hero : typeof who === 'string' ? room.scene.person(who) : who) || (() => { throw new Error(`there's nobody called "${who}" in ${room.scene.id}`); })();
  let talk = (lines, more) => engine.run('core/tsu_dialog.js', { lines, ...more });
  // Splits what follows the texts, like { font }, off them
  let split = texts => (typeof texts.at(-1) === 'object' && texts.at(-1) ? [texts.slice(0, -1), texts.at(-1)] : [texts, {}]);
  let s = {
    engine, room, from, target, params, button, event: null,
    get play() { return engine.play; },
    get flags() { return engine.play.flags; },
    get vars() { return engine.play.vars; },
    get hero() { return room.hero; },
    say: async (who, ...rest) => { let [texts, { font }] = split(rest); await light(); await talk(texts.map(text => ({ who, text })), { font }); },
    tell: (...rest) => { let [texts, { font }] = split(rest); return talk(texts.map(text => ({ who: null, text })), { font }); },
    choose: async (who, text, choices, { start = 0, font } = {}) => { await light(); return talk([{ who, text }], { choices, start, font, cancel: -1 }); },
    set: (flag, on = true) => { if (on) engine.play.flags[flag] = on; else delete engine.play.flags[flag]; },
    cast: () => room.scene.cast(),
    state: (name, to) => (to === undefined ? room.scene.stateOf(name) : room.scene.setState(name, to)),
    forget: name => { delete room.scene.states[name]; }, // so that it's as at first when the hero is back
    effect: (name, effect) => room.scene.effect(name, effect),
    spot: (x, y, up) => room.scene.spot(x, y, up),
    height: (x, y, up) => room.scene.heightAt(x, y, up),
    go: (id, how) => room.go(id, how),
    face: (who, dir) => { let p = person(who); p.dir = dir; room.scene.show(p); },
    walk: async (who, ...legs) => {
      await light();
      let p = person(who), speed = 128;
      for (let [dir, px, fast = 1] of legs) {
        let left = px;
        await new Promise(done => room.walkers.push(ms => {
          if (!room.scene.people.includes(p)) return done(), true;
          let far = Math.min(left, (speed * fast * ms) / 1000);
          room.scene.move(p, dir, far, { through: !p.careful });
          left -= far;
          p.walking = left > 0.01;
          p.moved = true;
          room.scene.show(p);
          if (p === room.hero) room.lead(ms);
          if (p.walking) return false;
          done();
          return true;
        }));
      }
      if (p === room.hero) room.inside = new Set(room.touching()), room.stand();
    },
    // Without a sheet, the one of that name in game/characters.yaml
    add: async who => room.scene.add({ ...(who.sheet ? {} : (({ sheet, height }) => ({ sheet, height }))((await engine.table('characters'))[who.like || who.name])), ...who }),
    change: (who, how) => { let p = person(who); room.scene.show(Object.assign(p, ('x' in how || 'y' in how) && { up: undefined }, how)); if ('x' in how || 'y' in how || 'solid' in how) p.moved = true; },
    vary: async (who, values) => { let p = person(who); if (!p.model) throw new Error('only 3D models have variables'); if (p.name) (engine.play.values ||= {})[p.name] = { ...engine.play.values[p.name], ...values }; await room.scene.vary(p, values); },
    leave: who => room.scene.leave(person(who)),
    person,
    wait: ms => room.wait(ms),
    fade: (dark = true, ms) => room.fade(dark, ms),
    toast: (text, how) => room.say(text, how),
    sfx: name => engine.sfx(name),
    music: (name, how) => engine.music(name, how),
    look: who => { room.focus = who ? (typeof who === 'string' ? person(who) : who) : null; },
    join: async who => {
      if ((engine.play.followers ||= []).includes(who)) return;
      engine.play.followers.push(who);
      await room.follow(who);
    },
    part: who => {
      engine.play.followers = (engine.play.followers || []).filter(x => x !== who);
      let p = room.followers.find(x => x.name === who);
      room.followers = room.followers.filter(x => x !== p);
      if (p) room.scene.leave(p);
    },
    run: async (path, params = {}) => { if (!(await room.script(path, { type: s.event.type, from, target, params, button }))) s.event.preventDefault(); },
  };
  for (let kit of engine.kits) kit.script?.(s);
  return s;
}
