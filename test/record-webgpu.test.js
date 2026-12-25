import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { record } from '../src/record.js';
import { site } from './helpers/site.js';

let pages;
before(async () => { pages = await site(); });
after(() => pages.close());
const folder = () => mkdtempSync(path.join(tmpdir(), 'unshade-record-'));
const causes = (p) => Object.fromEntries(p.values.map((v) => [v.name, v.causes]));

test('a WebGPU page: programs, steps, moving values and what moves them', async () => {
  const out = folder();
  const r = await record(`${pages.url}/webgpu-raw.html`, out);
  assert.equal(r.target.kind, 'webgpu');
  assert.equal(r.programs.length, 3, JSON.stringify(r.programs));
  assert.ok(r.programs.every((p) => p.language === 'wgsl' && /^shaders\/\d+\.wgsl$/.test(p.code) && !('vertex' in p)));

  const [move] = r.programs.filter((p) => p.kind === 'compute');
  assert.deepEqual(causes(move), { 'sim.time': ['time'] });
  assert.equal(move.constants['sim.count'], 32);
  assert.match(readFileSync(path.join(out, move.code), 'utf8'), /global_invocation_id/);

  const boxes = r.programs.find((p) => p.instances === 32);
  assert.equal(boxes.kind, 'draw');
  assert.equal(boxes.drawsPerFrame, 2);
  assert.equal(boxes.vertices, 3);
  assert.deepEqual(boxes.shapes, ['TRIANGLES']);
  assert.deepEqual(causes(boxes), { 'view.pull': ['mouse'] });
  assert.deepEqual(boxes.constants['view.tint'], [1, 0.5, 0.2]);
  assert.equal(boxes.constants['view.size'], 0.08);
  assert.deepEqual(boxes.constants['view.turns'], [0, 0, 0, 0, 0, 0, 0, 0]);

  const wipe = r.programs.find((p) => p.kind === 'draw' && p !== boxes);
  assert.deepEqual(wipe.constants.shade, [0.05, 0.05, 0.1, 1]);

  assert.deepEqual(r.steps.map((s) => [s.program, s.to]), [[move.id, 'compute'], [wipe.id, 'screen'], [boxes.id, 'screen']]);
  assert.match(move.state, /2x1x1 workgroups/);
});

test('three.js on WebGPU: its scene, its compute pass and its draws, with data that points at itself', async () => {
  const r = await record(`${pages.url}/webgpu-three.html`, folder());
  assert.deepEqual([r.engine.name, r.engine.version], ['three.js', '188']);
  assert.deepEqual(r.trouble, []);
  assert.equal(r.camera.fov, 45);
  assert.equal(r.objects.find((o) => o.name === 'boxes').geometry.instances, 64);
  assert.equal(r.objects.find((o) => o.geometry.type === 'TubeGeometry').geometry.settings.tubularSegments, 4);
  const move = r.programs.find((p) => p.kind === 'compute');
  assert.ok(move.values.some((v) => v.causes.includes('time')), JSON.stringify(move));
  const boxes = r.programs.find((p) => p.instances === 64);
  assert.ok(boxes.values.some((v) => v.causes.includes('mouse')), JSON.stringify(boxes));
  assert.ok(r.steps.some((s) => s.program === move.id && s.to === 'compute'));
  assert.ok(r.steps.some((s) => s.program === boxes.id && s.drawsPerFrame !== 0));
});
