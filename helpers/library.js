// Files that come with Tsukuru, whatever project is open: library/ has models and zones to start from.
import { load } from './yaml.js';

export let urlOf = path => `${(globalThis.rootPrefix || '/').replace(/\/$/, '')}/${path.split('/').map(encodeURIComponent).join('/')}`;
export async function libraryBlob(path) {
  let res = await fetch(urlOf(path.startsWith('media/') ? path : `library/${path}`), { cache: 'no-cache' });
  // Servers that answer unknown paths with the start page
  if (!res.ok || /text\/html/.test(res.headers.get('content-type'))) throw new Error(`${path} isn't there`);
  return res.blob();
}
export let libraryYaml = async path => load(await (await libraryBlob(path)).text());
