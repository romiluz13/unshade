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
