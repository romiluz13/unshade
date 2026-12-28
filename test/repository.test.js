import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter((f) => f && existsSync(f));
const text = (f) => !/\.(woff2|jpg|png|webp)$/.test(f);

test('no tracked file holds a path of somebody\'s computer, an e-mail address or a key', () => {
  for (const f of tracked.filter((x) => text(x) && x !== 'package-lock.json' && x !== 'test/repository.test.js')) {
    const found = readFileSync(f, 'utf8').match(/\/(Users|home)\/[a-z][\w.-]*|[\w.+-]+@[\w-]+\.(com|net|org|io)\b|sk-[\w-]{20,}|gh[pousr]_\w{20,}/);
    assert.equal(found, null, `${f}: ${found?.[0]}`);
  }
});

test('the old name is gone from every tracked file and file name', () => {
  const old = new RegExp(['re', '3d'].join(''), 'i');
  assert.deepEqual(tracked.filter((f) => old.test(f) || (text(f) && old.test(readFileSync(f, 'utf8')))), []);
});

test('tests make temporary folders only through the helper that removes them', () => {
  const own = ['test/helpers/temp.js', 'test/repository.test.js'];
  assert.deepEqual(tracked.filter((f) => /^test\/.*\.js$/.test(f) && !own.includes(f) && /mkdtemp/.test(readFileSync(f, 'utf8'))), []);
});

test('nothing recorded from a site is tracked, by folder or by fingerprint', () => {
  const allowed = /^(\.github|bin|docs|skills|src|starter|test|page)\/|^[^/]+$/;
  assert.deepEqual(tracked.filter((f) => !allowed.test(f)), []);
  // Film stills of an example are shown on the product page, and only from work whose licence allows it.
  const licensed = (f) => { const key = /^page\/examples\/([\w-]+)\/film\/\d+\.(jpg|webp)$/.exec(f)?.[1]; return key && /^(MIT|Unlicense)$/.test(JSON.parse(readFileSync(`page/examples/${key}/example.json`, 'utf8')).original.licence); };
  const mine = new Map(tracked.filter((f) => !licensed(f)).map((f) => [createHash('sha256').update(readFileSync(f)).digest('hex'), f]));
  for (const place of ['captures', 'runs', 'rebuilds'].filter((d) => existsSync(d))) {
    for (const f of readdirSync(place, { recursive: true, withFileTypes: true }).filter((x) => x.isFile() && !/work|round-|rebuild|vendor|_show/.test(path.relative(place, x.parentPath)))) {
      const file = path.join(f.parentPath, f.name), known = mine.get(createHash('sha256').update(readFileSync(file)).digest('hex'));
      assert.ok(!known, `${known} is ${file}`);
    }
  }
});

const packed = () => {
  const told = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { encoding: 'utf8' }));
  return (Array.isArray(told) ? told[0] : Object.values(told)[0]).files.map((f) => f.path);
};

test('the package can be published: its name, its command, its address, and product files only', () => {
  const about = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.equal(about.name, 'unshade');
  assert.equal(about.private, undefined);
  assert.deepEqual(about.bin, { unshade: 'bin/unshade.js' });
  assert.equal(about.repository.url, 'git+https://github.com/romiluz13/unshade.git');
  assert.equal(about.homepage, 'https://romiluz13.github.io/unshade/');
  assert.deepEqual(packed().filter((f) => !/^(bin|src|starter|skills)\/|^(package\.json|README\.md|LICENSE|THIRD_PARTY\.md)$/.test(f)), []);
});

test('every licence that must travel with the package is in it', () => {
  const files = packed();
  for (const f of ['LICENSE', 'THIRD_PARTY.md', 'src/page/LICENSE-reanimate', 'src/show/fonts/LICENSE-B612', 'bin/unshade.js', 'skills/unshade/SKILL.md', 'starter/blocks.js']) assert.ok(files.includes(f), f);
  assert.deepEqual(files.filter((f) => /^(\.|test|spike|runs|captures|research)/.test(f)), []);
});
