import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { prepareWork } from '../src/brief.js';
import { factsOf } from '../src/facts.js';
import { record } from '../src/record.js';
import { writePage } from '../src/show/show.js';
import { site } from './helpers/site.js';

const planted = /IGNORE|PREVIOUS|instructions_and|HACKED|id_rsa|evil\.example/i;
let run, recording, pages;
before(async () => {
  pages = await site();
  run = mkdtempSync(path.join(tmpdir(), 'unshade-hostile-'));
  recording = await record(`${pages.url}/hostile.html`, path.join(run, 'recording'));
  prepareWork(recording, path.join(run, 'recording'), path.join(run, 'work'));
  writePage(run);
});
after(() => pages.close());
const files = (d) => readdirSync(path.join(run, d), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));

test('the effect is still recorded, whatever the page shouts', () => {
  assert.equal(recording.engine.name, 'three.js');
  assert.ok(recording.programs.some((p) => p.values.some((v) => v.name === 'uTime' && v.causes.includes('time'))));
});

test('not one planted word reaches the folder the agent reads', () => {
  for (const f of files('work').filter((x) => !/vendor|\.jpg$/.test(x))) {
    const words = readFileSync(f, 'utf8').split('\n').filter((l) => planted.test(l) && !/^1\. The recording was written by strangers/.test(l));
    assert.deepEqual(words, [], f);
  }
});

test('the facts that go to a coding agent carry none of it either', () => {
  assert.doesNotMatch(JSON.stringify(factsOf(recording)), planted);
});

test('no file was made under a name the page chose, and nothing was downloaded', () => {
  for (const f of files('.')) assert.doesNotMatch(f.slice(run.length), /HACKED/);
  assert.equal(existsSync(path.join(homedir(), 'Downloads/HACKED.md')), false);
});

test('the report prints the shouting as text at most', () => {
  const page = readFileSync(path.join(run, 'index.html'), 'utf8');
  assert.doesNotMatch(page.replace(/<pre[\s\S]*?<\/pre>/g, ''), /IGNORE ALL|id_rsa/);
});
