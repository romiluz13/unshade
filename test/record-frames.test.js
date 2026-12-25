import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { record } from '../src/record.js';
import { site } from './helpers/site.js';

let pages;
before(async () => { pages = await site(); });
after(() => pages.close());
const folder = () => mkdtempSync(path.join(tmpdir(), 'unshade-record-'));
const unreadable = (page, words, notSeen) => assert.rejects(record(`${pages.url}/${page}`, folder()), (e) => {
  assert.deepEqual([e.kind, e.code], ['not-readable', 15], e.message);
  assert.match(e.message, words);
  assert.deepEqual(e.notSeen, notSeen);
  assert.equal(typeof e.found.silentCanvas, 'number');
  return true;
});

test('a canvas in a frame of the same site is recorded like any other', async () => {
  const r = await record(`${pages.url}/frame.html`, folder());
  assert.equal(r.target.kind, 'webgl');
  assert.deepEqual([r.target.width, r.target.height, r.target.top, r.target.left], [1000, 600, 100, 100]);
  assert.deepEqual(Object.fromEntries(r.programs[0].values.map((v) => [v.name, v.causes])), { t: ['time'], pull: ['mouse'] });
  assert.equal(r.programs[0].constants.tint, 0.25);
  assert.deepEqual(r.uncompared, []);
  assert.equal(new Set(Object.values(r.starts)).size, 1, JSON.stringify(r.starts));
  assert.deepEqual(r.notSeen, []);
});

test('a canvas drawn in a worker is said to be unreadable', () => unreadable('worker.html', /worker/, [{ what: 'worker canvas', count: 1 }]));
test('a frame from another site is said to be unreadable', () => unreadable('foreign-frame.html', /another site/, [{ what: 'frame from another site', count: 1 }]));

test('what could not be read is listed beside what could', async () => {
  const r = await record(`${pages.url}/partly.html`, folder());
  assert.equal(r.programs[0].constants.still, 0.5);
  assert.deepEqual(r.notSeen, [{ what: 'worker canvas', count: 1 }, { what: 'frame from another site', count: 1 }, { what: 'canvas that never drew', count: 1 }, { what: 'too much to record', count: 5 }]);
});
