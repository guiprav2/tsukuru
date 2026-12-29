// Someone talks. params.pages is a list of { when?, who?, text (or a list of texts), set?, sfx?, font? }, and the first whose
// condition holds is the one said. set turns a flag on after it.
import { holds } from '../../helpers/room_extras.js';

export default async s => {
  let page = [].concat(s.params.pages || s.params).find(p => holds(p.when, s.flags));
  if (!page) return;
  s.sfx(page.sfx);
  await s.say('who' in page ? page.who : (s.from?.name ?? null), ...[].concat(page.text), { font: page.font });
  if (page.set) s.set(page.set);
};
