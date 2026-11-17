# Fireplace

![App screenshot](screenshots/flames.png)

A pixel fire for BUSY Bar: flames across the whole front display, as if something is burning just below it. It runs entirely on the Bar.

- **Wheel:** stoke or calm the fire (five levels). The level is kept between launches on firmware with `localStorage`.
- **Back:** quit.
- **Hold Back:** firmware-controlled force quit.

The back display stays blank. The fire draws at priority 50, so Busy's own status and calendar overlays take precedence.

## Install

Target: firmware **1.3.1+**, HTTP API **27.14.0+**. Connect the Bar over USB.

```sh
npm ci
npm run build
npm run app:install   # stages, installs, and launches
npm run app:run       # launches an installed copy
```

Over Wi-Fi, the Bar refuses app installs without an API token. To install that way, copy `.env.example` to `.env` and set `BUSY_BAR_URL` and `BUSY_BAR_TOKEN`. Keep `.env` private. Or open the Bar's web page, choose **Apps → Add app**, and upload `dist/me.molodtsov.fireplace.tgz`.

## Preview

```sh
npm run generate     # only after changing the flame generator
npm run preview      # level 3
npm run preview 5    # level 1–5
```

Plays the prerendered loop in a truecolor terminal. Ctrl-C stops it.

## How it works

The Bar replays a prerendered loop; it does not simulate the fire.

`shared/fire.js` simulates a 72×18 heat field: two hidden rows of drifting per-column fuel feed 16 visible rows. Each step, every cell takes the average of the three cells below it and the one two rows down, minus cooling. Every visible row is recomputed from the rows below it, so a frame depends only on the last 17 rows of fuel. With fuel that repeats every 128 steps, the fire repeats exactly. Each column's fuel is normalized to the same average, so no part of the loop burns brighter on every lap.

`scripts/frames.mjs` runs that simulation when regenerating assets from a fixed seed and writes one committed 128-frame loop to `shared/frames.js` (about 75 KB). Frames store heat in 16 classes, run-length encoded. Each level is an XPM palette over those classes: lower levels shift the color ramp down, so faint flames go dark and the fire looks lower. Changing the level only swaps the palette.

`shared/player.js` decodes each frame once and caches it. `src/main.js` sends one 72×16 `xpmbitmap` every 80 ms (12.5 fps) and leaves at least 25 ms idle after each frame for the firmware. On firmware 1.3.1 a frame takes about 31 ms, most of it waiting for the draw request. A lap lasts about 10 seconds.

Computing frames on the Bar instead costs about 140 ms each (about 7 fps), and keeping the CPU that busy made the Bar miss button presses.

## Development

```sh
npm run build
npm test
npm run check
npm run format:check
```

Tests cover frame size and palette, determinism, even spread across the width, row skipping, the seamless loop, the prerendered frames against the simulation, level brightness, the Bar's script and literal size limits, level ordering, and the packaged bundle in a constrained runtime. Build before testing.

## License

MIT for application code and original artwork. See [third-party notices](THIRD_PARTY_NOTICES.md) for bundled assets and their licenses.

Catalog builds use plain `busy-cli build`, which consumes the committed animation data without running custom scripts. Run `npm run generate` and commit its output after changing the generator.
