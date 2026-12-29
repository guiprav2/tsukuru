// Rooms' images, by their path in the project (helpers/room-store.js)
import { listFiles, readFile, removeFile, writeFile } from './projects.js';

export let putImage = (path, blob) => writeFile(path, blob);
export let getImage = path => readFile(path); // or null
export let deleteImage = path => removeFile(path);
export let imageKeys = folder => listFiles(folder);
