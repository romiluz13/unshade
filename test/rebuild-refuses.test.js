import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { go, main, turning, notes, original } from './helpers/loop.js';

let own;
before(async () => { own = await original(); });
after(() => own.pages.close());

test('a page that asks the internet for something is told so and does not pass', async () => {
  const { result } = await go(own.folder, [{ write: { 'rebuild/main.js': `${turning}\nfetch('https://example.com/model.glb').catch(() => {});\nnew WebSocket('wss://example.com/live');\ntry { new RTCPeerConnection(); } catch {}`, 'rebuild/notes.json': notes(true) } }]);
  assert.equal(result.finished, false);
  assert.deepEqual([...result.checks.asked].sort(), ['RTCPeerConnection', 'https://example.com/model.glb', 'wss://example.com/live']);
});

test('copied shader code is handed back with its line, and a rebuild that keeps it does not pass', async () => {
  const theirs = readFileSync(path.join(own.folder, 'recording/shaders/1.frag'), 'utf8').split('void main')[1];
  const { run, result } = await go(own.folder, [{ write: { 'rebuild/main.js': `${turning}\nconst s = \`void main${theirs}\`;`, 'rebuild/notes.json': notes(true) } }]);
  assert.equal(result.finished, false);
  assert.match(readFileSync(path.join(run, 'work/feedback.md'), 'utf8'), /main\.js, line \d+: This code also stands in the original's shaders/);
});
