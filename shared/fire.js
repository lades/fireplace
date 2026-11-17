// A pixel fire across the whole 72×16 front display, as if something burns just below the Bar:
// a heat field that rises, spreads, and cools each step. Steps allocate nothing, because the
// Bar's JavaScript engine is several hundred times slower than a laptop.
export const WIDTH = 72;
export const HEIGHT = 16;
export const LEVELS = 5;

export const PALETTE = [
  ['0', '#000000'],
  ['1', '#1A0400'],
  ['2', '#3D0B01'],
  ['3', '#701A04'],
  ['4', '#B0300A'],
  ['5', '#E0561A'],
  ['6', '#F5862A'],
  ['7', '#FFB54A'],
  ['8', '#FFE29A'],
];

// The field has a cold column on each side, so neighbor reads never leave the row, and two
// hidden source rows below the display.
const SPAN = WIDTH + 2;
const ROWS = HEIGHT + 2;

// Heat 0–255 maps to the nine fire colors, with more of the range spent on bright ones.
const STOPS = [16, 34, 52, 72, 94, 118, 146, 180];
const SHADE = new Uint8Array(256);
for (let h = 0; h < 256; h++) {
  let i = 0;
  while (i < STOPS.length && h >= STOPS[i]) i++;
  SHADE[h] = PALETTE[i][0].charCodeAt(0);
}
// Base cooling per row at each level; lower cooling means taller flames.
const COOLING = [0, 19, 16, 13, 11, 9];
const STRIDE = WIDTH + 1; // frame rows end in a newline
const FRAME = STRIDE * HEIGHT - 1;
const ZERO = PALETTE[0][0].charCodeAt(0);
// A frame depends only on the last 17 source rows, because every step recomputes each visible
// row from the two rows below it. Periodic fuel therefore gives an exactly periodic fire: after
// WARMUP steps, the next `length` frames form a seamless loop that can be replayed for almost
// nothing. Computing a frame costs about 120 ms on the Bar; replaying one is nearly free.
const WARMUP = ROWS + 2;
export const LENGTH = 128;

function random(f) {
  let x = f.seed;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  f.seed = x;
  return x >>> 0;
}

// Per-column fuel over one loop: a drifting random walk whose end meets its start (a Brownian
// bridge), with occasional flare-ups.
function makeFuel(f, length) {
  const fuel = new Uint8Array(length * WIDTH),
    walk = new Int16Array(length + 1);
  for (let x = 0; x < WIDTH; x++) {
    walk[0] = 150;
    for (let t = 1; t <= length; t++) {
      const v = walk[t - 1] + (random(f) & 255) - 127 + ((150 - walk[t - 1]) >> 2);
      walk[t] = v < 20 ? 20 : v > 255 ? 255 : v;
    }
    // Pin the end to the start, and give every column the same average heat, so no part of
    // the loop burns brighter on every lap.
    const drift = walk[length] - walk[0];
    let sum = 0;
    for (let t = 0; t < length; t++) {
      walk[t] -= Math.round((drift * t) / length);
      sum += walk[t];
    }
    const shift = 150 - Math.round(sum / length);
    for (let t = 0; t < length; t++) {
      let v = walk[t] + shift;
      if (random(f) % 17 === 0) v = 255;
      fuel[t * WIDTH + x] = v < 20 ? 20 : v > 255 ? 255 : v;
    }
  }
  return fuel;
}

export function createFire(seed = 0x2545f491, level = 3, length = LENGTH) {
  const f = {
    heat: new Uint8Array(SPAN * ROWS),
    // XPM pixel rows as character codes, written as the fire steps.
    frame: new Uint8Array(FRAME).fill(ZERO),
    seed: seed | 0 || 1,
    length,
    fuel: null,
    jitter: new Uint32Array(2 * length),
    frames: new Uint8Array(length * FRAME),
    shown: null, // the frame xpm() and rows() return
    tick: 0, // loop position; negative while warming up
    ready: false, // true once every frame of the loop is recorded
    level: 0,
    cool: 0,
    top: HEIGHT, // highest row with any heat
  };
  f.fuel = makeFuel(f, length);
  for (let i = 0; i < 2 * length; i++) f.jitter[i] = random(f);
  for (let y = 1; y < HEIGHT; y++) f.frame[y * STRIDE - 1] = 10;
  f.shown = f.frame;
  setLevel(f, level);
  return f;
}

// A new level changes the fire, so the loop is recorded again from the current flames.
export function setLevel(f, level) {
  f.level = Math.max(1, Math.min(LEVELS, Math.round(level) || 1));
  f.cool = COOLING[f.level];
  f.ready = false;
  f.tick = -WARMUP;
}

export function step(f) {
  const length = f.length;
  if (f.ready) {
    f.shown = f.frames.subarray(f.tick * FRAME, (f.tick + 1) * FRAME);
    f.tick = (f.tick + 1) % length;
    return f;
  }
  spread(f, (f.tick + length) % length);
  if (f.tick >= 0) f.frames.set(f.frame, f.tick * FRAME);
  f.shown = f.frame;
  if (++f.tick === length) {
    f.ready = true;
    f.tick = 0;
  }
  return f;
}

function spread(f, t) {
  const heat = f.heat,
    fuel = f.fuel,
    cool = f.cool,
    frame = f.frame;
  const src = HEIGHT * SPAN,
    at = t * WIDTH;
  for (let x = 1; x <= WIDTH; x++) {
    const v = fuel[at + x - 1];
    heat[src + x] = v;
    heat[src + SPAN + x] = v - ((v * 37 + x * 11 + t * 7) & 31);
  }
  // Each cell becomes the average of the three below it and the one two rows down, minus
  // cooling. Rows update top to bottom, so every read sees the previous step. Flames rise at
  // most one row per step, so rows above the previous top are still cold and are skipped.
  const early = f.jitter[2 * t],
    late = f.jitter[2 * t + 1];
  let top = HEIGHT;
  for (let y = f.top > 0 ? f.top - 1 : 0; y < HEIGHT; y++) {
    const row = y * SPAN,
      below = row + SPAN,
      out = y * STRIDE - 1;
    const loss = cool + ((y < 10 ? early >>> (3 * y) : late >>> (3 * (y - 10))) & 7);
    let p = heat[below],
      c = heat[below + 1],
      any = 0;
    for (let x = 1; x <= WIDTH; x++) {
      const q = heat[below + x + 1];
      const v = ((p + c + q + heat[below + SPAN + x]) >> 2) - loss;
      if (v > 0) {
        heat[row + x] = v;
        frame[out + x] = SHADE[v];
        any = 1;
      } else {
        heat[row + x] = 0;
        frame[out + x] = ZERO;
      }
      p = c;
      c = q;
    }
    if (any && top === HEIGHT) top = y;
  }
  f.top = top;
}

// Color index for a heat value, and the heat at a display pixel; used to prerender frames.
export function shadeOf(heat) {
  return STOPS.reduce((i, stop) => (heat >= stop ? i + 1 : i), 0);
}

export function heatOf(f, x, y) {
  return f.heat[y * SPAN + x + 1];
}

export function rows(f) {
  return String.fromCharCode.apply(null, f.shown).split('\n');
}

const HEADER = ['! XPM2', WIDTH + ' ' + HEIGHT + ' ' + PALETTE.length + ' 1']
  .concat(PALETTE.map(([ch, color]) => ch + ' c ' + color))
  .join('\n');

export function xpm(f) {
  return HEADER + '\n' + String.fromCharCode.apply(null, f.shown);
}
