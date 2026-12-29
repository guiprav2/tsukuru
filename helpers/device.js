// Tsukuru's editors need a mouse, a keyboard and room, so phones and tablets only get the landing page. This goes by the device and not by the
// window's width, so that a narrow window on a computer still works.
export function isMobile(n = globalThis.navigator) {
  if (!n) return false;
  if (n.userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile/i.test(n.userAgent || '')) return true;
  return /Macintosh/.test(n.userAgent || '') && n.maxTouchPoints > 1; // iPads say that they're Macs, which have no touch screens
}
// Goes to the landing page on a phone or tablet, and says whether it did
export async function turnAway() {
  if (!isMobile()) return false;
  await new Promise(done => setTimeout(done)); // the page is still being attached
  history.replaceState(null, '', location.pathname.replace(/[^/]*$/, window.rootPrefix ? 'index.html' : '')); // so that Back doesn't lead here again
  dispatchEvent(new PopStateEvent('popstate'));
  return true;
}
