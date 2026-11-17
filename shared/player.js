// Replays the prerendered loop. Decoding a frame is one table lookup per run of pixels, instead
// of simulating 1,152 cells, and each frame is decoded once and then cached (about 150 KB for
// the loop). A level is just a different palette.
import { LENGTH, HEADERS, LOOP } from './frames.js';
import { runTable } from './codec.js';

export const LEVELS = HEADERS.length;
const TABLE = runTable();

const clamp = level => Math.max(1, Math.min(LEVELS, Math.round(level) || 1));

export function createPlayer(level = 3) {
  return { level: clamp(level), frame: 0, parts: [], cache: [] };
}

export function setLevel(p, level) {
  p.level = clamp(level);
}

function decode(p, index) {
  const parts = p.parts,
    frame = LOOP[index];
  let n = 0;
  for (let i = 0; i < frame.length; i++) parts[n++] = TABLE[frame.charCodeAt(i)];
  parts.length = n;
  return parts.join('');
}

export function next(p) {
  const index = p.frame;
  let pixels = p.cache[index];
  if (pixels === undefined) pixels = p.cache[index] = decode(p, index);
  p.frame = (index + 1) % LENGTH;
  return HEADERS[p.level - 1] + pixels;
}
