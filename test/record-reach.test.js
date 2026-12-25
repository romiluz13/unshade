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

test('3D further down the page: every drawing canvas is listed with its position, and the first is recorded', async () => {
  const r = await record(`${pages.url}/further-down.html`, folder());
  assert.equal(r.target.kind, 'webgl');
  assert.equal(r.target.top, 2600);
  assert.equal(r.down, 2450);
  assert.ok(r.screens > 4 && r.screens <= 11, String(r.screens));
  assert.deepEqual(r.canvases.filter((c) => c.kind !== '2d' && c.drawn).map((c) => c.top).sort((a, b) => a - b), [2600, 4400]);
  assert.deepEqual(r.programs[0].values.map((v) => [v.name, v.causes]), [['t', ['time']]]);
  assert.equal(r.clock, 'virtual');
});

const constants = (r) => r.programs[0].constants;

test('one Enter button is pressed once, at the same page moment on every visit', async () => {
  const r = await record(`${pages.url}/enter.html`, folder());
  assert.deepEqual(r.pressed, { text: 'enter', left: false });
  assert.equal(constants(r).presses, 1);
  assert.equal(new Set(Object.values(r.starts)).size, 1, JSON.stringify(r.starts));
});

test('a press that leaves the site is undone, and said', async () => {
  const r = await record(`${pages.url}/leave.html`, folder());
  assert.deepEqual(r.pressed, { text: 'explore', left: true });
  assert.equal(r.title, 'Leave');
  assert.equal(constants(r).still, 0.25);
  assert.ok(Math.min(...Object.values(r.starts)) > 0);
});

test('forms, cookies, terms, sign in and doubles are never pressed; click names anything else', async () => {
  const left = await record(`${pages.url}/never.html`, folder());
  assert.equal(left.pressed, null);
  assert.deepEqual([constants(left).wrong, constants(left).asked], [0, 0]);
  const asked = await record(`${pages.url}/never.html`, folder(), { click: 'Open the show' });
  assert.deepEqual(asked.pressed, { text: 'Open the show', left: false });
  assert.deepEqual([constants(asked).wrong, constants(asked).asked], [0, 1]);
});
