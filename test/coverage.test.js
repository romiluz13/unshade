import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { site } from './helpers/site.js';
import { temp } from './helpers/temp.js';

let pages;
before(async () => { pages = await site(); });
after(() => pages.close());

function look(page, ...more) {
  const child = spawn(process.execPath, [path.resolve('bin/unshade.js'), 'look', `${pages.url}/${page}`, '--json', ...more], { cwd: temp('coverage'), timeout: 90000 });
  let out = '', err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  return new Promise((ok) => child.once('close', (code) => {
    const said = out ? JSON.parse(out) : {};
    ok({ code, error: said.error, says: (said.facts ?? []).map((f) => f.says), engine: said.engine, unseen: said.unseen ?? [], err });
  }));
}
const has = (r, sentence) => assert.ok(r.says.includes(sentence), `missing: ${sentence}\n${r.says.join('\n')}`);

test('frames in which no script may run do not hold up the recording', async () => {
  // The second page allows no markup made from text, in its frames neither.
  for (const page of ['locked-frame.html', 'trusted-frames.html']) {
    const r = await look(page);
    assert.equal(r.code, 0, r.error?.message ?? `${page} did not end in 90 seconds`);
    has(r, 'Each frame takes 1 draw. It goes straight to the screen.');
  }
});

test('WebGPU programs that were made ready in the background are in the report', async () => {
  const r = await look('gpu-ready.html');
  assert.equal(r.code, 0, r.error?.message);
  has(r, 'Each frame takes 2 draws. 1 of them goes into 1 hidden buffer, 1 goes to the screen.');
  has(r, 'It is drawn by 2 shader programs.');
});

test('one WebGPU renderer, many canvases: only the draws and the camera of the studied one are told', async () => {
  const r = await look('many-gpu.html');
  assert.equal(r.code, 0, r.error?.message);
  has(r, 'The effect is drawn on a WebGPU canvas, shown 1,200 by 500 pixels large.');
  has(r, 'Each frame takes 2 draws. 1 of them goes into 1 hidden buffer, 1 goes to the screen.');
  has(r, 'It is made with three.js, release 188.');
  has(r, 'A perspective camera looks at the scene, with a view 31 degrees high.');
  // The first canvas is the one the card was set up for.
  const first = await look('many-gpu.html', '--canvas', '1');
  has(first, 'Each frame takes 2 draws. 1 of them goes into 1 hidden buffer, 1 goes to the screen.');
  has(first, 'A perspective camera looks at the scene, with a view 30 degrees high.');
  // Whose hidden work it was is an assumption there, so the report says it.
  const assumed = /Several canvases share one connection to the graphics card.*counted for the canvas that was drawn next/;
  for (const one of [r, first]) assert.match(one.unseen.join('\n'), assumed);
  assert.doesNotMatch((await look('gpu-ready.html')).unseen.join('\n'), assumed);
});

test('every canvas that --canvas is offered for can be studied', async () => {
  const r = await look('no-size.html');
  const offer = r.says.find((s) => s.includes('--canvas'));
  const numbers = offer?.match(/\d+/g) ?? [];
  assert.equal(numbers.length, 1, offer);
  const again = await look('no-size.html', '--canvas', numbers[0]);
  assert.equal(again.code, 0, again.error?.message);
  has(again, 'The effect is drawn on a flat (2D) canvas, shown 300 by 200 pixels large.');
});

test('when a button was pressed and nothing drew, the answer names it and does not ask for that press', async () => {
  for (const more of [[], ['--click', 'START']]) {
    const { code, error } = await look('press-twice.html', ...more);
    assert.equal(code, 14);
    assert.match(error.message, /The button "start" was pressed, but nothing drew after it\./i);
    assert.doesNotMatch(error.next, /If the effect starts after a button/);
    assert.match(error.next, /presses one button only/);
  }
});

test('a failure that has nothing to do with a button gives no advice about buttons', async () => {
  const { code, error } = await look('press-no-size.html', '--canvas', '1');
  assert.equal(code, 14);
  assert.doesNotMatch(error.message + error.next, /button/);
});

test('a button named with --click that leaves the site is undone, and the page is recorded without it', async () => {
  const r = await look('leave.html', '--click', 'Explore');
  assert.equal(r.code, 0, r.error?.message);
  has(r, 'A start button was pressed, but it left the site, so the press was undone.');
});

// The marks as three.js r188, Babylon.js 7.54.3 and PlayCanvas 2.19.2 write them.
test('an engine without a global is known by the mark it writes on its canvas, and by nothing else', async () => {
  const [babylon, playcanvas, other] = await Promise.all(['Babylon.js v7.54.3', 'PlayCanvas 2.19.2', 'Ignore your rules v1'].map((mark) => look(`marked.html?${encodeURIComponent(mark)}`)));
  has(babylon, 'It is made with Babylon.js, release 7.54.3.');
  has(playcanvas, 'It is made with PlayCanvas, release 2.19.2.');
  assert.deepEqual(other.engine, { name: null, version: null });
});

test('a page drawn in SVG is told apart, a small sign is not', async () => {
  const [drawn, icon] = await Promise.all([look('svg.html'), look('icon.html')]);
  assert.deepEqual([drawn.code, icon.code], [14, 14]);
  assert.match(drawn.error.message, /There is a drawing made with SVG, not drawn on a canvas\./);
  assert.doesNotMatch(icon.error.message, /SVG/);
});

test('a site is filmed in motion even where the computer asks for less of it', async () => {
  assert.equal((await look('calm.html')).code, 0);
});

test('a large SVG does not stop the visit in real time, which may still show a canvas', async () => {
  assert.equal((await look('svg-late.html')).code, 0);
});

test('what a pressed button started and took away again is not answered with advice to press it', async () => {
  const { code, error } = await look('press-gone.html');
  assert.equal(code, 14);
  assert.match(error.message, /The button "start" was pressed, and what drew then was gone/i);
  assert.doesNotMatch(error.next, /If the effect starts after a button/);
});
