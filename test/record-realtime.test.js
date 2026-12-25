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

test('a page that never draws on our clock is recorded in real time, and says so', async () => {
  const r = await record(`${pages.url}/real-time.html`, mkdtempSync(path.join(tmpdir(), 'unshade-record-')));
  assert.equal(r.clock, 'real');
  assert.equal(r.programs[0].constants.still, 0.5);
  assert.deepEqual(r.programs[0].values.map((v) => [v.name, v.causes]), [['t', ['not separated']]]);
});
