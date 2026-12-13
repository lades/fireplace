// Synthesizes the fire's crackle for scripts/sounds.mjs, from a fixed seed: no recordings, only
// filtered noise and decaying resonances. A level is a recipe (how loud the flames breathe, how
// often wood cracks and sap pops); each clip is one draw of it. Everything happens off the Bar.
//
// What makes it warm: the breath of the flames is dark noise, mostly below 1 kHz; the loudest
// events are wood resonating between 170 Hz and 1.2 kHz; the bright clicks stay small and round.
import { RATE, CLIP, LEVELS, VARIANTS } from './sound.js';

// Per level, 1–5, as the sound is designed, before the speaker's equalizer. tone: where the
// breath of the flames rolls off (Hz); breath: its loudness (dB RMS); air: a hiss of rushing air
// in it (share of the breath); flutter: fast flicker of the breath. rates (events per second)
// and peaks (typical peak, dB) of four kinds of event: crackles (ticks), wood cracking, pops of
// sap, and a quiet sizzle. A stronger fire breathes louder and brighter, and crackles more often and
// harder: from level 1 to 5 the breath rises 8 dB, and the crackle 5 dB and comes five times as
// often. Embers (level 1) only tick and crack; pops of sap come with real flames.
// prettier-ignore
export const RECIPES = [
  { tone: 360, breath: -38, air: 0, flutter: 0.08, rates: [1.8, 0.8, 0, 3], peaks: [-14, -10, -10, -29] },
  { tone: 450, breath: -36, air: 0.08, flutter: 0.1, rates: [3, 1.2, 0.12, 6], peaks: [-13, -9, -8.5, -27] },
  { tone: 560, breath: -35, air: 0.12, flutter: 0.13, rates: [4, 1.4, 0.24, 10], peaks: [-12, -8, -6.5, -25] },
  { tone: 700, breath: -33, air: 0.16, flutter: 0.16, rates: [6.5, 2.1, 0.36, 18], peaks: [-11, -7, -5.5, -24] },
  { tone: 860, breath: -30, air: 0.2, flutter: 0.2, rates: [10, 3, 0.5, 28], peaks: [-9, -5, -4.5, -22] },
];

const ms = n => Math.round((n * RATE) / 1000);

function random(seed) {
  let x = seed | 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

const gauss = rand => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
const between = (rand, lo, hi) => lo * Math.pow(hi / lo, rand()); // log-uniform

// Second-order filters (RBJ cookbook), applied in place. The band-pass peaks at 0 dB.
function biquad(kind, f, q) {
  const w = (2 * Math.PI * f) / RATE,
    cos = Math.cos(w),
    alpha = Math.sin(w) / (2 * q),
    a0 = 1 + alpha;
  const b =
    kind === 'lowpass'
      ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2]
      : kind === 'highpass'
        ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]
        : [alpha, 0, -alpha];
  return [b[0] / a0, b[1] / a0, b[2] / a0, (-2 * cos) / a0, (1 - alpha) / a0];
}

function filter(x, kind, f, q) {
  const [b0, b1, b2, a1, a2] = biquad(kind, f, q);
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i],
      y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = v;
    y2 = y1;
    y1 = y;
    x[i] = y;
  }
  return x;
}

const noise = (n, rand) => Float64Array.from({ length: n }, () => rand() * 2 - 1);

function rms(x) {
  let sum = 0;
  for (const v of x) sum += v * v;
  return Math.sqrt(sum / x.length);
}

function peakTo(x, peak) {
  let max = 0;
  for (const v of x) max = Math.max(max, Math.abs(v));
  for (let i = 0; i < x.length; i++) x[i] *= peak / (max || 1);
  return x;
}

// A smooth random curve in [0, 1], one random value every `step` seconds.
function wander(n, step, rand) {
  const span = step * RATE,
    knots = Float64Array.from({ length: Math.ceil(n / span) + 2 }, rand),
    out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = i / span,
      j = Math.floor(p),
      s = (1 - Math.cos(Math.PI * (p - j))) / 2;
    out[i] = knots[j] * (1 - s) + knots[j + 1] * s;
  }
  return out;
}

// How lively the fire is over the clip, about 0.35–1: slow swells, quicker flickers.
function liveliness(r, rand) {
  const slow = wander(CLIP, 0.7, rand),
    quick = wander(CLIP, 0.11, rand),
    flicker = wander(CLIP, 0.045, rand),
    out = new Float64Array(CLIP);
  for (let i = 0; i < CLIP; i++)
    out[i] = (0.35 + 0.5 * slow[i] + 0.15 * quick[i]) * (1 - r.flutter * flicker[i]);
  return out;
}

// The breath of the flames: dark noise that swells with the fire, dipping at both ends of the
// clip so that joins fall in a lull.
const LULL = 0.5,
  LULL_RAMP = ms(250);
function breath(r, live, rand) {
  const roar = filter(
    filter(filter(noise(CLIP, rand), 'highpass', 110, 0.7), 'lowpass', r.tone, 0.6),
    'lowpass',
    r.tone * 1.7,
    0.5,
  );
  const air = filter(filter(noise(CLIP, rand), 'bandpass', 1500, 0.7), 'lowpass', 3500, 0.6);
  const level = Math.pow(10, r.breath / 20),
    roarGain = level / rms(roar),
    airGain = (level * r.air) / (rms(air) || 1),
    out = new Float64Array(CLIP);
  for (let i = 0; i < CLIP; i++) {
    const edge = Math.min(i, CLIP - 1 - i) / LULL_RAMP,
      lull = edge >= 1 ? 1 : LULL + ((1 - LULL) * (1 - Math.cos(Math.PI * edge))) / 2;
    out[i] = (roar[i] * roarGain + air[i] * airGain * live[i]) * live[i] * lull;
  }
  return out;
}

// Event times: a Poisson process whose rate follows the fire's liveliness (squared, so flare-ups
// bring clusters of crackle), kept clear of the clip's ends.
function times(rate, live, rand, last) {
  const out = [],
    from = ms(30),
    to = CLIP - last;
  if (!rate) return out;
  for (let t = from; ;) {
    t += Math.round((-Math.log(1 - rand()) / (rate / 0.49)) * RATE);
    if (t >= to) return out;
    if (rand() < live[t] * live[t]) out.push(t);
  }
}

// A short burst of noise that dies away in `tau` samples.
function burst(buf, at, tau, gain, rand) {
  for (let k = 0; k < 6 * tau && at + k < buf.length; k++)
    buf[at + k] += gain * (rand() * 2 - 1) * Math.exp(-k / tau);
}

// A crackle: one to four clicks a few milliseconds apart, through a band around 0.8–2 kHz.
function tick(rand) {
  const buf = new Float64Array(ms(32)),
    clicks = 1 + Math.floor(rand() * rand() * 4);
  for (let c = 0, at = 0; c < clicks && at < buf.length; c++) {
    burst(buf, at, between(rand, 6, 26), 0.4 + 0.6 * rand(), rand);
    at += ms(0.8 + rand() * 6);
  }
  return peakTo(filter(buf, 'bandpass', between(rand, 800, 2000), 1 + rand()), 1);
}

// Wood cracking: an attack of noise, then a few resonances ringing down. `low` makes the bigger,
// rounder knock of a pop.
function knock(rand, low) {
  const modes = 3,
    freqs = [],
    taus = [];
  for (let m = 0; m < modes; m++) {
    freqs.push(low ? between(rand, 170, 520) : between(rand, 300, 1200));
    taus.push(low ? between(rand, ms(18), ms(48)) : between(rand, ms(5), ms(18)));
  }
  const buf = new Float64Array(Math.ceil(5 * Math.max(...taus)) + ms(4));
  for (let m = 0; m < modes; m++) {
    const w = (2 * Math.PI * freqs[m]) / RATE,
      phase = rand() * 2 * Math.PI,
      gain = 0.4 + 0.6 * rand(),
      rise = ms(0.3);
    for (let k = 0; k < buf.length; k++)
      buf[k] += gain * Math.sin(w * k + phase) * Math.exp(-k / taus[m]) * (1 - Math.exp(-k / rise));
  }
  peakTo(buf, 1);
  const attack = new Float64Array(buf.length);
  burst(attack, 0, ms(0.5), 1, rand);
  filter(attack, 'bandpass', between(rand, 1400, 2600), 0.9);
  peakTo(attack, low ? 0.25 : 0.35);
  for (let k = 0; k < buf.length; k++) buf[k] += attack[k];
  return peakTo(buf, 1);
}

// A pop: a round knock, a puff of air, and a few bits of crackle flying off after it.
function pop(rand) {
  const body = knock(rand, true),
    buf = new Float64Array(body.length + ms(100));
  buf.set(body);
  const puff = filter(noise(ms(60), rand), 'lowpass', 420, 0.7);
  for (let k = 0; k < puff.length; k++) puff[k] *= Math.exp(-k / ms(14));
  peakTo(puff, 0.3);
  for (let k = 0; k < puff.length; k++) buf[k] += puff[k];
  const bits = 2 + Math.floor(rand() * 5);
  for (let b = 0; b < bits; b++) {
    const t = tick(rand),
      at = ms(8 + rand() * 80),
      gain = 0.2 + 0.3 * rand();
    for (let k = 0; k < t.length && at + k < buf.length; k++) buf[at + k] += gain * t[k];
  }
  return peakTo(buf, 1);
}

// Sizzle: single, tiny clicks of sap, softer and lower than they would be in a real fire.
function sizzle(rand) {
  const buf = new Float64Array(ms(4));
  burst(buf, 0, between(rand, 3, 9), 1, rand);
  return peakTo(filter(buf, 'bandpass', between(rand, 1500, 2600), 1.4), 1);
}

function add(out, at, event, gain) {
  for (let k = 0; k < event.length && at + k < out.length; k++) out[at + k] += gain * event[k];
}

// One clip at a level, before the speaker's equalizer and levelling.
export function clip(level, variant) {
  const r = RECIPES[level - 1],
    rand = random(0x5eed + level * 7919 + variant * 104729),
    live = liveliness(r, rand),
    out = breath(r, live, rand);
  // Each event's peak spreads around the recipe's: mostly within 4 dB, never 6 dB louder.
  const peak = (db, sigma) =>
    Math.pow(10, db / 20) * Math.exp(sigma * Math.max(-2, Math.min(1.5, gauss(rand))));
  const [ticks, cracks, pops, sizzles] = r.rates,
    [tickDb, crackDb, popDb, sizzleDb] = r.peaks;
  for (const t of times(sizzles, live, rand, ms(70)))
    add(out, t, sizzle(rand), peak(sizzleDb, 0.5));
  for (const t of times(ticks, live, rand, ms(90))) add(out, t, tick(rand), peak(tickDb, 0.45));
  for (const t of times(cracks, live, rand, ms(150)))
    add(out, t, knock(rand, false), peak(crackDb, 0.4));
  for (const t of times(pops, live, rand, ms(450))) add(out, t, pop(rand), peak(popDb, 0.3));
  // Nothing under 90 Hz reaches the room from the Bar's small speaker, and a roll-off above
  // 3.5 kHz keeps the clicks round: the speaker's equalizer brightens them again.
  return filter(filter(out, 'highpass', 90, 0.7), 'lowpass', 3500, 0.6);
}

// --------------------------------------------------------------------------- the Bar's speaker

// The firmware's speaker curve (scripts/audio_eq.txt in busybar-firmware: frequency in Hz, gain
// in dB), which its scripts/audio.py applies to the Bar's own sounds through ffmpeg's
// firequalizer. Reproduced here to ffmpeg's precision: linear in frequency and in dB between
// points, a 16,384-point design, and an 883-tap Hann-windowed linear-phase filter.
// prettier-ignore
export const SPEAKER_EQ = [
  [1414.3246, 0.14151001], [1521.8771, 6.1556606], [1569.5744, 12.028301], [1606.3258, 12.240566],
  [1612.5341, 21.155661], [1663.0727, 12.240566], [1708.5915, 11.816038], [1768.9512, 6.1556606],
  [2001.3595, 2.9716988], [2503.1788, 4.5990562], [2865.0156, 2.9716988], [3191.7956, 15.14151],
  [3317.3246, 20.731133], [3528.5201, 12.240566], [3738.7113, 8.9858494], [4038.5709, -0.14151001],
  [4534.0508, 0], [4748.8653, 6.0849056], [4973.8572, 0.070755005], [5372.7805, 3.2547169],
  [5803.699, -3.1132088], [6269.1788, -2.9009438], [6490.651, 3.60849], [6719.9472, 14.85849],
  [7203.1268, 6.0141506], [7993.8108, 6.0141506],
];
const HALF = 441; // ffmpeg's default 10 ms delay: the filter reaches 441 samples each way
const DESIGN = 16384;

function speakerGain(f) {
  const eq = SPEAKER_EQ;
  if (f <= eq[0][0]) return eq[0][1];
  for (let i = 1; i < eq.length; i++)
    if (f <= eq[i][0])
      return (
        eq[i - 1][1] + ((eq[i][1] - eq[i - 1][1]) * (f - eq[i - 1][0])) / (eq[i][0] - eq[i - 1][0])
      );
  return eq[eq.length - 1][1];
}

let kernel;
function speakerKernel() {
  if (kernel) return kernel;
  const amp = Float64Array.from({ length: DESIGN / 2 + 1 }, (_, k) =>
    Math.pow(10, speakerGain((k * RATE) / DESIGN) / 20),
  );
  kernel = new Float64Array(2 * HALF + 1);
  for (let m = -HALF; m <= HALF; m++) {
    let sum = amp[0] + amp[DESIGN / 2] * Math.cos(Math.PI * m);
    for (let k = 1; k < DESIGN / 2; k++)
      sum += 2 * amp[k] * Math.cos((2 * Math.PI * k * m) / DESIGN);
    const window = 0.5 - 0.5 * Math.cos((2 * Math.PI * (m + HALF)) / (2 * HALF));
    kernel[m + HALF] = (sum / DESIGN) * window;
  }
  return kernel;
}

// In-place radix-2 FFT of a complex signal held as two arrays; the length is a power of two.
export function fft(re, im, inverse) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = ((inverse ? 2 : -2) * Math.PI) / len,
      wr = Math.cos(angle),
      wi = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let cr = 1,
        ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k,
          b = a + len / 2,
          tr = re[b] * cr - im[b] * ci,
          ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const next = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = next;
      }
    }
  }
}

// The clip as the firmware's own sound pipeline would equalize it (silence before and after).
export function speakerEq(x) {
  const h = speakerKernel();
  let n = 1;
  while (n < x.length + h.length) n <<= 1;
  const re = new Float64Array(n),
    im = new Float64Array(n),
    hr = new Float64Array(n),
    hi = new Float64Array(n);
  re.set(x);
  for (let m = -HALF; m <= HALF; m++) hr[(m + n) % n] = h[m + HALF];
  fft(re, im, false);
  fft(hr, hi, false);
  for (let k = 0; k < n; k++) {
    const r = re[k] * hr[k] - im[k] * hi[k];
    im[k] = re[k] * hi[k] + im[k] * hr[k];
    re[k] = r;
  }
  fft(re, im, true);
  return Float64Array.from({ length: x.length }, (_, i) => re[i] / n);
}

// ------------------------------------------------------------------------------------ finishing

// Peaks above 70% of the ceiling are rounded off rather than clipped.
function soften(x, ceiling = 0.94) {
  const knee = 0.7 * ceiling;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    if (a > knee)
      x[i] = Math.sign(x[i]) * (knee + (ceiling - knee) * Math.tanh((a - knee) / (ceiling - knee)));
  }
  return x;
}

// Short fades in and out, so a clip starts and stops on silence whatever the firmware does. The
// fade-out is longer: the next clip usually cuts its last LEAD ms (see shared/sound.js).
const FADE_IN = ms(8),
  FADE_OUT = ms(60);
function fade(x) {
  for (let i = 0; i < FADE_IN; i++) x[i] *= (1 - Math.cos((Math.PI * i) / FADE_IN)) / 2;
  for (let i = 0; i < FADE_OUT; i++)
    x[x.length - 1 - i] *= (1 - Math.cos((Math.PI * i) / FADE_OUT)) / 2;
  return x;
}

export function toPcm(x) {
  return Int16Array.from(x, v => Math.round(Math.max(-1, Math.min(1, v)) * 32767));
}

// Loudness of each finished level (dB RMS): an even 3 dB ladder. The recipes land close to it;
// a small correction, at most 4 dB, keeps a few random pops from making one level louder than
// the next.
export const LADDER = [-35, -32, -29, -26, -23];

// Every clip of a level, through the speaker's equalizer, set on the ladder together so that the
// variants keep their natural differences, then peaks rounded off and ends faded.
export function renderLevel(level) {
  const clips = [];
  for (let v = 0; v < VARIANTS; v++) clips.push(speakerEq(clip(level, v)));
  let sum = 0;
  for (const c of clips) for (const v of c) sum += v * v;
  const now = 10 * Math.log10(sum / (VARIANTS * CLIP)),
    shift = Math.max(-4, Math.min(4, LADDER[level - 1] - now)),
    gain = Math.pow(10, shift / 20);
  return clips.map(c => toPcm(fade(soften(c.map(v => v * gain)))));
}

export function renderAll() {
  const out = [];
  for (let level = 1; level <= LEVELS; level++) out.push(renderLevel(level));
  return out;
}
