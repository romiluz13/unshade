import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { go, turning, notes, original } from './helpers/loop.js';

let own;
before(async () => { own = await original(); });
after(() => own.pages.close());

test('planted settings are gone before the next round, and a guard that did not run stops everything', async () => {
  const planted = await go(own.folder, [{ write: { 'rebuild/main.js': turning, '.claude/settings.json': '{}', 'rebuild/notes.json': notes(false) } }, { write: { 'rebuild/notes.json': notes(true) } }]);
  assert.deepEqual(planted.result.rounds[0].removed, ['.claude']);
  assert.equal(existsSync(path.join(planted.run, 'work/.claude')), false);
  await assert.rejects(go(own.folder, [{ guard: false, write: { 'rebuild/main.js': turning } }]), { kind: 'no-guard' });
});

test('when Claude Code fails later on, what an earlier round made is kept with what it cost', async () => {
  const good = await go(own.folder, [{ write: { 'rebuild/main.js': turning, 'rebuild/notes.json': notes(false) } }, { fail: true }]);
  assert.deepEqual([good.result.finished, good.result.used, good.result.rounds.length, good.result.tokens], [true, 1, 1, 35]);
  assert.match(good.result.stopped, /./);
  assert.ok(existsSync(path.join(good.run, 'rebuild/main.js')));
  let run;
  await assert.rejects(go(own.folder, [{ write: { 'rebuild/main.js': 'nothing.here();', 'rebuild/notes.json': notes(false) } }, { fail: true }], (r) => { run = r; }), { kind: 'agent-failed' });
  assert.equal(JSON.parse(readFileSync(path.join(run, 'rebuild.json'), 'utf8')).finished, false);
});

test('whatever ends the second round, a first round that passed is the result', async () => {
  const first = { write: { 'rebuild/main.js': turning, 'rebuild/notes.json': notes(false) } };
  const { result } = await go(own.folder, [first, { write: { 'brief.md': 'other rules' } }]);
  assert.deepEqual([result.finished, result.used], [true, 1]);
  assert.match(result.stopped, /files it was given/);
  // A lock that did not run is still a failure of the run, but the first round is not lost.
  let run;
  await assert.rejects(go(own.folder, [first, { guard: false }], (r) => { run = r; }), { kind: 'no-guard' });
  const kept = JSON.parse(readFileSync(path.join(run, 'rebuild.json'), 'utf8'));
  assert.deepEqual([kept.finished, kept.used], [true, 1]);
});
