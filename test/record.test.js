import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { record } from '../src/record.js';
import { site } from './helpers/site.js';

let pages, out, wavePage;
before(async () => {
  pages = await site();
  out = folder();
  wavePage = await record(`${pages.url}/three-wave.html`, out);
});
after(() => pages.close());
const folder = () => mkdtempSync(path.join(tmpdir(), 'unshade-record-'));

test('a three.js page: the right canvas, what it draws with, and what moves each value', () => {
  const r = wavePage;
  assert.equal(r.clock, 'virtual');
  assert.equal(r.canvases.length, 2);
  assert.deepEqual([r.target.width, r.target.height], [1280, 800]);
  assert.equal(r.engine.name, 'three.js');
  assert.equal(r.engine.version, '188');

  const [wave] = r.programs;
  assert.equal(wave.drawsPerFrame, 1);
  const causes = Object.fromEntries(wave.values.map((v) => [v.name, v.causes]));
  assert.deepEqual(causes.uTime, ['time']);
  assert.deepEqual(causes.uPull, ['mouse']);
  assert.deepEqual(causes.uDepth, ['scroll']);
  assert.deepEqual(causes.uGrain, ['not separated']);
  assert.deepEqual(wave.constants.uTint, [0.2, 0.6, 0.9]);
  assert.match(readFileSync(path.join(out, wave.vertex), 'utf8'), /uPull/);

  const mesh = r.objects.find((o) => o.name === 'wave');
  assert.equal(mesh.geometry.type, 'PlaneGeometry');
  assert.equal(mesh.geometry.vertices, 65 * 49);
  assert.equal(r.camera.fov, 45);
});

test('a page without an engine, in a closed shadow root, drawing only after a while', async () => {
  const r = await record(`${pages.url}/raw-disc.html`, folder());
  assert.equal(r.engine.name, null);
  assert.equal(r.target.kind, 'webgl');
  assert.equal(r.programs.length, 1);
  assert.deepEqual(r.programs[0].values.find((v) => v.name === 't').causes, ['time']);
  assert.equal(r.programs[0].drawsPerFrame, 1);
});

test('the film shows only the target canvas: twelve stills and eight quick frames', () => {
  const r = wavePage;
  assert.equal(r.film.rest.length, 6);
  assert.equal(r.film.mouse.length, 6);
  assert.equal(r.film.quick.length, 8);
  for (const f of [...r.film.rest, ...r.film.mouse, ...r.film.quick]) assert.ok(existsSync(path.join(out, f)));
  assert.ok(existsSync(path.join(out, r.film.sheet)));
  const names = readdirSync(out, { recursive: true }).map(String);
  assert.deepEqual(names.filter((n) => /wave|stage/i.test(n)), [], 'the page does not name our files');
});
