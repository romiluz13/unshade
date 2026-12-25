import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { record } from '../../src/record.js';
import { rebuild } from '../../src/rebuild.js';
import { site } from './site.js';

// Our own page, recorded once per test file, and a loop run on a copy of it with a stand-in for the agent.
export async function original() {
  const pages = await site();
  const folder = mkdtempSync(path.join(tmpdir(), 'unshade-original-'));
  await record(`${pages.url}/three-wave.html`, path.join(folder, 'recording'));
  return { folder, pages };
}

export const main = (body) => `import * as THREE from 'three';
const r = new THREE.WebGLRenderer(); r.setSize(innerWidth, innerHeight); document.body.append(r.domElement);
const s = new THREE.Scene(), c = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 50); c.position.z = 4;
const m = new THREE.Mesh(new THREE.TorusKnotGeometry(), new THREE.MeshNormalMaterial()); s.add(m);
${body}`;
export const turning = main('r.setAnimationLoop((t) => { m.rotation.y = t / 900; r.render(s, c); });');
export const notes = (done) => JSON.stringify({ originalSubject: 'a blue sheet', yourSubject: 'a knot', effect: [{ says: 'It turns.', facts: ['f1'] }], done });

export async function go(original, plan, told = () => {}) {
  const run = mkdtempSync(path.join(tmpdir(), 'unshade-run-'));
  cpSync(original, run, { recursive: true });
  told(run);
  const file = path.join(run, 'plan.json');
  writeFileSync(file, JSON.stringify(plan));
  const result = await rebuild(run, { claude: [process.execPath, path.resolve('test/helpers/stand-in.js')], env: { STAND_IN_PLAN: file } });
  const seen = readFileSync(`${file}.seen`, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  return { run, result, seen };
}

