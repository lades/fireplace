# Fireplace

BUSY Bar JavaScript app: an animated pixel fire across the full width of the front display, burning up from below. No logs or hearth. `CLAUDE.md` is a symlink to this file. Sister project: `/Users/Yury/dev/superbar`; its `AGENTS.md` holds the shared device notes (JerryScript limits, display API, debugging endpoints).

## Scope

- Keep it simple: one view, the wheel sets the flame level, Back quits. No settings page, network data, or back-display content without a new request.
- Firmware is an external dependency. Never modify it or invent undocumented endpoints. The `animation` element needs packaged `.anim` files with no public format; stream `xpmbitmap` frames instead.

## Device runtime

- JerryScript without Annex B: `substr`, `escape` and similar throw. `npm run check` rejects them. Typed arrays, `String.fromCharCode.apply` on a `Uint8Array`, and ES2020 syntax work.
- The Bar replays a prerendered loop (`scripts/frames.mjs` → `shared/frames.js`, generated and committed). Do not move simulation back onto the device: computing a frame costs about 140 ms there, and a CPU-bound loop made the Bar miss button presses. Keep at least `IDLE` ms free after every frame.
- Measured on firmware 1.3.1: about 31 ms per replayed frame (mostly the draw request), 12.5 fps at 80 ms pacing. Local `jerry` (Homebrew `jerryscript`) runs about 300× faster than the Bar.
- Script limits on 1.3.1: at most 250 KiB (`JS_RUNNER_MAX_SCRIPT_SIZE`), and no string literal over 65,535 characters ("String is too long"). The minifier merges arrays of strings into one `"…".split(" ")` literal. `frames.js` uses numeric object keys to retain one short literal per frame under plain `busy-cli build`; a device test checks both size limits.
- The loop depends on each frame being a function of only the last 17 fuel rows: every visible row is fully recomputed from the two below it. Do not add state that persists across steps (for example sparks with lifetimes) without making it periodic too; the "seamless loop" test catches breaks.
- Decoded frames are cached (about 150 KB), so the manifest sets `heap_size_kib` to 384 (the firmware allows 1–512).
- Screen captures load the Bar's HTTP server and slow the app. Sample `/api/screen` sparingly; use timing logs to measure the frame rate.
- One draw request in flight; the next frame waits for the previous draw. Priority 50; never displace native BUSY (90) or calendar overlays.
- The firmware clears an app's canvas on Back, BUSY, Apps and similar keys without telling the app. The fire redraws every frame, so it recovers on its own.

## Verification

- Run `npm run format`, `npm run build`, `npm test`, and `npm run check` before delivery. Device tests execute the packaged bundle.
- Look at frames, not only tests: `npm run preview`, or render contact sheets.
- `npm run generate` regenerates the committed `shared/frames.js`. Plain `busy-cli build` must work from a fresh checkout with no custom hooks. Tests execute the package, so build before testing.
- Verify on the Bar before claiming hardware behavior. USB address `http://10.0.4.20`; install with `npm run app:install`. Over Wi-Fi (`http://busybar.local`), staging returns 403 without an API token. Use `scripts/bar.mjs` for Node requests to the Bar.
- Device logs: `POST /api/log_dump`, then `GET /api/storage/read?path=/ext/log.txt`; errors appear as `Fireplace <stage>: <message>`. `/api/screen?display=0` returns the front display as base64 BGR, 72×16×3.
