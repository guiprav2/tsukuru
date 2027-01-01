// Characters with a body: a mannequin, and what it wears, all in one model (helpers/model.js). Such a model also has:
//   body: { [proportion]: number }   only those that aren't usual, see PROPORTIONS. They bend everything on the body, clothes too, so all of it keeps fitting
//   wardrobe: [{ slot, name, hides: { [slot]: 'body' | 'all' } }]   the things that it can wear. hides: whether the body's own parts of a slot are gone
//     under it, or all that's worn there too, such as hair under a helmet
//     coats: [{ bone, swatch, thick, scale, top, bottom, across, only }]   cloth on the body itself: an area of a bone's own parts, between two edges. See COAT
//     heel and sole: for footwear, how many px the heels are higher than the toes, and how thick the sole is. The foot slopes, and all of them stands higher
//     colors: { [swatch]: '#rrggbb' }   what its swatches are colored like instead. The model's own `colors` are for the body, such as its skin
//   worn: { [slot]: name }           what it wears now
//   outfits: [{ name, worn }]        whole outfits, to put on at once
//   gait: { [trait]: number }        how it walks, see GAIT: what makeWalk made its walk from
//   poses: [{ name, turns: { [joint]: [forward, out, twist] }, up }]   each is one of the model's states, so animations go through them. In degrees
// and its parts may have:
//   bone: for a group, which part of the body it is, one of BONES. Those are in each other: hips > torso > neck > head, and so on. Its `at` is the
//     joint that it turns around. Limbs hang down from theirs, straight, and the head and the torso stand up.
//   slot: where on the body it is. item: the thing in the wardrobe that it belongs to. Without an item, it's the body's own.
//   only: 'left' or 'right'. Limbs are made once, on the x+ side, which is the left one, and the other side is their mirror image.
// What everyone else gets is dress(model): an ordinary model, whose states are its poses. Nothing but this file and the model editor knows of bodies.
import { frameOf, isColor, piecesOf } from './model.js';
import { wholeOf } from './variables.js';

// Each bone, what it's in, and whether it's on both sides
export let BONES = { hips: [null], torso: ['hips'], neck: ['torso'], head: ['neck'], upper_arm: ['torso', 1], forearm: ['upper_arm', 1], hand: ['forearm', 1], thigh: ['hips', 1], shin: ['thigh', 1], foot: ['shin', 1] };
export let BONE_NAMES = { hips: 'Hips', torso: 'Torso', neck: 'Neck', head: 'Head', upper_arm: 'Upper arm', forearm: 'Forearm', hand: 'Hand', thigh: 'Thigh', shin: 'Lower leg', foot: 'Foot' };
export let SLOTS = ['Hair', 'Hat', 'Face', 'Head', 'Neck', 'Underwear top', 'Underwear bottom', 'Stockings', 'Torso', 'Arms', 'Hands', 'Belt', 'Legs', 'Feet', 'Back', 'Tail', 'Armor'];
// What a pose can turn: { id, name, bone, side }
export let JOINTS = Object.entries(BONES).flatMap(([bone, [, both]]) => (both ? ['left', 'right'] : ['']).map(side => ({ id: side ? `${side}_${bone}` : bone, name: side ? `${side === 'left' ? 'Left' : 'Right'} ${BONE_NAMES[bone].toLowerCase()}` : BONE_NAMES[bone], bone, side })));

// Cup sizes, by letter: a larger one is wider and rounder, and not only further out
export let CUPS = ['None', 'A', 'B', 'C', 'D', 'E', 'F'];
// What shapes they come in, at any size. r: how wide the base is, out: how far out it goes, x: how far apart, z: how high up, all as shares of the usual.
// up and down: how long it is above and below its fullest point, by its width. top and low: how it curves there: under 1 is full, and over 1 slopes
// softly. sag: how much of its depth it hangs down, or points up if it's under 0. swell: how much its sides bulge
export let CUP_SHAPES = {
  Standard: { r: 1, out: 1, x: 1, z: 1, up: 1.4, down: 0.9, top: 2, low: 0.95, sag: 0.16, swell: 0.3 },
  Perky: { r: 0.94, out: 1.05, x: 1, z: 1.04, up: 1.2, down: 1, top: 1.6, low: 1.25, sag: -0.14, swell: 0.25 },
  Round: { r: 1, out: 1, x: 1, z: 1.02, up: 1.12, down: 0.95, top: 1.15, low: 0.9, sag: 0.03, swell: 0.45 },
  Teardrop: { r: 0.98, out: 1.02, x: 1, z: 0.96, up: 1.75, down: 0.85, top: 2.7, low: 0.8, sag: 0.22, swell: 0.35 },
  Heavy: { r: 1.08, out: 1.05, x: 1.02, z: 0.94, up: 1.75, down: 0.85, top: 2.2, low: 0.75, sag: 0.5, swell: 0.45 },
  Shallow: { r: 1.12, out: 0.62, x: 1, z: 1, up: 1.45, down: 1, top: 1.8, low: 1.15, sag: 0.1, swell: 0.15 },
  'Wide-set': { r: 0.94, out: 1, x: 1.17, z: 1, up: 1.4, down: 0.9, top: 2, low: 0.95, sag: 0.16, swell: 0.3 },
  'Close-set': { r: 1, out: 1, x: 0.86, z: 1, up: 1.4, down: 0.9, top: 1.9, low: 0.95, sag: 0.14, swell: 0.3 },
};
// Pubic hair density. Coats on the hips; Body → Colors dyes the swatch (see PUBES_SWATCH)
export let PUBES = ['None', 'Light', 'Medium', 'Full'];
export let PUBES_SWATCH = 'faux fur';
export let PUBES_TINT = '#3a2a28';
// Thin crease tint in the pussy crack (not a patch). Sized with body.pussy; Body → Colors dyes PUSSY_SWATCH
export let PUSSY_SWATCH = 'blush';
export let PUSSY_TINT = '#8a3a4a';
// [key, name, least, most, usual], in %. 0 is usual for what only gets added. Or [key, name, null, null, usual, choices]
export let PROPORTIONS = {
  Overall: [['height', 'Height', 60, 125, 100]],
  Head: [['head', 'Head size', 70, 160, 100], ['neck_length', 'Neck length', 40, 200, 100], ['neck', 'Neck', 60, 180, 100]],
  Torso: [['shoulders', 'Shoulder width', 65, 150, 100], ['chest', 'Chest', 65, 160, 100], ['breasts', 'Cup size', null, null, 'None', CUPS], ['breast_shape', 'Breast shape', null, null, 'Standard', Object.keys(CUP_SHAPES)], ['waist', 'Waist', 55, 180, 100], ['belly', 'Belly', 0, 100, 0], ['hips', 'Hips', 65, 170, 100], ['depth', 'Depth', 65, 160, 100], ['torso_length', 'Torso length', 70, 140, 100], ['pussy', 'Pussy', 0, 100, 0], ['pubes', 'Pubes', null, null, 'None', PUBES]],
  Arms: [['arm_length', 'Arm length', 70, 140, 100], ['arms', 'Thickness', 60, 180, 100], ['biceps', 'Upper arms', 60, 180, 100], ['forearms', 'Forearms', 60, 180, 100], ['wrists', 'Wrists', 60, 180, 100], ['hands', 'Hand size', 60, 170, 100]],
  Legs: [['leg_length', 'Leg length', 65, 140, 100], ['legs', 'Thickness', 60, 180, 100], ['thighs', 'Upper thighs', 60, 180, 100], ['lower_thighs', 'Lower thighs', 60, 180, 100], ['knees', 'Knees', 60, 180, 100], ['calves', 'Calves', 60, 180, 100], ['ankles', 'Ankles', 60, 180, 100], ['feet', 'Foot size', 60, 180, 100]],
};
let ALL = Object.values(PROPORTIONS).flat();

export let isPerson = model => { let look = p => !!p.bone || !!p.parts?.some(look); return !!model?.parts.some(look); };
let round = n => Math.round(n * 1000) / 1000;
let shares = (body = {}) => Object.fromEntries(ALL.map(([k, , , , usual, choices]) => [k, choices ? choices.indexOf(body[k] ?? usual) : (body[k] ?? usual) / 100]));

// ---- What shows
// What's worn right on the skin. Things in these slots are gone wherever the body under them is, such as under an armor
export let UNDER = { 'Underwear top': 'Torso', 'Underwear bottom': 'Legs', Stockings: 'Legs' };
// Whether a part is there, by its own slot and item: not what it's in
export function wears(model) {
  let worn = Object.entries(model.worn || {}), things = worn.map(([slot, name]) => (model.wardrobe || []).find(w => w.slot === slot && w.name === name)).filter(Boolean);
  let gone = (slot, by, but) => things.some(w => w !== but && (w.hides?.[slot] === 'all' || (by && w.hides?.[slot] === 'body')));
  return ({ slot, item }) => {
    if (!slot) return true;
    if (!item) return !gone(slot, true);
    let thing = things.find(w => w.slot === slot && w.name === item);
    return !!thing && !gone(slot, false, thing) && !(UNDER[slot] && gone(UNDER[slot], true, thing));
  };
}
// Whether the part at a path shows, with all that it's in
export function isWorn(model, path) {
  let there = wears(model), at = model;
  return path.every(i => { at = at?.parts?.[i]; return !!at && there(at); });
}

export function shoesOf(model) {
  let on = Object.entries(model.worn || {}).map(([slot, name]) => (model.wardrobe || []).find(w => w.slot === slot && w.name === name)).filter(Boolean), most = k => Math.max(0, ...on.map(w => w[k] || 0));
  return { heel: most('heel'), sole: most('sole') };
}

// ---- Proportions
let ease = t => t * t * (3 - 2 * t);
// A share that goes softly from one to the next: keys are [place, share], places going up
function along(keys, t) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { let [a, x] = keys[i - 1], [b, y] = keys[i]; return x + (y - x) * ease((t - a) / (b - a)); }
  return keys.at(-1)[1];
}
let jointIn = (group, bone) => { let look = parts => { for (let p of parts || []) { if (p.bone === bone) return p.at || [0, 0, 0]; let found = !p.bone && look(p.parts); if (found) return found; } }; return look(group?.parts); };

// How long everything is as it was made: { torso, pelvis, shoulder, upper_arm, ... } in px
function measure(bones) {
  let down = (bone, next, usual) => Math.abs(jointIn(bones[bone], next)?.[2] ?? usual) || usual;
  return { torso: down('torso', 'neck', 28), pelvis: down('hips', 'torso', 12), shoulder: Math.abs(jointIn(bones.torso, 'upper_arm')?.[0] ?? 14) || 14, neck: down('neck', 'head', 5), upper_arm: down('upper_arm', 'forearm', 22), forearm: down('forearm', 'hand', 19), thigh: down('thigh', 'shin', 31), shin: down('shin', 'foot', 29) };
}
let bonesOf = model => { let out = {}, look = p => { if (p.bone) out[p.bone] ??= p; p.parts?.forEach(look); }; model.parts.forEach(look); return out; };

// For each bone, a function that takes a place in its own space, as it was made, to where it is with these proportions
export function warps(model) {
  let { heel } = shoesOf(model), b = shares(model.body), size = measure(bonesOf(model)), { torso: T, pelvis: P, shoulder: S } = size, plain = p => p;
  // Always warp: even with usual proportions the hips get a buttcrack, so never take the old same:true shortcut
  let wide = [[-P, b.hips], [0, b.waist], [T * 0.5, b.chest], [T * 0.86, b.shoulders], [T, b.neck]], deep = [[-P, b.hips * b.depth], [0, b.waist * b.depth], [T * 0.5, b.chest * b.depth], [T * 0.86, ((1 + b.shoulders) / 2) * b.depth], [T, b.neck]];
  // How wide a breast is where it begins, how far out it goes, and where its middle is, all by the shoulders and the torso
  let how = Object.values(CUP_SHAPES)[b.breast_shape], cup = b.breasts && { ...how, r: S * (0.4 + 0.03 * b.breasts) * how.r, out: S * (0.07 + 0.068 * b.breasts) * how.out, x: S * (0.47 + 0.008 * b.breasts) * how.x, z: T * 0.535 * how.z };
  // The torso and the hips are one shape, with 0 at the waist, so there's no seam between them. Breasts and a belly push whatever is in front of them forward.
  let trunk = ([x, y, z]) => {
    let kx = along(wide, z), out = [x * kx, y * along(deep, z), z > 0 ? z * b.torso_length : z < -P ? (z + P) * b.leg_length - P : z], front = ease(Math.max(0, Math.min(1, y / (S * 0.35))));
    if (front && cup) {
      // A dome over a round base, whose two halves, above and below its fullest point, go into each other without a line
      let dx = (Math.abs(x) - cup.x) / cup.r, dz = (z - cup.z) / cup.r, above = ease(Math.max(0, Math.min(1, dz / 1.1 + 0.7))), far = Math.hypot(dx, dz / (cup.down + (cup.up - cup.down) * above));
      if (far < 1) {
        let dome = (1 - far * far) ** (cup.low + (cup.top - cup.low) * above) * ease(Math.min(1, (1 - far) / 0.16)) * front, swell = dome * far * cup.swell, side = Math.sign(x) || 1;
        out[1] += cup.out * dome;
        // Neither side goes over the middle, where they meet
        let middle = ease(Math.min(1, Math.abs(x) / (S * 0.3)));
        out[0] = side * Math.max(0, Math.abs(out[0]) + cup.out * (swell * dx + 0.1 * dome) * middle), out[2] += cup.out * (swell * dz * 0.8 - cup.sag * dome);
      }
    }
    if (front && b.belly) out[1] += Math.exp(-(x * x) / (2 * (S * 0.6) ** 2) - ((z + 2) ** 2) / (2 * (S * 0.55) ** 2)) * front * b.belly * S * 0.75;
    return out;
  };
  // Buttcrack only as mesh (back). Pussy is a painted coat like pubes (see pussyCoat / coatsOn) — no front mesh cleft, no pink patch of skin.
  let hipsOf = ([x, y, z]) => {
    let [a, c, h] = trunk([x, y, z - P]), back = ease(Math.max(0, Math.min(1, -y / (S * 0.5))));
    // Asymmetric: fades sooner above the cheeks, runs further down toward the thighs
    let butt = ease(Math.max(0, 1 - Math.max(Math.max(0, (z - 1.5) / 9), Math.max(0, (1.5 - z) / 17.5))));
    if (back && butt > 0) {
      // Narrow crease that tucks the midline in; cheeks stay whatever the hip proportions already are
      let crease = Math.exp(-(x * x) / (2 * (S * 0.06) ** 2));
      c += crease * back * butt * S * 0.12;
    }
    return [a, c, h + P];
  };
  let limb = (long, share, keys) => ([x, y, z]) => { let k = along(keys, -z / long); return [x * k, y * k, z < 0 ? z * share : z * k]; };
  let of = {
    hips: hipsOf,
    torso: trunk,
    neck: ([x, y, z]) => [x * b.neck, y * b.neck, z * b.neck_length],
    head: p => p.map(n => n * b.head),
    upper_arm: limb(size.upper_arm, b.arm_length, [[0, b.arms], [0.45, b.arms * b.biceps], [1, b.arms]]),
    forearm: limb(size.forearm, b.arm_length, [[0, b.arms], [0.3, b.arms * b.forearms], [1, b.arms * b.wrists]]),
    hand: p => p.map(n => n * b.hands),
    thigh: limb(size.thigh, b.leg_length, [[0, b.legs * b.thighs], [0.3, b.legs * b.thighs], [0.65, b.legs * b.lower_thighs], [1, b.legs * b.knees]]),
    shin: limb(size.shin, b.leg_length, [[0, b.legs * b.knees], [0.3, b.legs * b.calves], [1, b.legs * b.ankles]]),
    foot: ([x, y, z]) => [x * b.feet, y * b.feet, z - (heel ? heel * ease(Math.max(0, Math.min(1, (y + 1) / 8))) : 0)], // the heel stays under the leg, and the toes go down, flat
  };
  // What a bone's shape goes by, so that it's only made again when that changes
  let uses = { hips: 'hips waist chest shoulders neck breasts breast_shape belly depth torso_length leg_length', neck: 'neck neck_length', head: 'head', upper_arm: 'arms biceps arm_length', forearm: 'arms forearms wrists arm_length', hand: 'hands', thigh: 'legs thighs lower_thighs knees leg_length', shin: 'legs knees calves ankles leg_length', foot: 'feet' };
  let key = bone => JSON.stringify([(uses[bone] || uses.hips).split(' ').map(k => b[k]), size, bone === 'foot' ? heel : 0, bone === 'hips' ? 15 : 0]);
  return { size, b, key, of: bone => of[bone] || plain, 
    // How long an edge can stay at a place before it's cut in two, where a smooth shape needs more corners than there are. See bend in helpers/model.js
    soft: bone => bone === 'foot' && heel ? () => 1.3 : bone !== 'torso' && bone !== 'hips' ? undefined : ([x, y, z], long) => {
      if (bone === 'hips') z -= P;
      if (cup && y + long / 2 > 0 && Math.abs(Math.abs(x) - cup.x) - long / 2 < cup.r * 1.1 && Math.abs(z - cup.z) - long / 2 < cup.r * Math.max(cup.up, cup.down) * 1.05) return S * 0.075;
      // Fine edges along the buttcrack so it stays smooth
      if (bone === 'hips' && Math.abs(x) - long / 2 < S * 0.12 && z < P * 0.85 && z > -P * 1.2) return S * 0.05;
      return b.belly ? 3 : Infinity;
    } };
}

// ---- Cloth on the body
// An area of cloth (a coat), on a bone's own parts. top and bottom: where its edges are, in % of the bone, from 0 at its lower end to 100 at its upper one,
// as [front, side, back, inside]: inside is only for limbs, toward the other one. across: from how far off the middle to how far, in %, such as for straps.
// thick: how many px it stands off the skin. 0 is painted on. only: 'left' or 'right'. Where there's cloth, there's no skin under it, and later things are on top
export let COAT = { swatch: '', thick: 0, top: [100, 100, 100, 100], bottom: [0, 0, 0, 0], across: [0, 100] };
let coat = (bone, top, bottom, more) => { let four = v => (Array.isArray(v) ? (v.length === 3 ? [...v, v[1]] : v) : [v, v, v, v]); return { bone, top: four(top), bottom: four(bottom), ...more }; };
let leg = (from, foot = true) => [coat('thigh', from, 0), coat('shin', 100, 0), ...(foot ? [coat('foot', 100, 0)] : [])], straps = across => coat('torso', 100, [55, 50, 42], { across });
// Things to start with: { slot, thick, coats }
export let PATTERNS = {
  Briefs: { slot: 'Underwear bottom', thick: 0.3, coats: [coat('hips', [66, 70, 74], 0), coat('thigh', [94, 100, 92, 92], 100)] },
  'Boxer shorts': { slot: 'Underwear bottom', thick: 0.4, coats: [coat('hips', [78, 80, 84], 0), coat('thigh', 100, 66)] },
  'Thigh-highs': { slot: 'Stockings', thick: 0, coats: leg(62) },
  Tights: { slot: 'Stockings', thick: 0, coats: [coat('hips', 82, 0), ...leg(100)] },
  Socks: { slot: 'Stockings', thick: 0.2, coats: [coat('shin', 42, 0), coat('foot', 100, 0)] },
  'Crop top': { slot: 'Torso', thick: 0.5, coats: [coat('torso', [84, 100, 92], 22), coat('upper_arm', 100, 68)] },
  'Tank top': { slot: 'Torso', thick: 0.5, coats: [coat('hips', 100, 55), coat('torso', [72, 66, 72], 0), straps([32, 66])] },
  'T-shirt': { slot: 'Torso', thick: 0.6, coats: [coat('hips', 100, 48), coat('torso', [94, 100, 98], 0), coat('upper_arm', 100, 45)] },
  Leggings: { slot: 'Legs', thick: 0.15, coats: [coat('hips', 88, 0), ...leg(100, false)] },
  'Long gloves': { slot: 'Hands', thick: 0.1, coats: [coat('upper_arm', 30, 0), coat('forearm', 100, 0), coat('hand', 100, 0)] },
  Bodysuit: { slot: 'Torso', thick: 0.15, coats: [coat('hips', 100, 0), coat('torso', 100, 0), coat('upper_arm', 100, 0), coat('forearm', 100, 0), ...leg(100, false)] },
};
export let SIDED = bone => !!BONES[bone]?.[1];
// Which cloth is on which bone now, by what's worn: { [bone]: [coat] }, the lowest first
let LAST = ['Armor'];
// Painted pussy crack (same coat system as pubes): thin front midline, sized by body.pussy. 0 = none; at 100% still short (under halfway to the waist). Colorable via Body → Colors (PUSSY_SWATCH). Underwear that covers the crotch replaces it.
function pussyCoat(model) {
  let n = shares(model.body).pussy;
  if (!(n > 0)) return null;
  let tint = model.colors?.[PUSSY_SWATCH] || PUSSY_TINT;
  // % of hips: crotch band only. across is a thin crease (not a mons patch); still under halfway to the waist at 100%
  let top = 8 + n * 18, bot = Math.max(0, 1 - n), w = 2.5 + n * 5.5;
  return { bone: 'hips', swatch: PUSSY_SWATCH, thick: 0, scale: 0.45, top: [top, top, 100, top], bottom: [bot, bot, 100, bot], across: [0, w], colors: { [PUSSY_SWATCH]: tint } };
}
// Pubic hair on the mons only — just above the pussy crack coat (~8–30%). Soft like Light: low thick, fine scale; denser = a little more width/height + thin layers, not a furry mound.
// Each preset is one or more thin coats. Dye via Body → Colors (PUBES_SWATCH).
let PUBES_LOOK = [
  null,
  [{ w: 12, top: 38, bot: 28, thick: 0.1, scale: 0.26 }],
  [{ w: 16, top: 42, bot: 26, thick: 0.12, scale: 0.28 }, { w: 9, top: 36, bot: 29, thick: 0.08, scale: 0.24 }],
  [{ w: 20, top: 46, bot: 24, thick: 0.12, scale: 0.28 }, { w: 13, top: 40, bot: 27, thick: 0.1, scale: 0.26 }, { w: 7, top: 35, bot: 29, thick: 0.08, scale: 0.24 }],
];
function pubesCoats(model) {
  let looks = PUBES_LOOK[shares(model.body).pubes];
  if (!looks) return [];
  let tint = model.colors?.[PUBES_SWATCH] || PUBES_TINT;
  return looks.map(look => {
    let side = look.bot + 4;
    return { bone: 'hips', swatch: PUBES_SWATCH, thick: look.thick, scale: look.scale, top: [look.top, side, 100, side], bottom: [look.bot, side, 100, side], across: [0, look.w], colors: { [PUBES_SWATCH]: tint } };
  });
}
function coatsOn(model) {
  let out = {}, there = wears(model);
  // Lower layers first: garter belt → stockings → briefs → camisole/top → other → Armor last
  let order = slot => ({ Belt: -5, Stockings: -4, 'Underwear bottom': -3, 'Underwear top': -1, Armor: 1 }[slot] ?? (LAST.includes(slot) ? 1 : 0));
  // Crack tint under pubes; underwear coats come after and cover both where they overlap
  let pussy = pussyCoat(model);
  if (pussy) (out.hips ||= []).push(pussy);
  for (let c of pubesCoats(model)) (out.hips ||= []).push(c);
  let list = Object.entries(model.worn || {}).map(([slot, name]) => (model.wardrobe || []).find(w => w.slot === slot && w.name === name)).filter(w => w?.coats?.length && there({ slot: w.slot, item: w.name }));
  for (let w of list.map((w, i) => [w, i]).sort(([a, i], [b, j]) => order(a.slot) - order(b.slot) || slotAt(a.slot) - slotAt(b.slot) || i - j).map(([w]) => w)) for (let c of w.coats) (out[c.bone] ||= []).push(w.colors ? { ...c, colors: w.colors } : c);
  return out;
}
// Extra Body → Colors rows for anatomy coats (friendly names). setColor still keys by swatch.
export function anatomyDyes(model) {
  let b = shares(model.body), out = [];
  if (b.pussy > 0) {
    let c = model.colors?.[PUSSY_SWATCH];
    out.push({ swatch: PUSSY_SWATCH, name: 'Pussy', changed: !!c, color: c || PUSSY_TINT });
  }
  if (b.pubes > 0) {
    let c = model.colors?.[PUBES_SWATCH];
    out.push({ swatch: PUBES_SWATCH, name: 'Pubes', changed: !!c, color: c || PUBES_TINT });
  }
  return out;
}
let slotAt = slot => { let i = SLOTS.indexOf(slot); return i < 0 ? 99 : i; };
// Where a bone's 0 and 100 % are, and how wide it is, in its own space
let boxes = new WeakMap();
function reach(group, bone, size) {
  if (!boxes.has(group)) {
    let all = [], look = (parts, before) => { for (let p of parts) { if (p.bone || p.item) continue; let at = add(before, p.at || [0, 0, 0]), more = v => all.push(add(v, at)); if (p.type === 'group') look(p.parts, at); else if (p.type === 'skin') p.sections.flat().forEach(more); else if (p.type === 'tube') p.path?.forEach(more); else if (p.type === 'turned') p.outline.forEach(([r, h]) => { more([r, 0, h]), more([-r, 0, h]); }); else if (p.size?.length === 3) for (let s of [-1, 1]) more([(s * p.size[0]) / 2, 0, s < 0 ? 0 : p.size[2]]); } };
    look(group.parts, [0, 0, 0]), boxes.set(group, all.length ? [Math.min(...all.map(p => p[2])), Math.max(...all.map(p => p[2])), Math.max(...all.map(p => Math.abs(p[0])))] : [-1, 1, 1]);
  }
  let [low, high, wide] = boxes.get(group), ends = { hips: [low, size.pelvis], torso: [0, size.torso] }[bone] || (size[bone] && SIDED(bone) ? [-size[bone], 0] : [low, high]);
  return { low: ends[0], long: Math.max(1, ends[1] - ends[0]), wide };
}
// For helpers/model.js: how many px a place is inside
function cloth({ top, bottom, across: [from, to], swatch, thick, scale }, { low, long, wide }, sided) {
  let edge = (v, x, y, all) => { let far = x * x + y * y; if (far < 1e-9) return v[0]; let c = (y * y) / far; return (y > 0 ? v[0] : v[2]) * c + (sided && x < 0 ? v[3] : v[1]) * (1 - c); };
  let strip = ((to - from) * wide) / 100; // narrow ones, such as straps, need more corners
  return { swatch, thick, scale, fine: from > 0 || to < 100 ? Math.max(0.7, Math.min(2.4, strip / 1.8)) : 2.4, inside: ([x, y, z]) => {
    let t = Math.max(0, Math.min(100, ((z - low) / long) * 100)), off = (Math.abs(x) / wide) * 100, px = long / 100;
    return Math.min(((edge(top, x, y) - t) * px), ((t - edge(bottom, x, y)) * px), from > 0 ? ((off - from) * wide) / 100 : Infinity, to < 100 ? ((to - off) * wide) / 100 : Infinity) + 1e-6; // so that 0 and 100 % count as inside
  } };
}

// ---- Poses
let sub = (a, b) => a.map((n, i) => n - b[i]), add = (a, b) => a.map((n, i) => n + b[i]);
let RIGID = ['hips', 'torso', 'neck', 'head'];
// A pose's numbers as a group's `rotate`. Forward and out mean the same on both sides
export let turnOf = ({ bone, side }, [forward = 0, out = 0, twist = 0] = []) => (RIGID.includes(bone) ? [-forward, out, twist] : side === 'right' ? [forward, out, -twist] : [forward, -out, twist]);
let flipped = ([x, y, z]) => [-x, y, z];

let groups = new WeakMap(); // a group with only some of its parts is the same object each time, too
function regrouped(p, parts) {
  let known = groups.get(p) || groups.set(p, []).get(p), found = known.find(g => g.parts.length === parts.length && g.parts.every((q, i) => q === parts[i]));
  if (!found) known.unshift((found = { ...p, parts })), (known.length = Math.min(known.length, 6));
  return found;
}
// Parts in groups of what they belong to, each with its colors, and the body's own with the cloth on it
function colored(parts, coats, tintsOf) {
  let own = p => !!p.slot && !p.item, out = [], known = new Map();
  if (coats) out.push({ type: 'group', coats: coats(), tints: tintsOf({}), parts: parts.filter(own) });
  for (let p of parts) {
    if (coats && own(p)) continue;
    let tints = tintsOf(p), key = p.item ? `${p.slot}\n${p.item}` : '';
    if (!tints) out.push(p);
    else if (known.has(key)) known.get(key).parts.push(p);
    else { let group = { type: 'group', tints, parts: [p] }; known.set(key, group), out.push(group); }
  }
  return out;
}
// A part that stays in a pose other than its own (restsOf), without its state, or it would be gone again once only that pose shows. The same object each time
let stayed = new WeakMap();
function always(p) { if (!stayed.has(p)) { let { when, ...rest } = p; stayed.set(p, rest); } return stayed.get(p); }
// What's on a bone, in its own space, with its proportions. The same object for all poses and both sides, since its mesh is kept by that (`rigid` in helpers/model.js)
let fleshes = new WeakMap();
function fleshOf(parts, bent, soft, key, coats, tintsOf, once) {
  if (!parts.length) return null;
  let known = fleshes.get(parts[0]) || fleshes.set(parts[0], []).get(parts[0]), found = known.find(f => f.key === key && f.parts.length === parts.length && f.parts.every((p, i) => p === parts[i]));
  if (!found) known.unshift((found = { key, parts, flesh: { type: 'group', bent, soft, ...(once && { once }), parts: colored(parts, coats, tintsOf) } })), (known.length = Math.min(known.length, 24)); // one for each pose that it's draped in
  return found.flesh;
}

// How many degrees further out the arms hang, so that the hands stay as far from the hips, and from a skirt, as on a body with everything as usual: with narrow
// shoulders, wide hips or short arms. Never less than usual, and poses with raised arms stay as they are
let HANG = 8, RAD = Math.PI / 180;
export function armsOut({ size, b }, [forward = 0, out = 0] = []) {
  let long = size.upper_arm + size.forearm, need = Math.sin(HANG * RAD) * long + size.shoulder * (b.hips - b.shoulders), more = Math.asin(Math.max(0, Math.min(0.6, need / (long * b.arm_length)))) / RAD - HANG;
  return Math.max(0, more) * Math.max(0, Math.cos(forward * RAD)) * Math.max(0, Math.cos(out * RAD));
}
// The body's own parts on a bone, and those of each thing, so that a change to one thing leaves the meshes of all others
function sorted(parts) { let out = new Map(); for (let p of parts) { let k = p.item ? `${p.slot}\n${p.item}` : ''; if (!out.has(k)) out.set(k, []); out.get(k).push(p); } return [...out.values()]; }

// ---- Skirts, capes and all else that hangs below the hips follow the legs in poses with both thighs far forward, such as on hands and knees or sitting: bent at
// the hips and the knees, fallen onto what lies, and never below the floor. In other poses, such as while walking, they stay as they were made.
let gently = (from, to, n) => ease(Math.max(0, Math.min(1, (n - from) / (to - from)))), lowest = new WeakMap();
let lowOf = p => { if (!lowest.has(p)) lowest.set(p, p.type === 'skin' ? Math.min(...p.sections.flat().map(q => q[2])) + (p.at?.[2] || 0) : 0); return lowest.get(p); };
let hangs = (bone, parts) => (bone === 'hips' || bone === 'torso') && !!parts[0]?.item && parts.some(p => lowOf(p) < (bone === 'torso' ? -18 : -11));
// How far a leg or the hips reach around a line, so that cloth can stay outside. from, along: the line, in the hips' space, long: its length, or 0 for all around a point instead, list: places of its surface
let TURNS = 20;
function girth(from, along, long, list) {
  let side = Math.abs(along[0]) > 0.7 ? [0, 1, 0] : [1, 0, 0], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], k = dot(side, along), flat = side.map((v, i) => v - k * along[i]), n = Math.hypot(...flat), u = flat.map(v => v / n);
  let w = [along[1] * u[2] - along[2] * u[1], along[2] * u[0] - along[0] * u[2], along[0] * u[1] - along[1] * u[0]], rows = long ? Math.max(2, Math.ceil(long / 2.5) + 1) : 11, far = Array.from({ length: rows }, () => new Float64Array(TURNS));
  let spot = p => { let q = sub(p, from), a = dot(q, u), b = dot(q, w); return { q, at: (long ? dot(q, along) / long : Math.atan2(Math.hypot(a, b), -dot(q, along)) / Math.PI) * (rows - 1), a, b, d: long ? Math.hypot(a, b) : Math.hypot(...q), turn: ((Math.atan2(b, a) / 2 / Math.PI + 1) % 1) * TURNS }; };
  for (let p of list) { let { at, d, turn } = spot(p); if (at > -0.6 && at < rows - 0.4) for (let i of [Math.floor(at), Math.ceil(at)]) for (let j of [Math.floor(turn), Math.ceil(turn)]) if (far[i]) far[i][j % TURNS] = Math.max(far[i][j % TURNS], d); }
  // Where nothing was found, as far as beside it
  far = far.map(row => row.map((v, j) => v || Math.max(row[(j + 1) % TURNS], row[(j + TURNS - 1) % TURNS])));
  if (!long) for (let i of [0, rows - 1]) far[i].fill(far[i].reduce((n, v) => n + v, 0) / TURNS); // its poles
  far = far.map((row, i) => row.map((v, j) => Math.max(v, (row[(j + 1) % TURNS] + row[(j + TURNS - 1) % TURNS]) / 2, ((far[i - 1]?.[j] ?? v) + (far[i + 1]?.[j] ?? v)) / 2)));
  let clear = 0.7, room = 1.15;
  return p => {
    let { q, at, a, b, d, turn } = spot(p), over = Math.max(0, -at, at - rows + 1) * (long / (rows - 1)); // past its ends, it's round
    if (over > 6 || d < 0.01) return p;
    let y = Math.max(0, Math.min(rows - 1, at)), i = Math.min(rows - 2, Math.floor(y)), j = Math.floor(turn) % TURNS, fy = y - i, fx = turn - Math.floor(turn), mix = row => row[j] * (1 - fx) + row[(j + 1) % TURNS] * fx;
    let reach = (mix(far[i]) * (1 - fy) + mix(far[i + 1]) * fy) * Math.sqrt(1 - (over / 6) ** 2);
    if (!reach) return p;
    reach += clear;
    if (d >= reach * room) return p;
    let more = (reach + (d / room) * (room - 1)) / d - 1; // what was further in stays further in, so that a petticoat stays under its skirt
    return p.map((v, i) => v + (long ? u[i] * a + w[i] * b : q[i]) * more);
  };
}
// place: from the hips' own space to the model's, and up: how far that's raised. Gives { of: where a place by the hips goes, key, soft }, or null
function drapeOf(turns, { size, b }, place, up, body) {
  let bent = id => turns[id]?.[0] || 0, much = gently(30, 60, (bent('left_thigh') + bent('right_thigh')) / 2), long = size.thigh * b.leg_length;
  if (!much) return null;
  let legs = ['right', 'left'].map(side => { let thigh = bent(`${side}_thigh`) * much * RAD; return [thigh, thigh + bent(`${side}_shin`) * much * RAD]; }), pitch = bent('hips') * RAD;
  let low = place([0, 0, 0])[2], above = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(p => place(p)[2] - low), START = -9, STEP = 1.5, known = new Map();
  let angle = (t, s, wide) => { let [thigh, shin] = [0, 1].map(i => legs[0][i] + (legs[1][i] - legs[0][i]) * t); return thigh * gently(START, 9, s) + (shin - thigh) * gently(long - wide, long + wide, s); };
  // Where the middle of the cloth is, s px along the legs from the hips' joint. t: from the right leg, 0, to the left one, 1. wide: how soon it bends at the knees
  let middle = (t, s, wide) => {
    let key = t * 1e4 + wide;
    if (!known.has(key)) known.set(key, [[0, -START]]);
    let list = known.get(key), n = (s - START) / STEP, i = Math.floor(n);
    while (list.length < i + 2) { let [y, z] = list.at(-1), a = angle(t, START + (list.length - 0.5) * STEP, wide); list.push([y + Math.sin(a) * STEP, z - Math.cos(a) * STEP]); }
    return [0, 1].map(k => list[i][k] + (list[i + 1][k] - list[i][k]) * (n - i));
  };
  let land = p => { let high = low + up + p.reduce((n, v, i) => n + v * above[i], 0), least = 0.3; return high < least ? p.map((v, i) => v + (least - high) * above[i]) : p; };
  let across = x => gently(-8, 8, Math.round(x * 4) / 4), wideAt = y => 8 + Math.round(Math.max(0, -y) * 0.7); // the further behind, the wider it bends at the knees, or it would fold into itself
  let of = ([x, y, z]) => {
    let s = -z, out = [x, y, z];
    if (s > START) {
      let t = across(x), wide = wideAt(y), a = angle(t, s, wide), [my, mz] = middle(t, s, wide), lies = Math.sin(a - pitch);
      if (y * lies > 0) y *= 1 - 0.62 * gently(0.4, 0.95, Math.abs(lies)) * gently(6, 16, s) * much; // what's on top of a leg that lies falls onto it
      out = [x, my + y * Math.cos(a), mz + y * Math.sin(a)];
      let free = body.reduce((p, clear) => clear(p), out), k = gently(START, START + 5, s) * much;
      out = out.map((v, i) => v + (free[i] - v) * k);
    }
    return land(out);
  };
  return { of, land, angleAt: ([x, y, z]) => (-z > START ? angle(across(x), -z, wideAt(y)) : 0), key: JSON.stringify([...legs.flat(), pitch, low + up, ...above].map(n => Math.round(n * 1000))), soft: ([, , z]) => (z > 11 || z < -size.thigh - 14 ? Infinity : z > -14 || Math.abs(z + size.thigh) < 12 ? 6 : 9) };
}
// A thing with a skirt all around moves by its skirt: all its layers, such as petticoats, frills and sashes, keep their distance from it, and pleats their depth
function layered(drape, parts, fn) {
  let skirt = parts.filter(p => p.type === 'skin' && !p.at && !p.rotate && lowOf(p) < -11).sort((a, b) => a.sections[0][0][2] - lowOf(a) < b.sections[0][0][2] - lowOf(b) ? 1 : -1)[0], rows = [];
  for (let c of skirt?.sections || []) {
    let list = c.map(fn), z = list.reduce((n, q) => n + q[2], 0) / list.length, far = new Array(TURNS).fill(Infinity);
    if (rows.length && z > rows.at(-1).z - 0.2) break; // from here on, it's the hem's inside
    for (let [i, a] of list.entries()) { let b = list[(i + 1) % list.length]; for (let k = 0; k < 1; k += 0.25) { let x = a[0] + (b[0] - a[0]) * k, y = a[1] + (b[1] - a[1]) * k, j = Math.round((Math.atan2(y, x) / 2 / Math.PI + 1) * TURNS) % TURNS; far[j] = Math.min(far[j], Math.hypot(x, y)); } }
    if (far.some(n => n === Infinity)) return drape; // not all around
    rows.push({ z, far });
  }
  if (rows.length < 2) return drape;
  let on = ([x, y, z]) => {
    let i = rows.findIndex(r => r.z <= z), low = rows[i < 0 ? rows.length - 1 : i], high = rows[i < 0 ? rows.length - 1 : Math.max(0, i - 1)], k = low === high ? 0 : (high.z - z) / (high.z - low.z), way = Math.atan2(y, x), turn = ((way / 2 / Math.PI + 1) % 1) * TURNS, j = Math.floor(turn) % TURNS, f = turn - Math.floor(turn);
    let [a, b] = [high, low].map(r => r.far[j] * (1 - f) + r.far[(j + 1) % TURNS] * f), d = a + (b - a) * k;
    return [Math.cos(way) * d, Math.sin(way) * d, z];
  };
  return { ...drape, of: p => {
    let base = on(p), from = Math.hypot(p[0], p[1]), off = from - Math.hypot(base[0], base[1]), more = (off + 0.6 * gently(0.1, 0.4, off)) / (from || 1), x = p[0] * more, y = p[1] * more, a = drape.angleAt(base), to = drape.of(base); // what's over the skirt a bit further off, since it's bent in other places
    return drape.land([to[0] + x, to[1] + y * Math.cos(a), to[2] + y * Math.sin(a)]);
  } };
}
// The same for what's on the torso, such as a cape: by way of the hips' space
function drapeOn(drape, at, rotate) {
  let { place } = frameOf({ parts: [{ type: 'group', at, rotate, parts: [] }] }, [0]), start = place([0, 0, 0]), ways = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(p => sub(place(p), start));
  return { ...drape, key: drape.key + JSON.stringify([at, rotate]), of: p => { let q = sub(drape.of(place(p)), start); return ways.map(w => w.reduce((n, v, i) => n + v * q[i], 0)); }, soft: ([x, y, z]) => drape.soft([x, y, z + at[2]]) };
}

// What cloth has to stay outside of in a pose, in the hips' space: the hips and the legs, with what's worn on them
let surfaces = new WeakMap();
function bodyIn(model, turns, warp, only) {
  let { hips, thigh, shin } = bonesOf(model), key = `${warp.key('hips')}${warp.key('thigh')}${warp.key('shin')}`, unit = v => { let n = Math.hypot(...v); return v.map(x => x / n); };
  let skin = group => { // of a bone, in its own space, with its proportions
    let bone = group.bone, fn = warp.of(bone);
    return sorted(only(group.parts).filter(p => !p.bone)).filter(list => !hangs(bone, list)).flat().flatMap(p => {
      let known = surfaces.get(p);
      if (known?.key !== key) surfaces.set(p, (known = { key, list: piecesOf(p).filter(x => x.part.type !== 'glow').flatMap(x => x.triangles.flatMap(([a, b, c]) => [a.at, b.at, c.at, a.at.map((v, i) => (v + b.at[i]) / 2), b.at.map((v, i) => (v + c.at[i]) / 2), a.at.map((v, i) => (v + c.at[i]) / 2), a.at.map((v, i) => (v + b.at[i] + c.at[i]) / 3)])).map(fn) }));
      return known.list;
    });
  };
  let seat = skin(hips).filter(p => p[2] < 8), out = [], legs = [];
  let [upper, lower] = [thigh, shin].map(g => (g ? skin(g) : []));
  for (let side of ['left', 'right']) {
    if (!thigh || !shin) break;
    let other = side === 'right' ? flipped : p => p, groupAt = (at, id, bone) => ({ type: 'group', at: other(at), rotate: turnOf({ bone, side }, turns[id]), parts: [] });
    let a = groupAt(warp.of('hips')(thigh.at || [0, 0, 0]), `${side}_thigh`, 'thigh'), b = groupAt(warp.of('thigh')(shin.at || [0, 0, 0]), `${side}_shin`, 'shin'), on = frameOf({ parts: [a] }, [0]).place, under = frameOf({ parts: [b] }, [0]).place;
    let from = on([0, 0, 0]), knee = on(b.at), foot = on(under([0, 0, -warp.size.shin * warp.b.leg_length])), high = upper.map(p => on(other(p)));
    legs.push(girth(from, unit(sub(knee, from)), Math.hypot(...sub(knee, from)), high), girth(knee, unit(sub(foot, knee)), Math.hypot(...sub(foot, knee)), lower.map(p => on(under(other(p))))));
    seat.push(...high.filter(p => Math.hypot(...sub(p, from)) < 9));
  }
  return [girth([0, 0, 0], [1, 0, 0], 0, seat), ...legs];
}

// Things that have a shape for each pose, such as a tail that swings, and nothing else, would be gone in poses that they don't know: there they stay as in their first one.
// Gives (part) => the state to show it in then, or undefined
function restsOf(model, when) {
  if (when === undefined) return () => {};
  let things = new Map(), key = p => `${p.slot}\n${p.item}`, look = parts => { for (let p of parts) if (p.item) { if (!things.has(key(p))) things.set(key(p), []); things.get(key(p)).push(p.when); } else if (p.bone) look(p.parts); };
  look(model.parts);
  return p => { let whens = p.item && things.get(key(p)); return whens && whens.every(Boolean) && !whens.includes(when) ? whens[0] : undefined; };
}

// What the body is made of in a pose: { model: an ordinary one without states, places: { [joint]: place(p), from a bone's own space, as it was made, to the model's } }
function posedAs(model, pose, { shape = true, both = true, ground = true, when, draped = true, free = false } = {}) {
  let any = c => (c && Object.keys(c).length ? c : undefined), dyes = new Map((model.wardrobe || []).map(w => [`${w.slot}\n${w.name}`, any(w.colors)])), tintsOf = p => (p.item ? dyes.get(`${p.slot}\n${p.item}`) : any(model.colors));
  let rests = restsOf(model, when), there = wears(model), clothes = shape ? coatsOn(model) : {}, warp = shape ? warps(model) : { ...warps({ ...model, body: {}, worn: {} }) }, b = warp.b, places = {}, turns = pose?.turns || {};
  let only = (parts, side) => { let left = parts.flatMap(p => { if (!there(p) || p.bone || (p.only && side && p.only !== side) || (p.when && when !== undefined && p.when !== when && rests(p) !== p.when)) return []; let inner = p.parts && p.type === 'group' ? only(p.parts, side) : p.parts; let its = inner === p.parts ? p : regrouped(p, inner); return [free && p.when && p.when !== when ? always(its) : its]; }); return left.length === parts.length && left.every((p, i) => p === parts[i]) ? parts : left; };
  let hips = draped && shape && bonesOf(model).hips, drape;
  // Only worked out once something needs it, since it takes long. What has a shape for this very pose stays as it was made
  let draping = () => {
    if (drape !== undefined) return drape; if (!hips || !['left_thigh', 'right_thigh'].some(id => turns[id]?.[0] > 30)) return (drape = null);
    let { place } = frameOf({ parts: [{ type: 'group', at: hips.at || [0, 0, 0], rotate: turnOf({ bone: 'hips' }, turns.hips), parts: [] }] }, [0]);
    drape = drapeOf(turns, warp, place, posedAs(model, pose, { shape, both, ground, when, draped: false }).up, bodyIn(model, turns, warp, parts => only(parts, 'left')));
    return drape;
  };
  let make = (group, side, parentWarp, before) => {
    let { bone } = group, id = side ? `${side}_${bone}` : bone, mirrored = side === 'right', fn = warp.of(bone);
    let at = parentWarp(group.at || [0, 0, 0]), turned = turns[id], rotate = turnOf({ bone, side }, bone === 'upper_arm' ? [turned?.[0] || 0, (turned?.[1] || 0) + armsOut(warp, turned), turned?.[2] || 0] : turned).map(n => n % 360);
    if (!parentWarp.whole && mirrored) at = flipped(at);
    let frame = frameOf({ parts: [{ type: 'group', at, rotate, parts: [] }] }, [0]).place, place = p => before(frame(p));
    places[id] = p => place(mirrored ? flipped(fn(p)) : fn(p));
    let mine = (clothes[bone] || []).filter(c => !c.only || !side || c.only === side), clad = mine.length ? () => mine.map(c => ({ ...cloth({ ...COAT, ...c }, reach(group, bone, warp.size), !!side), tints: c.colors })) : null, on = only(group.parts, side);
    let flesh = sorted(on).map(list => { let coats = list[0].item ? null : clad, fall = hips && !(when !== undefined && list.every(p => p.item && p.when === when)) && hangs(bone, list) && draping() ? (bone === 'torso' ? drapeOn(drape, at, rotate) : layered(drape, list, fn)) : null; return fleshOf(list, fall ? p => fall.of(fn(p)) : warp.same ? undefined : fn, fall ? (p, far) => Math.min(fall.soft(p), warp.soft?.(bone)?.(p, far) ?? Infinity) : warp.soft?.(bone), warp.key(bone) + (fall?.key || '') + (coats ? JSON.stringify(mine) : '') + JSON.stringify([...new Set(list.map(tintsOf))]), coats, tintsOf, !!fall); });
    let own = !flesh.length ? [] : mirrored ? [{ type: 'group', rigid: true, flip: true, parts: flesh }] : flesh;
    return { type: 'group', rigid: true, at, rotate, parts: [...own, ...group.parts.filter(p => p.bone).flatMap(p => (BONES[p.bone][1] && !side ? (both ? ['left', 'right'] : ['left']) : [side]).map(s => make(p, s, fn, place)))] };
  };
  let roots = model.parts.filter(p => p.bone), rest = only(model.parts.filter(p => !p.bone)), made = roots.map(p => make(p, BONES[p.bone][1] ? 'left' : '', Object.assign(q => q, { whole: true }), q => q));
  // The hips go as low as the lowest foot lets them, whatever the pose and the legs
  let up = (pose?.up || 0) * b.leg_length, foot = bonesOf(model).foot;
  if (foot && ground) {
    let spots = own => own.flatMap(p => { let [from, to] = p; return [from, to]; }), sole = soleOf(foot), shoes = shape ? shoesOf(model) : { heel: 0, sole: 0 }, tip = shoes.heel ? [add(sole[0], [0, 1, -shoes.heel])] : [], low = Math.min(...['left_foot', 'right_foot'].filter(id => places[id]).flatMap(id => [...spots([sole]), ...tip].map(p => places[id](p)[2])));
    if (Number.isFinite(low)) up += shoes.sole - low;
  }
  made = made.map(p => ({ ...p, at: add(p.at, [0, 0, up]) }));
  let k = b.height;
  for (let id in places) { let place = places[id]; places[id] = p => { let [x, y, z] = place(p); return [x * k, y * k, (z + up) * k]; }; }
  let parts = [...made, ...rest.map(p => { let tints = tintsOf(p); return tints ? { type: 'group', tints, parts: [p] } : p; })];
  return { parts: k === 1 ? parts : [{ type: 'group', rigid: true, stretch: [k, k, k], parts }], places, warp, up };
}
// The heel and the toes of a bare foot, or what there is of one: two places on the ground
let soles = new WeakMap();
function soleOf(foot) {
  if (!soles.has(foot)) {
    let all = [], look = (parts, before) => { for (let p of parts) { if (p.bone || p.item) continue; let at = add(before, p.at || [0, 0, 0]); if (p.type === 'group') look(p.parts, at); else if (p.type === 'skin') all.push(...p.sections.flat().map(q => add(q, at))); else if (p.type === 'box') for (let s of [-1, 1]) all.push(add(at, [0, (s * p.size[1]) / 2, 0])); } };
    look(foot.parts, [0, 0, 0]);
    let low = Math.min(...all.map(p => p[2])), flat = all.filter(p => p[2] < low + 1), ys = flat.map(p => p[1]);
    soles.set(foot, all.length ? [[0, Math.min(...ys), low], [0, Math.max(...ys), low]] : [[0, -4, -6], [0, 11, -6]]);
  }
  return soles.get(foot);
}

let whensOf = model => { let out = new Set(), look = p => { if (p.when) out.add(p.when); p.parts?.forEach(look); }; model.parts.forEach(look); return [...out]; };
// A person's states: poses, and then those that only parts have
export let lookNames = model => [...new Set([...(model.poses || []).map(p => p.name), ...whensOf(model)])];
let poseNamed = (model, name) => model.poses?.find(p => p.name === name) || model.poses?.[0];

let done = new WeakMap(), sources = new WeakMap(), hands = new WeakMap();
let plain = ({ body, colors, wardrobe, worn, outfits, gait, poses, ...rest }, parts) => ({ ...rest, parts });
// Worn clothes and coat shapes: parts stay the same objects across wear/setCoat, so dress/dressed must key on this or they keep old cloth
function wearPrint(model) {
  return JSON.stringify({
    worn: model.worn || {},
    body: model.body || {},
    colors: model.colors || {},
    coats: (model.wardrobe || []).map(w => [w.slot, w.name, w.coats || null, w.colors || null]),
  });
}
// The ordinary model that everyone else sees. One without a body stays the same object
export function dress(model) {
  if (!isPerson(model)) return model;
  let print = wearPrint(model), was = done.get(model);
  if (!was || was.print !== print) {
    // Body part objects are reused; drop their baked cloth so new coats take effect
    fleshes = new WeakMap();
    let held = new Map(), made = (pose, name) => {
      let { parts, places } = posedAs(model, pose, { when: name, free: true }), at = (id, p) => places[id]?.(p);
      // Palms, and the front of the neck for a collar leash (strings.js)
      held.set(name, { left: at('left_hand', [0, 0, -5]), right: at('right_hand', [0, 0, -5]), neck: at('neck', [0, 4, 2]) || at('head', [0, 3, -2]) });
      return parts;
    };
    let names = lookNames(model), out = plain(model, names.length ? names.map(name => ({ type: 'group', rigid: true, when: name, parts: made(poseNamed(model, name), name) })) : made(null));
    done.set(model, { print, out }), sources.set(out, model), hands.set(out, held);
  }
  return done.get(model).out;
}
// The one that a dressed one was made from, as in its file
export let asMade = model => sources.get(wholeOf(model)) || model;
// Where the palms and the front of the neck of a dressed one are in a state, in the model's px: { left, right, neck }, or undefined if it has no body
export let handsOf = (model, state) => hands.get(wholeOf(model))?.get(state);
// Only one state of it, without the others, for the editor. Its leaves are the same objects as in the model, so clicks find them
let shownAs = new WeakMap();
export function dressed(model, name) {
  let known = shownAs.get(model) || shownAs.set(model, new Map()).get(model), key = `${name || ''}\0${wearPrint(model)}`;
  if (!known.has(key)) {
    fleshes = new WeakMap();
    let { parts, places, warp } = posedAs(model, poseNamed(model, name), { when: name || undefined });
    known.set(key, { model: plain(model, parts), places, warp });
    if (known.size > 16) known.delete(known.keys().next().value);
  }
  return known.get(key);
}
// As the parts were made: no proportions, no pose, only one of each limb, and only what's worn. For painting its sides on a sheet
export let atRest = model => (isPerson(model) ? plain(model, posedAs(model, null, { shape: false, both: false, ground: false }).parts) : model);

// ---- For the editor: where a part is on the finished body. As frameOf in helpers/model.js, but with the pose and the proportions.
let STEP = 0.01;
let ways = (place, at) => { let from = place(at); return v => sub(place(at.map((n, i) => n + v[i] * STEP)), from).map(n => n / STEP); };
export function frameOn(model, path, name) {
  let last = -1, at = model, bone = null;
  path.forEach((i, n) => { at = at.parts[i]; if (at.bone) last = n, bone = at; });
  if (!bone) { let frame = frameOf(model, path), k = shares(model.body).height, by = p => p.map(n => n * k), big = f => ({ place: p => by(f.place(p)), way: p => by(f.way(p)) }); return { ...big(frame), parent: big(frame.parent) }; }
  let { places } = dressed(model, name), id = BONES[bone.bone][1] ? `left_${bone.bone}` : bone.bone, rest = path.slice(last + 1), part = path.reduce((x, i) => x.parts[i], model);
  if (!rest.length) { // the bone itself: its `at` is in the one that it's in
    let parentPath = path.slice(0, -1), up = parentPath.length ? frameOn(model, parentPath, name) : { place: p => p, way: p => p }, from = bone.at || [0, 0, 0];
    return { place: places[id], way: ways(places[id], [0, 0, 0]), parent: { place: up.place, way: parentPath.length ? ways(up.place, from) : p => p } };
  }
  let own = frameOf({ parts: bone.parts }, rest), place = p => places[id](own.place(p)), above = p => places[id](own.parent.place(p));
  return { place, way: ways(place, [0, 0, 0]), parent: { place: above, way: ways(above, part.at || [0, 0, 0]) } };
}
// How deep in a path the first thing is that isn't a bone: what a click picks
export function pickedAt(model, path) { let at = model, deep = 0; path.forEach((i, n) => { at = at.parts[i]; if (at.bone) deep = n + 1; }); return Math.min(path.length, deep + 1); }
export function boneAt(model, path) { let at = model, bone = null; for (let i of path) { at = at.parts[i]; if (at?.bone) bone = at.bone; } return bone; }
export function pathOfBone(model, bone) { let look = (parts, before) => { for (let [i, p] of parts.entries()) { if (p.bone === bone) return [...before, i]; let found = p.parts && look(p.parts, [...before, i]); if (found) return found; } return null; }; return look(model.parts, []); }

// ---- What the editor changes. Everything gives a new model.
// What stays as it was keeps its object, since meshes are kept by that
let every = (parts, fn) => { let next = parts.flatMap(p => { let inner = p.parts && p.type === 'group' ? every(p.parts, fn) : p.parts; return fn(inner === p.parts ? p : { ...p, parts: inner }, p); }); return next.length === parts.length && next.every((p, i) => p === parts[i]) ? parts : next; };
// Puts keys that a model has in the order of their file
let ordered = ({ body, colors, wardrobe, worn, outfits, gait, poses, animations, parts, ...rest }) => ({ ...rest, ...(body && Object.keys(body).length && { body }), ...(colors && Object.keys(colors).length && { colors }), ...(wardrobe?.length && { wardrobe }), ...(worn && Object.keys(worn).length && { worn }), ...(outfits?.length && { outfits }), ...(gait && Object.keys(gait).length && { gait }), ...(poses?.length && { poses }), ...(animations && { animations }), parts });

export function setBody(model, values) {
  let body = { ...model.body };
  for (let [key, value] of Object.entries(values)) {
    let about = ALL.find(([k]) => k === key);
    if (!about) throw new Error(`There's no proportion "${key}". There's: ${ALL.map(([k]) => k).join(', ')}`);
    if (about[5]) {
      let choice = value === null ? about[4] : about[5].find(c => c.toLowerCase() === String(value).trim().toLowerCase());
      if (!choice) throw new Error(`${about[1]} is one of ${about[5].join(', ')}`);
      if (choice === about[4]) delete body[key]; else body[key] = choice;
      continue;
    }
    let n = value === null ? about[4] : Number(value);
    if (!Number.isFinite(n)) throw new Error(`${about[1]} should be a number`);
    n = Math.max(about[2], Math.min(about[3], n));
    if (n === about[4]) delete body[key]; else body[key] = Math.round(n);
  }
  return ordered({ ...model, body });
}
export let resetBody = model => ordered({ ...model, body: {} });

// A model's things, by slot: [{ slot, items: [names] }], in the order of the body
export function slotsOf(model) {
  let used = new Set([...(model.wardrobe || []).map(w => w.slot)]), look = p => { if (p.slot) used.add(p.slot); p.parts?.forEach(look); };
  model.parts.forEach(look);
  return [...SLOTS.filter(s => used.has(s)), ...[...used].filter(s => !SLOTS.includes(s))].map(slot => ({ slot, items: (model.wardrobe || []).filter(w => w.slot === slot).map(w => w.name) }));
}
let thingIn = (model, slot, name) => (model.wardrobe || []).find(w => w.slot === slot && w.name === name);
// name: null takes off whatever is in that slot
export function wear(model, slot, name) {
  let { [slot]: gone, ...worn } = model.worn || {};
  if (name && !thingIn(model, slot, name)) throw new Error(`There's no "${name}" for ${slot}`);
  return ordered({ ...model, worn: name ? { ...worn, [slot]: name } : worn });
}
// ---- Outfits. The face, the hair and the underwear stay on, unless the outfit has its own
let STAYS = ['Face', 'Hair', 'Underwear top', 'Underwear bottom'];
let outfitIn = (model, name) => { let o = (model.outfits || []).find(o => o.name === name); if (!o) throw new Error(`"${model.name}" has no outfit "${name}"`); return o; };
let without = worn => Object.fromEntries(Object.entries(worn || {}).filter(([slot]) => STAYS.includes(slot)));
// Keeps what's worn now, all but the face, in place of any of the same name
export function saveOutfit(model, name) {
  let { Face, ...worn } = model.worn || {}; name = String(name).trim().slice(0, 60);
  if (!name) throw new Error('An outfit needs a name');
  if (!Object.keys(worn).length) throw new Error('Nothing is worn yet');
  let had = model.outfits || [], outfit = { name, worn };
  return ordered({ ...model, outfits: had.some(o => o.name === name) ? had.map(o => (o.name === name ? outfit : o)) : [...had, outfit] });
}
export let removeOutfit = (model, name) => (outfitIn(model, name), ordered({ ...model, outfits: model.outfits.filter(o => o.name !== name) }));
export let wearOutfit = (model, name) => ordered({ ...model, worn: { ...without(model.worn), ...outfitIn(model, name).worn } });
// Puts on a whole outfit of another character, and copies what isn't there yet
export function bringOutfit(model, from, name) {
  let { worn } = outfitIn(from, name), next = ordered({ ...model, worn: without(model.worn) });
  for (let [slot, item] of Object.entries(worn)) next = thingIn(next, slot, item) ? wear(next, slot, item) : bringItem(next, from, slot, item);
  return next;
}
// Outfits after a thing got another name, or is gone (to: null)
let refit = (outfits, slot, from, to) => outfits?.map(o => { if (o.worn[slot] !== from) return o; let { [slot]: _, ...worn } = o.worn; return { ...o, worn: to ? { ...o.worn, [slot]: to } : worn }; }).filter(o => Object.keys(o.worn).length);
export function freeName(taken, name) { let out = name; for (let i = 2; taken.includes(out); i++) out = `${name} ${i}`; return out; }

// A bare part, a bit larger all around, to make clothes from
function looser(p, n) {
  let r = v => Math.round(v * 100) / 100;
  if (p.type === 'skin') return { ...p, sections: p.sections.map(s => { let c = s.reduce((a, q) => add(a, q), [0, 0, 0]).map(v => v / s.length); return s.map(q => { let d = sub(q, c), long = Math.hypot(...d); return long < 1e-6 ? q : q.map((v, i) => r(v + (d[i] / long) * n)); }); }) };
  if (p.type === 'turned') return { ...p, outline: p.outline.map(([a, b]) => [a > 0 ? r(a + n) : 0, b]) };
  if (p.type === 'tube') return { ...p, radius: r(p.radius + n) };
  if (p.type === 'box') return { ...p, size: p.size.map(v => r(v + 2 * n)), at: add(p.at || [0, 0, 0], [0, 0, -n]).map(r) };
  if (p.type === 'beam') return { ...p, size: p.size.map(v => r(v + 2 * n)) };
  if (p.type === 'cut') return { ...p, thick: r(p.thick + 2 * n) };
  return p;
}
// A new thing to wear, which is put on. covers: the slots whose bare parts it starts with, each `loose` px larger, or [] for nothing yet
// coats: cloth on the body itself, see COAT, and then it covers nothing. pattern: one of PATTERNS, for its slot and its cloth
export function addItem(model, { slot, name, pattern, coats, thick, covers, loose = 0.8, swatch, color }) {
  if (pattern) { let p = PATTERNS[pattern]; if (!p) throw new Error(`There's no pattern "${pattern}". There's: ${Object.keys(PATTERNS).join(', ')}`); slot ||= p.slot, name ||= freeName((model.wardrobe || []).filter(w => w.slot === slot).map(w => w.name), pattern), coats = p.coats, thick ??= p.thick; }
  if (coats) covers ??= []; else covers ??= [slot];
  if (!isPerson(model)) throw new Error('This model has no body yet');
  slot = String(slot || '').trim().slice(0, 40), name = String(name || '').trim().slice(0, 60);
  if (!slot || !name) throw new Error('It needs a slot and a name');
  if (thingIn(model, slot, name)) throw new Error(`There's a "${name}" for ${slot} already`);
  let dressedUp = p => (p.parts && p.type === 'group' ? { ...p, parts: p.parts.map(dressedUp) } : (({ slot: _, item, faces, on, ...q }) => ({ ...looser(q, loose), ...(swatch && !['glow', 'model'].includes(q.type) && { swatch }) }))(p));
  let copy = (parts, inSlot) => parts.flatMap(p => {
    let next = p.bone ? { ...p, parts: copy(p.parts, false) } : p;
    return covers.includes(p.slot) && !p.item && !p.bone ? [next, { ...dressedUp(p), slot, item: name }] : [next];
  });
  return wear(ordered({ ...model, wardrobe: [...(model.wardrobe || []), { slot, name, hides: Object.fromEntries(covers.map(s => [s, slot === 'Armor' ? 'all' : 'body'])), ...(coats && { coats: coats.map(c => ({ ...structuredClone({ ...COAT, ...c }), ...(swatch && { swatch }), ...(thick !== undefined && { thick }) })) }), ...(color && swatch && { colors: cleanColors({ [swatch]: color }, 'Its color') }) }], parts: copy(model.parts) }), slot, name);
}
export function removeItem(model, slot, name) {
  let { [slot]: now, ...rest } = model.worn || {};
  return ordered({ ...model, wardrobe: (model.wardrobe || []).filter(w => w.slot !== slot || w.name !== name), worn: now === name ? rest : model.worn, outfits: refit(model.outfits, slot, name, null), parts: every(model.parts, p => (p.slot === slot && p.item === name ? [] : [p])) });
}
export function renameItem(model, slot, from, to) {
  to = String(to).trim().slice(0, 60);
  if (!to || to === from) return model;
  if (thingIn(model, slot, to)) throw new Error(`There's a "${to}" for ${slot} already`);
  return ordered({ ...model, wardrobe: model.wardrobe.map(w => (w.slot === slot && w.name === from ? { ...w, name: to } : w)), worn: model.worn?.[slot] === from ? { ...model.worn, [slot]: to } : model.worn, outfits: refit(model.outfits, slot, from, to), parts: every(model.parts, p => [p.slot === slot && p.item === from ? { ...p, item: to } : p]) });
}
// how: null shows what's in the other slot, 'body' hides the body's own parts there, 'all' what's worn there too
export function setHides(model, slot, name, other, how) {
  if (![null, 'body', 'all'].includes(how)) throw new Error('It hides null, "body" or "all"');
  if (!thingIn(model, slot, name)) throw new Error(`There's no "${name}" for ${slot}`);
  return ordered({ ...model, wardrobe: model.wardrobe.map(w => { if (w.slot !== slot || w.name !== name) return w; let { [other]: _, ...hides } = w.hides || {}; return { ...w, hides: how ? { ...hides, [other]: how } : hides }; }) });
}
// The swatches of a thing, or of the body itself without one: what can be colored, in the order of how much they're used
export function materialsOf(model, slot, name) {
  let count = new Map(), more = s => s && count.set(s, (count.get(s) || 0) + 1), look = (p, inside) => { let mine = name ? inside || (p.slot === slot && p.item === name) : !p.item; if (mine) for (let s of p.type === 'glow' ? [] : [p.type === 'card' && p.faces?.cutout ? '' : p.swatch, ...Object.values(p.faces || {})]) if (!p.tint) more(s); if (name || !p.item) p.parts?.forEach(q => look(q, mine && !!name)); };
  model.parts.forEach(p => look(p, false)), thingIn(model, slot, name)?.coats?.forEach(c => more(c.swatch));
  // Anatomy coats are injected in coatsOn — list their swatches for Body → Colors
  let b = shares(model.body);
  if (!name && b.pussy > 0) more(PUSSY_SWATCH);
  if (!name && b.pubes > 0) more(PUBES_SWATCH);
  return [...count].sort((a, b) => b[1] - a[1]).map(([s]) => s);
}
// color: '#rrggbb', or null for the swatch's own. Without a slot and a name, the body's
export function setColor(model, slot, name, swatch, color) {
  if (color !== null && !isColor(color)) throw new Error('A color is such as #ff88cc');
  if (name && !thingIn(model, slot, name)) throw new Error(`There's no "${name}" for ${slot}`);
  if (!materialsOf(model, slot, name).includes(swatch)) throw new Error(`Nothing there has the swatch "${swatch}". There's: ${materialsOf(model, slot, name).join(', ')}`);
  let next = (colors = {}) => { let { [swatch]: _, ...rest } = colors; return color ? { ...rest, [swatch]: color.toLowerCase() } : rest; };
  if (!name) return ordered({ ...model, colors: next(model.colors) });
  return ordered({ ...model, wardrobe: model.wardrobe.map(w => { if (w.slot !== slot || w.name !== name) return w; let { colors, ...rest } = w, now = next(colors); return Object.keys(now).length ? { ...rest, colors: now } : rest; }) });
}
function cleanColors(colors, its) {
  if (!colors || typeof colors !== 'object' || !Object.entries(colors).every(([k, v]) => k.length <= 100 && isColor(v))) throw new Error(`${its} can't be right`);
  return Object.fromEntries(Object.entries(colors).map(([k, v]) => [k, v.toLowerCase()]));
}
// What else a thing has: { heel, sole }, in px. 0 is without
export function setItem(model, slot, name, values) {
  let thing = thingIn(model, slot, name);
  if (!thing) throw new Error(`There's no "${name}" for ${slot}`);
  let next = { ...thing };
  for (let k of ['heel', 'sole']) if (values[k] !== undefined) { let n = Number(values[k]); if (!Number.isFinite(n)) throw new Error(`Its ${k} should be a number`); n = round(Math.max(0, Math.min(SHOES[k], n))); if (n) next[k] = n; else delete next[k]; }
  return ordered({ ...model, wardrobe: model.wardrobe.map(w => (w === thing ? next : w)) });
}
export let SHOES = { heel: 12, sole: 8 };
// Cloth of a thing: values of COAT, and `bone`. at: which of its areas, or none for a new one. values: null takes it away
export function setCoat(model, slot, name, at, values) {
  let thing = thingIn(model, slot, name), list = [...(thing?.coats || [])];
  if (!thing) throw new Error(`There's no "${name}" for ${slot}`);
  if (at === undefined || at === null) list.push({ ...structuredClone(COAT), bone: 'torso', ...values });
  else if (!list[at]) throw new Error(`"${name}" has no area ${at}`);
  else if (values) list[at] = { ...list[at], ...values }, Object.keys(list[at]).forEach(k => list[at][k] === null && delete list[at][k]);
  else list.splice(at, 1);
  return ordered({ ...model, wardrobe: model.wardrobe.map(w => { if (w !== thing) return w; let { coats, ...rest } = w; return list.length ? { ...rest, coats: cleanCoats(list, `The cloth of ${name}`) } : rest; }) });
}
export function cleanCoats(list, its) {
  let ok = (fine, what = its) => { if (!fine) throw new Error(`${what} can't be right`); }, share = n => { n = Number(n); ok(Number.isFinite(n)); return round(Math.max(0, Math.min(100, n))); };
  ok(Array.isArray(list));
  return list.map(c => {
    ok(c && BONES[c.bone]); let { top, bottom, across, thick, swatch, only, scale = 1 } = { ...COAT, ...c };
    ok([top, bottom].every(v => Array.isArray(v) && v.length === 4) && Array.isArray(across) && across.length === 2 && typeof swatch === 'string' && Number.isFinite(Number(thick)) && Number.isFinite(Number(scale)) && [undefined, '', 'left', 'right'].includes(only));
    return { bone: c.bone, swatch: swatch.slice(0, 100), thick: round(Math.max(0, Math.min(4, Number(thick)))), top: top.map(share), bottom: bottom.map(share), across: across.map(share), ...(Number(scale) !== 1 && { scale: round(Math.max(0.1, Math.min(10, Number(scale)))) }), ...(only && SIDED(c.bone) && { only }) };
  });
}
// Copies a thing from another character, to the same bones, and puts it on. Whatever they're shaped like, it fits if both started from the same mannequin
// What a thing is made of, whatever its name and its colors, to tell whether two are the same
function makeOf(model, slot, name) {
  let { name: _, colors, ...thing } = thingIn(model, slot, name), at = [], keys = x => (Array.isArray(x) ? x.map(keys) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, keys(x[k])])) : x);
  let look = (parts, bone) => { for (let p of parts) if (p.slot === slot && p.item === name) at.push(JSON.stringify([bone, keys({ ...p, item: '' })])); else if (p.parts) look(p.parts, p.bone || bone); };
  look(model.parts, ''); return JSON.stringify([keys(thing), at.sort()]);
}
// Before something is copied that has a shape for each pose, such as a tail that swings: { model, from }, where the model has the frames that it moves in, and the thing only those that the model has.
// Where the other's body stands still in an animation and only such things move, as in "Standing", a model with a single frame there gets as many, all in its own pose
function framed(model, from, slot, name) {
  let whens = new Set(), look = parts => { for (let p of parts) if (p.slot === slot && p.item === name) p.when && whens.add(p.when); else if (p.parts) look(p.parts); };
  look(from.parts);
  if (!whens.size) return { model, from };
  let poses = [...(model.poses || [])], still = a => { let all = a.states.map(s => from.poses?.find(p => p.name === s)), as = p => JSON.stringify([p.up || 0, p.turns]); return all.every(p => p && as(p) === as(all[0])); };
  let animations = model.animations?.map(a => {
    let other = from.animations?.find(b => b.name.toLowerCase() === a.name.toLowerCase()), own = poses.find(p => p.name === a.states[0]);
    if (!own || new Set(a.states).size > 1 || !other || new Set(other.states).size < 2 || !other.states.every(s => whens.has(s)) || !still(other)) return a;
    if (other.states.some(s => s !== own.name && poses.some(p => p.name === s))) return a; // those are something else here
    for (let name of new Set(other.states)) if (name !== own.name) poses.push({ ...structuredClone(own), name });
    let { footsteps, effects, holds, ...rest } = a; // those are for its own frame
    return { ...rest, states: [...other.states], fps: other.fps };
  });
  let gone = new Set((from.poses || []).map(p => p.name).filter(n => whens.has(n) && !poses.some(p => p.name === n)));
  if (gone.size === whens.size) gone.delete([...whens][0]); // one shape is left, for all poses
  return { model: poses.length > (model.poses?.length || 0) ? ordered({ ...model, poses, animations }) : model, from: gone.size ? { ...from, parts: every(from.parts, p => (p.slot === slot && p.item === name && gone.has(p.when) ? [] : [p])) } : from };
}
export function bringItem(model, from, slot, name) {
  let thing = thingIn(from, slot, name);
  if (!isPerson(model)) throw new Error('This model has no body yet');
  if (!thing) throw new Error(`"${from.name}" has no "${name}" for ${slot}`);
  ({ model, from } = framed(model, from, slot, name));
  // What's there already is only put on, in the colors that it has here
  let alike = (model.wardrobe || []).filter(w => w.slot === slot && (w.name === name || w.name.startsWith(`${name} `))), made = alike.length && makeOf(from, slot, name), had = alike.find(w => makeOf(model, slot, w.name) === made);
  if (had) return wear(model, slot, had.name);
  let free = freeName((model.wardrobe || []).filter(w => w.slot === slot).map(w => w.name), name), byBone = new Map(), missing = new Set();
  let look = (parts, bone) => { for (let p of parts) { if (p.slot === slot && p.item === name) { if (!byBone.has(bone)) byBone.set(bone, []); byBone.get(bone).push({ ...p, item: free }); } else if (p.parts) look(p.parts, p.bone || bone); } };
  look(from.parts, '');
  let there = bonesOf(model);
  for (let bone of byBone.keys()) if (bone && !there[bone]) missing.add(BONE_NAMES[bone]);
  if (missing.size) throw new Error(`This body has no ${[...missing].join(', ')} for it`);
  let parts = [...every(model.parts, p => [p.bone && byBone.has(p.bone) ? { ...p, parts: [...p.parts, ...byBone.get(p.bone)] } : p]), ...(byBone.get('') || [])];
  return wear(ordered({ ...model, wardrobe: [...(model.wardrobe || []), { ...thing, name: free }], parts }), slot, free);
}

export function addPose(model, name, from) {
  name = freeName(lookNames(model), String(name || 'Pose').trim().slice(0, 60) || 'Pose');
  let was = model.poses?.find(p => p.name === from);
  return { model: ordered({ ...model, poses: [...(model.poses || []), { name, turns: { ...was?.turns }, ...(was?.up && { up: was.up }) }] }), name };
}
export function setPose(model, name, change) {
  if (!model.poses?.some(p => p.name === name)) throw new Error(`There's no pose "${name}"`);
  return ordered({ ...model, poses: model.poses.map(p => {
    if (p.name !== name) return p;
    let turns = { ...p.turns, ...change.turns }, up = change.up ?? p.up ?? 0;
    for (let [id, t] of Object.entries(turns)) if (!t || !t.some(Boolean)) delete turns[id];
    return { name, turns, ...(up && { up }) };
  }) });
}
export let removePose = (model, name) => ordered({ ...model, poses: model.poses.filter(p => p.name !== name) });
// Animations and parts that are only there in it say the new name
export function renamePose(model, from, to) {
  to = String(to).trim().slice(0, 60);
  if (!to || to === from) return model;
  if (lookNames(model).includes(to)) throw new Error(`There's a "${to}" already`);
  return ordered({ ...model, poses: model.poses.map(p => (p.name === from ? { ...p, name: to } : p)), animations: model.animations?.map(a => ({ ...a, states: a.states.map(s => (s === from ? to : s)) })), parts: every(model.parts, p => [p.when === from ? { ...p, when: to } : p]) });
}
// Left does what right did, and the other way around, as for the other half of a walk
export function swapSides(model, name) {
  let pose = model.poses.find(p => p.name === name), other = id => (id.startsWith('left_') ? id.replace('left_', 'right_') : id.startsWith('right_') ? id.replace('right_', 'left_') : id);
  return ordered({ ...model, poses: model.poses.map(p => (p === pose ? { ...p, turns: Object.fromEntries(Object.entries(p.turns).map(([id, t]) => [other(id), other(id) === id ? [t[0], -t[1], -t[2]] : t])) } : p)) });
}

// Joints for a body that's `high` px, with nothing on them yet: to make a mannequin from nothing. What's in the model already stays, beside them
export function startBody(model) {
  if (isPerson(model)) return model;
  let k = model.size[2] / 128, bone = (name, at, ...parts) => ({ type: 'group', name: BONE_NAMES[name], bone: name, at: at.map(n => round(n * k)), parts });
  let arm = bone('upper_arm', [13, -0.4, 23.4], bone('forearm', [0, 0, -22], bone('hand', [0, 0, -19]))), leg = bone('thigh', [6.8, 0, 0], bone('shin', [0, 0, -31], bone('foot', [0, 0, -29])));
  let whole = bone('hips', [0, 0, 66], bone('torso', [0, 0, 12], bone('neck', [0, 0, 28], bone('head', [0, 0, 5])), arm), leg);
  return ordered({ ...model, poses: model.poses || [{ name: 'Standing', turns: { left_upper_arm: [0, 8, 0], right_upper_arm: [0, 8, 0] } }], parts: [whole, ...model.parts] });
}

// ---- How someone walks. Every character has poses and animations of its own, so each can move in its own way.
// [key, name, least, most, usual]
export let GAIT = [['stride', 'Stride', 5, 45, 26], ['knees', 'Knee lift', 10, 90, 46], ['swing', 'Arm swing', 0, 60, 22], ['elbows', 'Bent elbows', 0, 100, 16], ['apart', 'Arms apart', 0, 40, 7], ['sway', 'Hip sway', 0, 20, 4], ['shoulders', 'Shoulder roll', 0, 25, 5], ['lean', 'Lean forward', -15, 30, 2], ['head', 'Head down', -25, 40, 0], ['bounce', 'Bounce', 0, 8, 0], ['speed', 'Speed', 4, 12, 12]];
let STEPS = 8, walkNames = Array.from({ length: STEPS }, (_, i) => `Walk ${i + 1}`);
// Makes the poses "Walk 1" to "Walk 8", or makes them anew, and the animation "Walking", if it's not there. The left foot lands in the first, the right one in the fifth
export function makeWalk(model, traits = {}) {
  let gait = { ...model.gait }, whole = Math.round;
  for (let [key, value] of Object.entries(traits)) {
    let about = GAIT.find(([k]) => k === key), n = Number(value);
    if (!about) throw new Error(`There's no "${key}" in a walk. There's: ${GAIT.map(([k]) => k).join(', ')}`);
    if (!Number.isFinite(n)) throw new Error(`${about[1]} should be a number`);
    gait[key] = whole(Math.max(about[2], Math.min(about[3], n)));
  }
  let g = { ...Object.fromEntries(GAIT.map(([k, , , , usual]) => [k, usual])), ...gait }, poses = walkNames.map((name, i) => {
    let f = (i / STEPS) * 2 * Math.PI, turns = {};
    let set = (id, ...t) => { t = t.map(n => whole(n) || 0); if (t.some(Boolean)) turns[id] = t; };
    set('hips', 0, g.sway * 0.6 * Math.sin(f), -g.sway * Math.cos(f)), set('torso', g.lean, -g.sway * 0.8 * Math.sin(f), (g.shoulders + g.sway) * Math.cos(f)), set('head', g.head, 0, -g.shoulders * 0.6 * Math.cos(f));
    for (let [side, a] of [['left', f], ['right', f + Math.PI]]) {
      let forward = Math.cos(a), thigh = g.stride * forward + 2, knee = 5 + g.knees * Math.max(0, -Math.sin(a - 0.3));
      set(`${side}_thigh`, thigh, 0, 0), set(`${side}_shin`, -knee, 0, 0), set(`${side}_foot`, (knee - thigh) * 0.75 + (forward > 0.9 ? 8 : 0), 0, 0);
      set(`${side}_upper_arm`, -g.swing * forward - g.lean, g.apart, 0), set(`${side}_forearm`, g.elbows - g.swing * 0.4 * forward, 0, 0);
    }
    let up = Math.round(g.bounce * Math.max(0, Math.sin(2 * f)) * 10) / 10;
    return { name, turns, ...(up && { up }) };
  });
  let others = (model.poses || []).filter(p => !walkNames.includes(p.name)), list = model.animations || [], fps = g.speed, there = list.some(a => a.name.toLowerCase() === 'walking');
  let animations = there ? list.map(a => (a.name.toLowerCase() === 'walking' ? { ...a, fps } : a)) : [...list, { name: 'Walking', states: walkNames, fps, footsteps: walkNames.map((_, i) => (i % 4 ? '' : 'boots')) }];
  return ordered({ ...model, gait, poses: [...others, ...poses], animations });
}

// What's wrong with how the parts of a body are in each other, or ''. A file with that couldn't be opened again
export function wrongBody(model) {
  let seen = new Set(), wrong = '', look = (p, inside) => {
    if (p.bone) {
      let name = BONE_NAMES[p.bone]?.toLowerCase(), parent = BONES[p.bone]?.[0];
      if (seen.has(p.bone)) wrong ||= `A body can only have one ${name}: the other side is made by itself`;
      seen.add(p.bone);
      if (parent !== inside) wrong ||= parent ? `The ${name} has to be right in the ${BONE_NAMES[parent].toLowerCase()}` : `The ${name} can't be in another group`;
      if (p.rotate?.some(Boolean) || p.repeat?.length || p.joint || p.when) wrong ||= `The ${name} is a part of the body, so it can't be turned, repeated or only there in a state. Turn it in a pose, or do that with a group in it`;
    }
    if (p.type === 'group') p.parts.forEach(q => look(q, p.bone || 'other'));
  };
  model.parts.forEach(p => look(p, null));
  return wrong;
}

// ---- Checks what a file has, for cleanModel in helpers/model.js, whose helpers it gets. Gives the keys that a model gets from it
export function cleanBody(x, { ok, number, numbers, label }) {
  let its = 'Its body', out = {};
  let list = p => p && typeof p === 'object' && (p.type !== 'group' || (Array.isArray(p.parts) && p.parts.every(list))), wrong = Array.isArray(x.parts) && x.parts.every(list) ? wrongBody(x) : '';
  if (wrong) throw new Error(wrong);
  // It was a number up to 100 at first
  let chosen = (v, name, choices) => { if (choices === CUPS && Number.isFinite(v)) v = choices[Math.max(0, Math.min(choices.length - 1, Math.round((v / 100) * (choices.length - 1))))]; ok(choices.includes(v), name); return v; };
  if (x.body) { ok(typeof x.body === 'object', its); let body = Object.fromEntries(ALL.filter(([k]) => x.body[k] !== undefined).map(([k, name, least, most, usual, choices]) => [k, choices ? chosen(x.body[k], name, choices) : number(x.body[k], name, least, most)]).filter(([k, v]) => !ALL.some(([key, , , , usual, choices]) => key === k && choices && v === usual))); if (Object.keys(body).length) out.body = body; }
  if (x.colors && Object.keys(x.colors).length) out.colors = cleanColors(x.colors, 'The colors of the body');
  if (x.wardrobe?.length) {
    ok(Array.isArray(x.wardrobe), 'Its wardrobe');
    let keys = new Set();
    out.wardrobe = x.wardrobe.map(w => {
      let slot = label(w?.slot, 'A slot'), name = label(w?.name, 'The name of something to wear'), key = `${slot}\n${name}`;
      ok(slot && name && !keys.has(key), `Its wardrobe, where everything in a slot needs a name of its own,`), keys.add(key);
      return { slot, name, hides: Object.fromEntries(Object.entries(w.hides || {}).map(([k, how]) => [label(k, 'A slot'), ok(['body', 'all'].includes(how), `What ${name} hides`) || how])), ...(w.coats?.length && { coats: cleanCoats(w.coats, `The cloth of ${name}`) }), ...(w.colors && Object.keys(w.colors).length && { colors: cleanColors(w.colors, `The colors of ${name}`) }), ...Object.fromEntries(Object.keys(SHOES).filter(k => w[k]).map(k => [k, Math.max(0, Math.min(SHOES[k], number(w[k], `The ${k} of ${name}`)))])) };
    });
  }
  if (x.worn) { let worn = Object.entries(x.worn).filter(([slot, name]) => out.wardrobe?.some(w => w.slot === slot && w.name === name)); if (worn.length) out.worn = Object.fromEntries(worn); }
  if (x.outfits?.length) { ok(Array.isArray(x.outfits) && x.outfits.every(o => o && o.worn && typeof o.worn === 'object'), 'The outfits'); out.outfits = x.outfits.map(o => ({ name: label(o.name, 'The name of an outfit'), worn: Object.fromEntries(Object.entries(o.worn).filter(([slot, name]) => out.wardrobe?.some(w => w.slot === slot && w.name === name))) })).filter(o => Object.keys(o.worn).length); }
  if (x.gait) { let gait = Object.fromEntries(GAIT.filter(([k]) => x.gait[k] !== undefined).map(([k, name, least, most]) => [k, number(x.gait[k], name, least, most)])); if (Object.keys(gait).length) out.gait = gait; }
  if (x.poses?.length) {
    ok(Array.isArray(x.poses), 'Its poses');
    let names = new Set();
    out.poses = x.poses.map(p => {
      let name = label(p?.name, "A pose's name");
      ok(name && !names.has(name), 'Its poses, which all need a name of their own,'), names.add(name);
      return { name, turns: Object.fromEntries(Object.entries(p.turns || {}).map(([id, t]) => [ok(JOINTS.some(j => j.id === id), `What ${name} turns`) || id, numbers(t, 3, `What ${name} turns`, -360, 360)])), ...(p.up && { up: number(p.up, `How high ${name} is`) }) };
    });
  }
  return out;
}
