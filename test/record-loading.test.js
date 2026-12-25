import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { record } from '../src/record.js';
import { site, slowServer } from './helpers/site.js';

let pages, far;
before(async () => { [pages, far] = await Promise.all([site(), slowServer(150)]); });
after(() => Promise.all([pages.close(), far.close()]));
const folder = () => mkdtempSync(path.join(tmpdir(), 'unshade-record-'));

test('a loading screen is waited out, and a program that only runs while dragging is found', async () => {
  const out = folder();
  const r = await record(`${pages.url}/loader-drag.html?from=${far.url}`, out);
  assert.equal(r.target.kind, 'webgl2');
  assert.equal(r.programs.length, 2);
  const point = r.programs.flatMap((p) => p.values).find((v) => v.name === 'point');
  assert.deepEqual(point.causes, ['mouse']);
  const sizes = [...r.film.rest, ...r.film.mouse, ...r.film.scroll].map((f) => statSync(path.join(out, f)).size);
  assert.ok(Math.min(...sizes) > 0.8 * sizes[0], 'every visit filmed the stage, not the loading screen');
  assert.equal(r.programs.flatMap((p) => p.values).find((v) => v.name === 'since')?.causes.includes('mouse') ?? false, false);
});

test('work that is not a download is waited for, so every visit goes through the same moments', async () => {
  const r = await record(`${pages.url}/hidden-work.html`, folder());
  assert.equal(new Set(Object.values(r.starts)).size, 1, JSON.stringify(r.starts));
  assert.deepEqual(r.programs[0].values.map((v) => [v.name, v.causes]), [['beat', ['time']]]);
});
