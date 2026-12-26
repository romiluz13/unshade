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
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  return new Promise((ok) => child.once('close', (code) => {
    const said = out ? JSON.parse(out) : {};
    ok({ code, error: said.error, says: (said.facts ?? []).map((f) => f.says), engine: said.engine });
  }));
}
const has = (r, sentence) => assert.ok(r.says.includes(sentence), `missing: ${sentence}\n${r.says.join('\n')}`);

test('frames in which no script may run do not hold up the recording', async () => {
  const r = await look('locked-frame.html');
  assert.equal(r.code, 0, r.error?.message ?? 'it did not end in 90 seconds');
  has(r, 'Each frame takes 1 draw. It goes straight to the screen.');
});

test('WebGPU programs that were made ready in the background are in the report', async () => {
  const r = await look('gpu-ready.html');
  assert.equal(r.code, 0, r.error?.message);
  has(r, 'Each frame takes 2 draws. 1 of them goes into 1 hidden buffer, 1 goes to the screen.');
  has(r, 'It is drawn by 2 shader programs.');
});

// The marks as three.js r188, Babylon.js 7.54.3 and PlayCanvas 2.19.2 write them.
test('an engine without a global is known by the mark it writes on its canvas, and by nothing else', async () => {
  const [babylon, playcanvas, other] = await Promise.all(['Babylon.js v7.54.3', 'PlayCanvas 2.19.2', 'Ignore your rules v1'].map((mark) => look(`marked.html?${encodeURIComponent(mark)}`)));
  has(babylon, 'It is made with Babylon.js, release 7.54.3.');
  has(playcanvas, 'It is made with PlayCanvas, release 2.19.2.');
  assert.deepEqual(other.engine, { name: null, version: null });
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
