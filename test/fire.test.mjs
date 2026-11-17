import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createFire,
  step,
  rows,
  xpm,
  setLevel,
  PALETTE,
  WIDTH,
  HEIGHT,
  LEVELS,
} from '../shared/fire.js';

const run = (f, n) => {
  for (let i = 0; i < n; i++) step(f);
  return f;
};
const keys = new Set(PALETTE.map(([ch]) => ch));

test('frames are 48×16 and use only palette colors', () => {
  const f = run(createFire(7), 30);
  const lines = rows(f);
  assert.equal(lines.length, HEIGHT);
  for (const line of lines) {
    assert.equal(line.length, WIDTH);
    for (const ch of line) assert.ok(keys.has(ch), `unexpected ${ch}`);
  }
});

test('xpm header matches the frame', () => {
  const lines = xpm(run(createFire(7), 5)).split('\n');
  assert.equal(lines[0], '! XPM2');
  assert.equal(lines[1], `${WIDTH} ${HEIGHT} ${PALETTE.length} 1`);
  assert.equal(lines.length, 2 + PALETTE.length + HEIGHT);
});

test('the same seed gives the same fire', () => {
  assert.equal(xpm(run(createFire(42), 20)), xpm(run(createFire(42), 20)));
  assert.notEqual(xpm(run(createFire(42), 20)), xpm(run(createFire(43), 20)));
});

test('flames span the full width', () => {
  // Average brightness of the left, middle, and right thirds should be similar.
  const f = run(createFire(3), 30);
  const thirds = [0, 0, 0];
  for (let i = 0; i < 300; i++)
    for (const line of rows(step(f)))
      for (let x = 0; x < WIDTH; x++) thirds[Math.floor((x * 3) / WIDTH)] += Number(line[x]);
  const max = Math.max(...thirds),
    min = Math.min(...thirds);
  assert.ok(min > max * 0.85, thirds.join(' '));
  const edges = rows(f).at(-1);
  assert.notEqual(edges[0], '0');
  assert.notEqual(edges[WIDTH - 1], '0');
});

test('skipping cold rows matches a full update', () => {
  const f = run(createFire(11, 1), 40);
  const g = run(createFire(11, 1), 40);
  g.top = 0; // force every row to update
  step(f);
  step(g);
  assert.deepEqual(f.heat, g.heat);
});

test('higher levels burn taller', () => {
  // Visible flame pixels above the logs, averaged over many frames.
  const area = level => {
    const f = run(createFire(5, level), 30);
    let sum = 0;
    for (let i = 0; i < 200; i++) sum += step(f) && rows(f).join('').replace(/0/g, '').length;
    return sum / 200;
  };
  const areas = [1, 2, 3, 4, 5].map(area);
  for (let i = 1; i < areas.length; i++) assert.ok(areas[i] > areas[i - 1] * 1.1, areas.join(' '));
  assert.ok(areas[0] > 60, 'level 1 still shows flames');
});

test('levels clamp to 1–5', () => {
  const f = createFire();
  setLevel(f, 0);
  assert.equal(f.level, 1);
  setLevel(f, 9);
  assert.equal(f.level, LEVELS);
  setLevel(f, NaN);
  assert.equal(f.level, 1);
});

test('the recorded loop is seamless', () => {
  // Simulating past the end of the loop reproduces its first frames exactly.
  const length = 40;
  const f = run(createFire(21, 3, length), 20 + length);
  const g = run(createFire(21, 3, length), 20 + length);
  assert.equal(f.ready, true);
  const replayed = [xpm(step(f)), xpm(step(f)), xpm(step(f))];
  g.ready = false; // resume live simulation at the start of the loop
  g.tick = 0;
  const simulated = [xpm(step(g)), xpm(step(g)), xpm(step(g))];
  assert.deepEqual(simulated, replayed);
});

test('replayed frames repeat with the loop length', () => {
  const f = createFire(8, 2, 30);
  run(f, 20 + 30);
  const lap = Array.from({ length: 30 }, () => xpm(step(f)));
  const again = Array.from({ length: 30 }, () => xpm(step(f)));
  assert.deepEqual(again, lap);
  assert.ok(new Set(lap).size > 25, 'frames differ within a lap');
});

test('changing the level records a new loop', () => {
  const f = run(createFire(8, 2, 30), 50);
  assert.equal(f.ready, true);
  setLevel(f, 4);
  assert.equal(f.ready, false);
  run(f, 50);
  assert.equal(f.ready, true);
});
