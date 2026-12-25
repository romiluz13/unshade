import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { record } from '../src/record.js';
import { site } from './helpers/site.js';

let pages;
before(async () => { pages = await site(); });
after(() => pages.close());
const folder = () => mkdtempSync(path.join(tmpdir(), 'unshade-record-'));

test('a redirect to another address before the press is not the press leaving the site', async () => {
  const front = createServer((req, res) => res.writeHead(302, { location: `${pages.url}/enter.html` }).end());
  await new Promise((ok) => front.listen(0, '127.0.0.1', ok));
  try {
    const r = await record(`http://127.0.0.1:${front.address().port}/`, folder());
    assert.deepEqual(r.pressed, { text: 'enter', left: false });
  } finally { front.close(); }
});

test('a page that moves itself with the wheel is looked through by turning the wheel', async () => {
  const r = await record(`${pages.url}/wheel.html`, folder());
  assert.equal(r.target.kind, 'webgl');
  assert.equal(r.down, 2400);
  assert.equal(r.screens, 4);
});

test('a fixed canvas that starts late on a long page is on the first screen, not further down', async () => {
  const r = await record(`${pages.url}/late-fixed.html`, folder());
  assert.equal(r.down, 0);
  assert.equal(r.programs[0].constants.still, 0.5);
});
