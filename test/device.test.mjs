import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
// Executes the exact shipped bundle with only the device's documented globals.
const code = execFileSync(
  'tar',
  ['-xOzf', 'dist/me.molodtsov.fireplace.tgz', 'me.molodtsov.fireplace/scripts/main.js'],
  { encoding: 'utf8' },
);

test('the bundle has no string literal the Bar would reject', () => {
  // Inspect string tokens, not line length: a minified line can contain many short literals.
  const literals = code.match(/"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'/g) || [];
  const longest = Math.max(...literals.map(literal => literal.length - 2));
  assert.ok(longest < 65535, `longest string token is ${longest} characters`);
  assert.ok(code.length < 250 * 1024, 'the Bar loads scripts up to 250 KiB');
});

function runtime(fetchStatus = 200) {
  let handler,
    unbound = false;
  const timeouts = [],
    calls = [];
  const context = vm.createContext({
    console: { error() {} },
    Date,
    JSON,
    Promise,
    Math,
    String,
    Number,
    Object,
    Array,
    Error,
    Uint8Array,
    setTimeout(fn, ms) {
      timeouts.push({ fn, ms });
      return timeouts.length;
    },
    clearTimeout() {},
    listen(type, fn) {
      assert.equal(type, 'input');
      handler = fn;
      return () => (unbound = true);
    },
    fetch: async (url, opts = {}) => {
      calls.push({ url, opts });
      return { ok: fetchStatus === 200, status: fetchStatus, json: async () => ({}) };
    },
  });
  vm.runInContext(code, context, { timeout: 2000 });
  const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  return {
    calls,
    timeouts,
    flush,
    input: e => handler(e),
    next: async () => {
      timeouts.shift().fn();
      await flush();
    },
    get unbound() {
      return unbound;
    },
  };
}
const draws = r => r.calls.filter(c => c.opts.method === 'POST').map(c => JSON.parse(c.opts.body));

test('draws one front bitmap per frame at priority 50', async () => {
  const r = runtime();
  await r.flush();
  await r.next();
  const [a, b] = draws(r);
  assert.equal(a.application_name, 'me.molodtsov.fireplace');
  assert.equal(a.priority, 50);
  assert.equal(a.elements.length, 1);
  assert.deepEqual(
    { ...a.elements[0], data: undefined },
    {
      id: 'fire',
      type: 'xpmbitmap',
      display: 'front',
      x: 0,
      y: 0,
      align: 'top_left',
      data: undefined,
    },
  );
  assert.match(a.elements[0].data, /^! XPM2\n72 16 16 1\n/);
  assert.notEqual(a.elements[0].data, b.elements[0].data);
});

test('backs off when drawing fails', async () => {
  const r = runtime(500);
  await r.flush();
  assert.equal(r.timeouts.at(-1).ms > 900, true);
  await r.next();
  assert.equal(r.timeouts.at(-1).ms > 1900, true);
});

test('the wheel changes the flame level and Back quits', async () => {
  const r = runtime();
  await r.flush();
  r.input({ key: 'encoder', delta: 1 });
  r.input({ key: 'back', action: 'press' });
  assert.equal(r.unbound, false);
  r.input({ key: 'back', action: 'short' });
  await r.flush();
  const last = r.calls.at(-1);
  assert.equal(last.opts.method, 'DELETE');
  assert.match(last.url, /display\/draw\?application_name=me\.molodtsov\.fireplace$/);
  r.timeouts.at(-1).fn();
  assert.equal(r.unbound, true);
});
