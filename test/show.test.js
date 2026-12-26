import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { cpSync, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openBrowser } from '../src/browser.js';
import { show, writeFailure, writePage } from '../src/show/show.js';
import { recording } from './fixtures/recording.js';
import { temp } from './helpers/temp.js';

let chrome, picture, outside;
const visitors = [];
before(async () => {
  outside = createServer((q, a) => { visitors.push(q.url); a.writeHead(200, { 'access-control-allow-origin': '*' }).end('hello'); });
  await new Promise((ok) => outside.listen(0, '127.0.0.1', ok));
  chrome = await openBrowser();
  const page = await chrome.browser.newPage();
  picture = await page.screenshot({ type: 'jpeg', clip: { x: 0, y: 0, width: 640, height: 320 } });
  await page.close();
});
after(async () => { await chrome.close(); outside.closeAllConnections(); outside.close(); });

const result = (more = {}) => ({
  finished: true, used: 2, rounds: [], tokens: 1, cost: 0,
  checks: { opens: true, moves: true, asked: [], copies: [], sharedNumbers: ['1.4375'], compared: { files: 3, shaders: 2, recordedFiles: 3 } },
  notes: { originalSubject: 'Kites <b>in</b> wind', yourSubject: 'Paper boats', effect: [{ says: 'A clock moves every boat.', facts: ['f1', 'f3'] }], done: true }, ...more,
});

function folder(rebuilt) {
  const run = temp('show'), r = recording();
  mkdirSync(path.join(run, 'recording/film'), { recursive: true });
  mkdirSync(path.join(run, 'recording/shaders'));
  for (const n of [1, 2]) for (const k of ['vert', 'frag']) writeFileSync(path.join(run, `recording/shaders/${n}.${k}`), '// </script><script>alert(3)</script>\nvoid main() {}');
  for (const [reel, count] of [['rest', 6], ['mouse', 6], ['quick', 8], ['scroll', 6]]) r.film[reel] = Array.from({ length: count }, (_, i) => { const f = `film/${reel}-0${i + 1}.jpg`; writeFileSync(path.join(run, 'recording', f), picture); return f; });
  writeFileSync(path.join(run, 'recording/recording.json'), JSON.stringify(r));
  if (rebuilt) {
    writeFileSync(path.join(run, 'rebuild.json'), JSON.stringify(rebuilt));
    mkdirSync(path.join(run, 'rebuild/vendor'), { recursive: true });
    cpSync('node_modules/three/build/three.core.js', path.join(run, 'rebuild/vendor/three.core.js'));
    writeFileSync(path.join(run, 'rebuild/index.html'), '<!doctype html><body style="margin:0"><p id="said">waiting</p><script type="importmap">{"imports":{"three":"./vendor/three.core.js"}}</script><script type="module" src="./main.js"></script>');
    mkdirSync(path.join(run, 'rebuild/sub'));
    writeFileSync(path.join(run, 'rebuild/sub/index.html'), '<p>below');
    writeFileSync(path.join(run, 'rebuild/x.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    writeFileSync(path.join(run, 'rebuild/main.js'), `import { REVISION } from 'three';
const said = document.querySelector('#said');
const away = 'http://127.0.0.1:${outside.address().port}/';
const load = (el, k) => new Promise((ok, no) => { el.onload = ok; el.onerror = no; el[k] = away + el.tagName; document.body.append(el); setTimeout(no, 1500); });
const tries = { fetch: () => fetch(away + 'fetch', { mode: 'no-cors' }), picture: () => load(new Image(), 'src'), script: () => load(document.createElement('script'), 'src'), frame: () => new Promise((ok, no) => { const f = document.createElement('iframe'); f.src = away + 'frame'; document.body.append(f); setTimeout(no, 400); }), beacon: async () => { navigator.sendBeacon(away + 'beacon'); throw 0; }, window: async () => { if (!open(away + 'window')) throw 0; }, neighbour: () => fetch('../recording/recording.json').then((r) => { if (!r.ok) throw 0; }), parent: async () => parent.document.title, storage: async () => localStorage.length };
const got = [];
for (const [name, go] of Object.entries(tries)) await go().then(() => got.push(name + ' WORKED'), () => got.push(name + ' refused'));
said.textContent = 'three ' + REVISION + '; ' + got.join('; ');`);
  }
  writePage(run);
  return run;
}

async function open(t, run, { width = 1280, height = 900, still = false } = {}) {
  const server = await show(run);
  t.after(() => server.close());
  const context = await chrome.browser.createBrowserContext();
  t.after(() => context.close());
  const page = await context.newPage();
  const trouble = [];
  page.on('dialog', (d) => { trouble.push(`dialog ${d.message()}`); d.dismiss(); });
  page.on('pageerror', (e) => trouble.push(e.message));
  await page.setViewport({ width, height });
  if (still) await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.goto(server.url, { waitUntil: 'load' });
  return { page, trouble, url: server.url };
}
const text = (page, s) => page.$eval(s, (e) => e.innerText);

test('a report without a rebuild: facts, evidence by keyboard, and what was not seen', async (t) => {
  const p = await open(t, folder());
  const body = await text(p.page, 'body');
  assert.match(body, /It is made with three\.js, release 170\./);
  assert.match(body, /The recorder sits inside the page/);
  assert.match(body, /Nothing was rebuilt/);
  assert.equal(await p.page.$('iframe'), null);
  const first = await p.page.$('#f2 summary');
  await first.focus();
  await p.page.keyboard.press('Enter');
  assert.match(await text(p.page, '#f2 details'), /"version": "170"/);
  assert.deepEqual(p.trouble, []);
});

test('nothing the recorded page named becomes markup', async (t) => {
  const p = await open(t, folder(result()));
  assert.equal(await p.page.$$eval('script', (s) => s.filter((x) => !x.src).length), 0);
  assert.equal(await p.page.$$eval('main img[src="x"], main b', (s) => s.length), 0);
  assert.match(await text(p.page, 'body'), /Kites <b>in<\/b> wind/);
  assert.deepEqual(p.trouble, []);
});

test('the rebuild runs beside the film and can reach nothing but its own files', { timeout: 30000 }, async (t) => {
  const p = await open(t, folder(result()));
  const frame = await (await p.page.$('iframe')).contentFrame();
  await frame.waitForFunction(() => document.querySelector('#said').textContent !== 'waiting', { timeout: 15000 });
  assert.match(await frame.$eval('#said', (e) => e.textContent), /^three 188; fetch refused; picture refused; script refused; frame refused; beacon refused; window refused; neighbour refused; parent refused; storage refused$/);
  const closed = await frame.evaluate(() => [typeof RTCPeerConnection, typeof WebTransport, document.compatMode]);
  // A frame inside the frame has a window of its own.
  const inner = await frame.evaluate(() => { const f = document.createElement('iframe'); document.body.append(f); try { return typeof f.contentWindow.RTCPeerConnection; } catch { return 'undefined'; } });
  assert.equal(inner, 'undefined');
  for (const [name, type] of [['sub/', 'html'], ['x.svg', 'svg']]) {
    const answer = await fetch(`${p.url.replace('/index.html', '')}/rebuild/${name}`), body = await answer.text();
    if (type === 'html') assert.match(body, /delete window/);
    else assert.match(answer.headers.get('content-security-policy'), /default-src 'none'/);
  }
  // Not waited for: the answer never comes once the frame has been sent away.
  frame.evaluate((away) => { setTimeout(() => { location.href = away; }); }, `http://127.0.0.1:${outside.address().port}/leave`).catch(() => {});
  await new Promise((ok) => setTimeout(ok, 500));
  assert.deepEqual(visitors, []);
  assert.deepEqual(closed, ['undefined', 'undefined', 'CSS1Compat']);
  assert.match(await text(p.page, 'body'), /A clock moves every boat\./);
  assert.match(await text(p.page, 'body'), /No copied code or files found/);
  await p.page.click('a[href="#f3"]');
  await p.page.waitForFunction(() => document.querySelector('#f3 details').open, { timeout: 5000 });
});

test('a rebuild that failed says so above itself and is never called finished', async (t) => {
  const p = await open(t, folder(result({ finished: false, checks: { ...result().checks, copies: [{ what: "This code also stands in the original's shaders.", file: 'main.js', line: 12, tokens: 40 }] } })));
  const verdict = await text(p.page, '#verdict');
  assert.match(verdict, /did not pass/);
  assert.match(verdict, /main\.js, line 12/);
  assert.ok(await p.page.evaluate(() => document.querySelector('#verdict').compareDocumentPosition(document.querySelector('iframe')) & Node.DOCUMENT_POSITION_FOLLOWING));
  assert.doesNotMatch(await text(p.page, 'body'), /No copied code or files found/);
});

test('the film plays, pauses, steps and changes reel; it waits when motion is reduced', async (t) => {
  const p = await open(t, folder(result()), { still: true });
  const at = () => p.page.$eval('#film img', (i) => i.getAttribute('src'));
  assert.equal(await text(p.page, '#play'), 'Play');
  assert.match(await at(), /rest-01/);
  await p.page.click('#next');
  assert.match(await at(), /rest-02/);
  await p.page.focus('#back');
  await p.page.keyboard.press('Enter');
  assert.match(await at(), /rest-01/);
  await p.page.click('input[value="mouse"]');
  assert.match(await at(), /mouse-01/);
  await p.page.click('#play');
  await p.page.waitForFunction(() => /mouse-03/.test(document.querySelector('#film img').getAttribute('src')), { timeout: 10000 });
  assert.equal(await text(p.page, '#play'), 'Pause');
});

test('on a phone nothing sticks out sideways and controls are big enough to touch', async (t) => {
  const p = await open(t, folder(result()), { width: 360, height: 740 });
  await p.page.$$eval('details', (d) => d.forEach((x) => { x.open = true; }));
  assert.ok(await p.page.evaluate(() => document.documentElement.scrollWidth) <= 360);
  const small = await p.page.$$eval('button, summary, .reels label', (b) => b.map((x) => [x.innerText, x.getBoundingClientRect().height]).filter(([, h]) => h < 40));
  assert.deepEqual(small, []);
});

test('an effect that only shows under the mouse opens on the mouse film and says what to do', async (t) => {
  const quiet = await open(t, folder(result()));
  assert.equal(await quiet.page.$eval('input[name=reel]:checked', (i) => i.value), 'rest');
  assert.doesNotMatch(await text(quiet.page, '#rebuild'), /Hold the mouse/);
  const run = folder(result());
  for (let i = 1; i <= 6; i++) writeFileSync(path.join(run, `recording/film/mouse-0${i}.jpg`), Buffer.concat([picture, Buffer.alloc(picture.length)]));
  writePage(run);
  const p = await open(t, run, { still: true });
  assert.equal(await p.page.$eval('input[name=reel]:checked', (i) => i.value), 'mouse');
  assert.match(await p.page.$eval('#film img', (i) => i.src), /mouse-01\.jpg$/);
  assert.match(await text(p.page, '#rebuild'), /Paper boats\. Hold the mouse button and drag across it\./);
});

test('opened by a double click, the page has its looks and its film, and says how to see the rebuild run', async (t) => {
  const place = temp('show'), run = path.join(place, "it's $(touch PWNED) `touch PWNED`"), page = await chrome.browser.newPage();
  renameSync(folder(result()), run);
  writePage(run, 'unshade');
  t.after(() => page.close());
  const asked = [];
  page.on('request', (r) => asked.push(r.url()));
  const looks = () => page.evaluate(() => [getComputedStyle(document.documentElement).backgroundColor, document.fonts.check('16px B612')]);
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await page.goto(pathToFileURL(path.join(run, 'index.html')).href, { waitUntil: 'load' });
  assert.deepEqual(await looks(), ['rgb(230, 239, 227)', true]);
  await page.click('#next');
  assert.match(await page.$eval('#film img', (i) => i.getAttribute('src')), /rest-02/);
  const said = await text(page, '#rebuild');
  assert.match(said, /You opened this file by itself, and the rebuild cannot run that way\./);
  const command = await text(page, '#alone code');
  assert.match(command, /^unshade open /);
  writeFileSync(path.join(place, 'unshade'), '#!/bin/sh\nfor a in "$@"; do echo "$a"; done\n', { mode: 0o755 });
  assert.equal(spawnSync('/bin/sh', ['-c', command], { cwd: place, encoding: 'utf8', env: { PATH: `${place}:${process.env.PATH}` } }).stdout, `open\n${run}\n`);
  assert.equal(existsSync(path.join(place, 'PWNED')), false);
  assert.deepEqual(asked.filter((u) => u.includes('/rebuild/')), [], 'nothing holds the rebuild back here, so nothing of it is loaded');
  assert.equal(await page.$eval('#rebuild iframe', (f) => f.checkVisibility()), false);
  const served = await open(t, run);
  assert.doesNotMatch(await text(served.page, '#rebuild'), /You opened this file by itself/);
  assert.ok(await served.page.$eval('#rebuild iframe', (f) => f.checkVisibility()));
  writeFailure(run, { address: 'https://x.example/', message: 'It did not load.', next: 'Try again.' });
  await page.goto(pathToFileURL(path.join(run, 'index.html')).href, { waitUntil: 'load' });
  assert.equal((await looks())[0], 'rgb(230, 239, 227)');
});
