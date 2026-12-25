import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { findChrome, openBrowser } from '../src/browser.js';

// Chrome starts an updater and a crash handler of its own. They inherit its output and live on after it.
test('the command ends when Chrome has closed, even if something Chrome started is still running', { timeout: 60000 }, async () => {
  const wrapper = path.join(mkdtempSync(path.join(tmpdir(), 'unshade-left-')), 'chrome');
  writeFileSync(wrapper, `#!/bin/sh\nsleep 40 &\nexec "${findChrome()}" "$@"\n`, { mode: 0o755 });
  const child = spawn(process.execPath, ['--input-type=module', '-e', "const { openBrowser } = await import('./src/browser.js'); const c = await openBrowser(); await c.close(); console.log('closed');"], { env: { ...process.env, CHROME_PATH: wrapper } });
  let closed = 0;
  child.stdout.once('data', () => { closed = Date.now(); });
  const code = await new Promise((ok) => child.once('exit', ok));
  assert.equal(code, 0);
  assert.ok(closed && Date.now() - closed < 5000, `it lived on for ${Date.now() - closed} ms`);
});

const run = (code, env = {}) => {
  const child = spawn(process.execPath, ['--input-type=module', '-e', `const { openBrowser } = await import('./src/browser.js'); ${code}`], { env: { ...process.env, ...env } });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  return { child, out: () => out, end: new Promise((ok) => child.once('exit', (exit, signal) => ok(exit ?? signal))) };
};
const PROFILE = "const c = await openBrowser(); console.log(c.browser.process().spawnargs.find((a) => a.startsWith('--user-data-dir')).split('=')[1]);";

test('a Chrome that has already died can still be closed, and its profile goes', { timeout: 60000 }, async () => {
  const r = run(`${PROFILE} c.browser.process().kill('SIGKILL'); await new Promise((ok) => setTimeout(ok, 500)); await c.close(); await c.close(); console.log('closed');`);
  assert.equal(await r.end, 0);
  const [profile, last] = r.out().trim().split('\n');
  assert.equal(last, 'closed');
  assert.equal(existsSync(profile), false);
});

test('Ctrl-C leaves no profile and no Chrome behind', { timeout: 60000 }, async () => {
  const r = run(`${PROFILE} console.log(c.browser.process().pid); setInterval(() => {}, 1000);`);
  while (r.out().trim().split('\n').length < 2) await new Promise((ok) => setTimeout(ok, 50));
  r.child.kill('SIGINT');
  assert.equal(await r.end, 130);
  const [profile, pid] = r.out().trim().split('\n');
  assert.equal(existsSync(profile), false);
  const alive = () => { try { process.kill(+pid, 0); return true; } catch { return false; } };
  for (let i = 0; alive() && i < 100; i++) await new Promise((ok) => setTimeout(ok, 100));
  assert.equal(alive(), false);
});

test('Ctrl-C while Chrome is still starting leaves no profile either', { timeout: 60000 }, async () => {
  for (const wait of [0, 150, 350]) {
    const TMPDIR = mkdtempSync(path.join(tmpdir(), 'unshade-early-')), ours = () => readdirSync(TMPDIR).filter((f) => f.startsWith('unshade-browser-'));
    const r = run('await openBrowser(); setInterval(() => {}, 1000);', { TMPDIR });
    while (!ours().length) await new Promise((ok) => setTimeout(ok, 5));
    await new Promise((ok) => setTimeout(ok, wait));
    r.child.kill('SIGINT');
    assert.equal(await r.end, 130);
    await new Promise((ok) => setTimeout(ok, 300));
    assert.deepEqual(ours(), []);
  }
});

// Chrome's helpers live on for a moment after it was killed, and one that is still starting makes the folder again.
test('Ctrl-C also ends what Chrome had started, so the profile does not come back', { timeout: 60000 }, async () => {
  const TMPDIR = mkdtempSync(path.join(tmpdir(), 'unshade-back-')), wrapper = path.join(TMPDIR, 'chrome');
  writeFileSync(wrapper, `#!/bin/sh\nfor a in "$@"; do case "$a" in --user-data-dir=*) p="\${a#*=}";; esac; done\n(for i in $(seq 200); do mkdir -p "$p"; sleep 0.05; done) >/dev/null 2>&1 &\nexec "${findChrome()}" "$@"\n`, { mode: 0o755 });
  const r = run(`${PROFILE} setInterval(() => {}, 1000);`, { TMPDIR, CHROME_PATH: wrapper });
  while (!r.out()) await new Promise((ok) => setTimeout(ok, 20));
  r.child.kill('SIGINT');
  assert.equal(await r.end, 130);
  await new Promise((ok) => setTimeout(ok, 500));
  assert.deepEqual(readdirSync(TMPDIR), ['chrome']);
});

test('without Chrome no folder is made', async () => {
  const TMPDIR = mkdtempSync(path.join(tmpdir(), 'unshade-none-'));
  await run('await openBrowser();', { TMPDIR, CHROME_PATH: '/nowhere/chrome' }).end;
  assert.deepEqual(readdirSync(TMPDIR).filter((f) => f.startsWith('unshade-')), []);
});

test('a browser opened for one address reaches nothing else, not even over a socket', { timeout: 60000 }, async () => {
  const hits = [];
  const start = async (name) => { const s = createServer((q, a) => { hits.push(name); a.writeHead(200, { 'content-type': 'text/html' }).end('<p>here'); }); s.on('connection', () => hits.push(name)); await new Promise((ok) => s.listen(0, '127.0.0.1', ok)); return s; };
  const mine = await start('mine'), other = await start('other');
  const at = (s) => `127.0.0.1:${s.address().port}`;
  const chrome = await openBrowser({ only: `http://${at(mine)}` });
  try {
    const page = await chrome.browser.newPage();
    await page.goto(`http://${at(mine)}/`);
    await page.evaluate(async (there) => {
      document.head.insertAdjacentHTML('beforeend', `<link rel="preconnect" href="http://${there}">`);
      new Image().src = `http://${there}/a.png`;
      navigator.sendBeacon(`http://${there}/b`);
      new WebSocket(`ws://${there}/`);
      new EventSource(`http://${there}/c`);
      await fetch(`http://${there}/d`, { mode: 'no-cors' }).catch(() => {});
      await new Promise((ok) => setTimeout(ok, 1500));
    }, at(other));
    assert.ok(hits.includes('mine'));
    assert.ok(!hits.includes('other'));
  } finally { await chrome.close(); for (const s of [mine, other]) { s.closeAllConnections(); s.close(); } }
});

// Under heavy load Chrome has died within milliseconds of being started.
const dying = (times) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'unshade-dying-')), wrapper = path.join(dir, 'chrome');
  writeFileSync(wrapper, `#!/bin/sh\necho x >> "${dir}/tries"\n[ $(wc -l < "${dir}/tries") -le ${times} ] && kill -9 $$\nexec "${findChrome()}" "$@"\n`, { mode: 0o755 });
  return wrapper;
};
test('a Chrome that dies as it starts gets a second try, and then it is said in plain words', { timeout: 60000 }, async () => {
  const once = run("const c = await openBrowser(); await c.close(); console.log('closed');", { CHROME_PATH: dying(1) });
  assert.equal(await once.end, 0);
  assert.match(once.out(), /closed/);
  const TMPDIR = mkdtempSync(path.join(tmpdir(), 'unshade-never-'));
  const never = run("await openBrowser().catch((e) => console.log(e.kind, e.code, e.message));", { CHROME_PATH: dying(9), TMPDIR });
  assert.equal(await never.end, 0);
  assert.match(never.out(), /^no-start 10 Chrome was found, but it did not start\./);
  assert.deepEqual(readdirSync(TMPDIR).filter((f) => f.startsWith('unshade-browser-')), []);
});
