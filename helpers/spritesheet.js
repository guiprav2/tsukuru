let loaded = new Map();

// Decodes a project image once (e.g. 'media/effect/purple_slash.png') and resolves to its URL.
export function loadSheet(path) {
  if (!loaded.has(path)) {
    let img = new Image();
    img.src = (globalThis.rootPrefix || '/').replace(/\/$/, '') + '/' + path;
    // Keep the Image itself, so the browser holds on to the decoded pixels.
    loaded.set(path, img.decode().then(() => img));
    loaded.get(path).catch(() => loaded.delete(path));
  }
  return loaded.get(path).then(img => img.src);
}

// Plays a one-row spritesheet once over the middle of `target`, by stepping background-position
// with a CSS transition. Resolves on transitionend, after removing the effect.
//
// `target` must be positioned. For `blend` to reach the scenery behind the target, neither it nor
// its ancestors below the scenery may create a stacking context (transform, opacity, filter, z-index).
export async function playSpritesheet(target, { src, frames, width, height, duration = 600, scale = 1, blend = 'normal' }) {
  let url = await loadSheet(src);
  let el = document.createElement('div');
  Object.assign(el.style, {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: width + 'px',
    height: height + 'px',
    transform: `translate(-50%, -50%) scale(${scale})`,
    background: `url("${url}") 0 0 / ${width * frames}px ${height}px no-repeat`,
    mixBlendMode: blend,
    pointerEvents: 'none',
  });
  target.append(el);
  el.getBoundingClientRect(); // commit frame 0, so the change below transitions

  await new Promise(resolve => {
    el.addEventListener('transitionend', resolve, { once: true });
    el.addEventListener('transitioncancel', resolve, { once: true }); // e.g. page navigated away
    el.style.transition = `background-position ${duration}ms steps(${frames}, end)`;
    el.style.backgroundPosition = `${-width * frames}px 0`;
  });
  el.remove();
}
