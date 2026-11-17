// Plays the prerendered fire in a truecolor terminal at the given level (1–5), at the Bar's
// 12.5 frames per second. Run `npm run frames` first. Ctrl-C stops it.
import { createPlayer, next } from '../shared/player.js';

const fire = createPlayer(Number(process.argv[2]) || 3);
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(';');

function paint(xpm) {
  const lines = xpm.split('\n');
  const [, , count] = lines[1].split(' ').map(Number);
  const colors = Object.fromEntries(
    lines.slice(2, 2 + count).map(line => [line[0], rgb(line.slice(-7))]),
  );
  return lines
    .slice(2 + count)
    .map(row => [...row].map(ch => `\x1b[48;2;${colors[ch]}m  `).join('') + '\x1b[0m')
    .join('\n');
}

process.stdout.write('\x1b[?25l');
process.on('SIGINT', () => {
  process.stdout.write('\x1b[0m\x1b[?25h\n');
  process.exit(0);
});
setInterval(() => process.stdout.write(paint(next(fire)) + '\x1b[15A\r'), 80);
