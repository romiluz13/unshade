import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { record } from '../src/record.js';
import { site } from './helpers/site.js';

let pages;
before(async () => { pages = await site(); });
after(() => pages.close());

test('models and pictures stay a hash and a size, and nothing the page names becomes a file name', async () => {
  const out = mkdtempSync(path.join(tmpdir(), 'unshade-record-'));
  const r = await record(`${pages.url}/limits.html`, out);
  const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.relative(out, path.join(f.parentPath, f.name)));
  for (const f of files) assert.match(f, /^(recording\.json|film\/(rest|mouse|quick|scroll)-\d\d\.jpg|film\/sheet(-quick|-scroll)?\.jpg|shaders\/\d+\.(vert|frag|wgsl)|scripts\/\d+\.js)$/);
  const model = readFileSync('test/pages/model.glb');
  const sha256 = createHash('sha256').update(model).digest('hex');
  assert.deepEqual(r.assets.find((a) => a.sha256 === sha256), { kind: 'data', bytes: model.length, sha256 });
  assert.deepEqual(Object.keys(r.assets.find((a) => a.kind === 'picture')), ['kind', 'bytes', 'sha256']);
  for (const f of files.filter((n) => !n.endsWith('.jpg'))) assert.doesNotMatch(readFileSync(path.join(out, f), 'utf8'), /SECRETMODELBYTES|fill="#f00"/, f);
});
