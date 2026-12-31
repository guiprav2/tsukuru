// Someone talks. params.pages is a list of { when?, who?, text (or a list of texts), set?, sfx?, font? }, and the first whose
// condition holds is the one said. set turns a flag on after it. While something is said, a door stays shut and a portal takes nobody
// through, unless that page has `then: true`. So a locked door is one page with `when: '!key'`.
import { holds } from '../../helpers/room_extras.js';

export default async event => {
  let s = event.detail;
  let page = [].concat(s.params.pages || s.params).find(p => holds(p.when, s.flags));
  if (!page) return;
  if (!page.then) event.preventDefault();
  s.sfx(page.sfx);
  await s.say('who' in page ? page.who : (s.from?.name ?? null), ...[].concat(page.text), { font: page.font });
  if (page.set) s.set(page.set);
};
