// Pictures, decoded and kept for as long as the game runs. An <img> or a CSS background with the same address shows at
// once then, too.
let pictures = new Map();

export async function keepPicture(url) {
  if (!pictures.has(url)) {
    let img = new Image();
    img.src = url;
    pictures.set(url, img.decode().then(() => img));
    pictures.get(url).catch(() => pictures.delete(url));
  }
  let img = await pictures.get(url);
  await img.decode(); // browsers may drop the pixels of what hasn't been shown in a while
  return img;
}

export let dropPictures = () => pictures.clear();
