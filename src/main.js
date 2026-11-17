import { createPlayer, next, setLevel } from '../shared/player.js';
import manifest from './appmeta/manifest.json';
const APP = manifest.id,
  BASE = 'http://localhost/api',
  FRAME = 80, // ms per frame (12.5 fps)
  IDLE = 25; // ms left to the firmware after every frame, so the Bar keeps up with buttons
let fire,
  stopped = false,
  drawing = false,
  backoff = 1000,
  timer,
  unbind;

function report(where, e) {
  console.error('Fireplace ' + where + ': ' + (e && e.message ? e.message : String(e)));
}

function savedLevel() {
  try {
    if (typeof localStorage !== 'undefined') return Number(localStorage.getItem('level')) || 3;
  } catch {}
  return 3;
}

function saveLevel() {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem('level', String(fire.level));
  } catch {}
}

async function frame() {
  if (stopped || drawing) return;
  drawing = true;
  const start = Date.now();
  let wait = FRAME;
  try {
    const r = await fetch(BASE + '/display/draw', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        application_name: APP,
        priority: 50,
        elements: [
          {
            id: 'fire',
            type: 'xpmbitmap',
            display: 'front',
            x: 0,
            y: 0,
            align: 'top_left',
            data: next(fire),
          },
        ],
      }),
    });
    if (!r.ok) throw new Error('Draw failed: HTTP ' + r.status);
    backoff = 1000;
  } catch (e) {
    report('draw', e);
    wait = backoff;
    backoff = Math.min(backoff * 2, 30000);
  } finally {
    drawing = false;
  }
  if (!stopped) timer = setTimeout(tick, Math.max(IDLE, wait - (Date.now() - start)));
}

function tick() {
  void frame().catch(e => report('frame', e));
}

async function quit() {
  if (stopped) return;
  stopped = true;
  clearTimeout(timer);
  // Wait for the frame in flight so a late draw cannot reappear after the clear.
  while (drawing) await new Promise(r => setTimeout(r, 50));
  try {
    await fetch(BASE + '/display/draw?application_name=' + APP, { method: 'DELETE' });
  } catch (e) {
    report('quit', e);
  }
  setTimeout(unbind, 0);
}

function main() {
  fire = createPlayer(savedLevel());
  unbind = listen('input', event => {
    if (stopped) return;
    if (event.key === 'encoder') {
      setLevel(fire, fire.level + ((event.delta || 1) > 0 ? 1 : -1));
      saveLevel();
    } else if (event.key === 'back' && event.action === 'short') {
      void quit().catch(e => report('quit', e));
    }
  });
  tick();
}
main();
