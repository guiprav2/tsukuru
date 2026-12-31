// Plays the music that rooms bring themselves (helpers/room_music.js) in games. controllers/engine.js says when.
import { files } from '../helpers/data.js';
import { RoomMusic } from '../helpers/room_music.js';

export let roomMusic = new RoomMusic(path => files.read(path));
