// The ZIPs in downloads/, which bin/assets.mjs makes: what pages/assets.html shows and what it downloads are the same files.
import { urlOf } from './library.js';
import { load } from './yaml.js';
import { unzip } from './zip.js';

// With its version, so that browsers can keep it until it changes
export let assetUrl = ({ zip, version }) => `${urlOf(`downloads/${zip}`)}?v=${version}`;
async function get(url, name) {
  let res = await fetch(url);
  if (!res.ok || /text\/html/.test(res.headers.get('content-type'))) throw new Error(`${name} isn't there`);
  return res;
}
export async function listAssets() { return load(await (await get(urlOf('downloads/assets.yaml'), 'The list of assets')).text()).sections; }
// Its files, as bytes by path
export async function fetchAsset(asset) {
  let files = new Map();
  for (let [path, read] of await unzip(await (await get(assetUrl(asset), asset.zip)).blob())) files.set(path, await read());
  return files;
}
