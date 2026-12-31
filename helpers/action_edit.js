// What things do in the room builder (helpers/room_events.js): the primary button (K, or Enter) in front of them, and the "Actions" panel, which says what
// selected rectangles, or the selected sprite, do in a game. Scripts themselves only run in games, so here everything does what it does by default.
import { stepOf } from './characters.js';
import { ACTIONS, cleanExtras, parse } from './room_extras.js';
import { apart, nextOf, reached, switches } from './room_events.js';
import { dump, load } from './yaml.js';

let TEXTS = ['name', ...ACTIONS, 'when'], KEYS = [...TEXTS, 'params', 'fixed'];

export let actionState = {
  acting: { on: false, label: '', name: '', onprimary: '', ontouch: '', onlook: '', when: '', params: '', switches: true, several: false, wrong: '' }, // for the page. several: whether it has states to switch
};

export let actionParts = {
  // Switches what a sprite is in front of, with everything of that name, and gives it, or null. As with portals, the walk goes on
  _primary(sprite) {
    let { layers } = this.state, walk = this._walk?.sprite === sprite ? this._walk : sprite, { ground, places } = this._heights(), way = stepOf(this._view, sprite.sheet, sprite.dir);
    let at = { x: walk.x, y: walk.y, up: this._groundAt(walk.x, walk.y, walk.up) }, rects = layers.flatMap(l => l.rects);
    let it = reached(rects, at, way, r => switches(r) && !apart(ground, places, at, r))[0]?.it;
    if (!it) return null;
    let state = nextOf(it), { name } = it.states[state], list = it.name ? rects.filter(r => r.name === it.name && r.states?.some(s => s.name === name)) : [it];
    this._replace(new Map(list.map(r => [r, { ...r, state: r === it ? state : r.states.findIndex(s => s.name === name) }])));
    this._save();
    return { ...it, state };
  },
  _acts() { let { selected } = this.state; return selected.length ? selected : this._sprite ? [this._sprite] : []; },
  _actsOf: [],
  // For the page: whether there's anything to say what it does, after a look at what's selected now
  _seeActions() {
    let now = this._acts();
    if (now.length !== this._actsOf.length || now.some((x, i) => x !== this._actsOf[i])) this._refreshActions();
    return this.state.acting.on;
  },
  _refreshActions() {
    this._actsOf = this._acts();
    let { selected, acting } = this.state, list = this._acts(), one = (key, or) => (list.every(x => JSON.stringify(x[key]) === JSON.stringify(list[0][key])) ? (list[0]?.[key] ?? or) : or), params = one('params');
    Object.assign(acting, { on: !!list.length, label: selected.length > 1 ? `${selected.length} rectangles` : selected.length ? 'Rectangle' : 'Sprite', ...Object.fromEntries(TEXTS.map(k => [k, one(k, '')])), params: params ? dump(params).trim() : '', switches: !list.some(x => x.fixed), several: list.some(x => x.states?.length > 1), wrong: '' });
  },
  // Changes what there is to do of those selected, or of a sprite. null takes one away
  _setActions(values, sprite) {
    let given = Object.fromEntries(Object.entries(values).filter(([, x]) => x !== null)), clean = cleanExtras(given), wrong = Object.keys(given).filter(k => !(k in clean));
    if (wrong.length) throw new Error(`This can't be right: ${wrong.join(', ')}`);
    let change = x => { let next = { ...x, ...clean }; for (let [k, v] of Object.entries(values)) if (v === null) delete next[k]; return next; };
    if (!sprite && this.state.selected.length) this._replace(new Map(this.state.selected.map(r => [r, change(r)])));
    else { let s = sprite || this._sprite; for (let k of Object.keys(values)) if (values[k] === null) delete s[k]; Object.assign(s, clean); } // sprites are changed in place, as when they walk
    this._save(), this._refreshActions();
    return clean;
  },
};

export let actionActions = app => {
  let { state } = app;
  return {
    // Whatever the selected sprite is in front of
    primary: () => !!(app._sprite && app._primary(app._sprite)),
    // One field of the panel. '' takes it away
    setAction: (key, value) => {
      if (!KEYS.includes(key) || !app._acts().length) return;
      let { acting } = state, text = typeof value === 'string' ? value.trim() : value;
      try {
        if (key === 'params' && text) { try { text = load(text); } catch (err) { throw new Error(`The parameters aren't right: ${err.message.split('\n')[0]}`); } }
        if (key === 'when' && text && !parse(text)) throw new Error('A condition is like: sword & !festival');
        if (ACTIONS.includes(key) && text && !(key in cleanExtras({ [key]: text }))) throw new Error('A script is a path in the project, such as game/actions/door.js');
        if (key === 'params' && text && !cleanExtras({ params: text }).params) throw new Error('Parameters are lines such as "to: inn"');
        app._setActions({ [key]: text || null });
      } catch (err) { acting[key] = value, (acting.wrong = `${err.message}.`); }
    },
  };
};

export function actionOps(app, { fail }) {
  let { state } = app, sprite = id => (id === undefined ? app._sprite : state.sprites.find(s => s.id === id)) || fail(id === undefined ? 'No sprite is selected' : `There's no sprite ${id}`);
  return {
    'game.set': [`{sprite?, ${KEYS.map(k => k + '?').join(', ')}, about?} says what the selected rectangles do in a game, or what a sprite does, with sprite: its id. The first ones are paths of modules that export a function of one event (helpers/room_events.js), like "game/actions/door.js": onprimary runs on K or Enter in front of it, ontouch when the hero walks in, or goes through its portal, and onlook on J nearby. If it calls event.preventDefault(), its states don't switch, or its portal does nothing. fixed: true if K doesn't switch its states without a script either, for what only the story changes. params is an object for the scripts. when is a condition on the game's flags, like "sword & !festival". about describes what should be painted there. null removes one`, ({ sprite: id, ...a }) => {
      if (!state.room) fail('No room is open');
      let wrong = Object.keys(a).filter(k => ![...KEYS, 'about'].includes(k));
      if (wrong.length) fail(`game.set doesn't know ${wrong.join(', ')}`);
      if (id === undefined && !state.selected.length) fail('Nothing is selected');
      if (a.fixed === false) a.fixed = null;
      try { return app._setActions(a, id === undefined ? undefined : sprite(id)); } catch (err) { return fail(`${err.message}. See ops`); }
    }],
    'sprite.primary': ['{sprite?} presses the primary button (K, or Enter) for it: what it stands in front of and faces goes on to its next state, with everything of the same name. Scripts only run in games', a => {
      if (!state.room) fail('No room is open');
      let it = app._primary(sprite(a.sprite));
      return it ? { switched: { ...(it.name && { name: it.name }), x: it.x, y: it.y, w: it.w, h: it.h, state: it.states[it.state].name }, ...(it.onprimary && { script: it.onprimary }) } : { switched: null };
    }],
  };
}
