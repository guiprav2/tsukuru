// Turns an element fully white at once, then lets its colors come back with a CSS transition.
// Resolves on transitionend. (contrast(0) makes every pixel mid-gray, and brightness(2) makes that white.)
export async function flashWhite(el, { hold = 60, duration = 260 } = {}) {
  el.style.transition = 'none';
  el.style.filter = 'contrast(0) brightness(2)';
  el.getBoundingClientRect(); // commit the white, so the change below transitions

  await new Promise(resolve => {
    el.addEventListener('transitionend', resolve, { once: true });
    el.addEventListener('transitioncancel', resolve, { once: true });
    el.style.transition = `filter ${duration}ms ease-in ${hold}ms`;
    el.style.filter = 'contrast(1) brightness(1)';
  });
  el.style.transition = '';
  el.style.filter = '';
}
