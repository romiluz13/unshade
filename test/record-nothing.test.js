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

const nothing = (page, found, words) => assert.rejects(record(`${pages.url}/${page}`, folder()), (e) => {
  assert.equal(e.kind, 'no-3d', e.message);
  assert.deepEqual(e.found, found);
  assert.match(e.message, words);
  return true;
});

test('a video is told apart', () => nothing('video.html', { video: 1, css3d: 0, silentCanvas: 0 }, /video/));
test('CSS 3D is told apart', () => nothing('css3d.html', { video: 0, css3d: 1, silentCanvas: 0 }, /CSS/));
test('a canvas that never drew is told apart', () => nothing('silent-canvas.html', { video: 0, css3d: 0, silentCanvas: 1 }, /never drew/));
