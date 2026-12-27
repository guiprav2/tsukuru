// Leads to another room: params { to, at: [x, y], dir, sfx, door, walk }. `to` is a room, or a list of [condition, room],
// of which the first that holds counts. `door` is the name of a thing that's put in its state "Open" first, and `walk`
// how many px the hero walks into it.
import { holds } from '../../helpers/room-extras.js';

export default async s => {
  let { to, at, dir, sfx, door, walk = 26, locked } = s.params;
  let shut = [].concat(locked || []).find(x => holds(x.when, s.flags));
  if (shut) return s.say(shut.who ?? null, ...[].concat(shut.text), { font: shut.font });
  if (Array.isArray(to)) to = to.find(([when]) => holds(when, s.flags))?.[1];
  s.sfx(sfx);
  if (door) {
    s.state(door, 'Open');
    await s.wait(220);
    await s.walk('hero', ['up', walk]);
    s.forget(door); // it's closed again the next time
  }
  await s.go(to, { at, dir });
};
