import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { counts, full, html, make, PLACES, short, withResults } from '../page/make.js';

const results = JSON.parse(readFileSync('page/results.json', 'utf8'));

test('the README and docs/results.md carry the results of the one results file, word for word', () => {
  for (const [file, write] of Object.entries(PLACES)) {
    const text = readFileSync(file, 'utf8');
    assert.ok(text.includes(write(results)), `${file}: run npm run page`);
    assert.equal(withResults(text, 'x').includes(write(results)), false, `${file} has lost its markers`);
  }
});

test('the short count in the README hides no miss and no limit', () => {
  const text = short(results);
  assert.match(text, /On six of the ten sites we picked before testing, the rebuild has the same effect in a different design\. On seven it has the same effect\. Claude agents were the judges\./);
  for (const s of results.sites) assert.ok(text.includes(`| [${s.name}](${s.url})<br>${s.effect} | `) && (!s.why || text.includes(s.why)), s.name);
  for (const s of ['samsy.ninja', 'unseen.co']) assert.match(text, new RegExp(`${s}[^\\n]*the arrangement is largely the original's`));
  assert.match(text, /Of 70 measured facts 65 are right, 4 are wrong and 1 could not be decided\. .*9 of its 10 sentences are right/);
  assert.match(text, /\(docs\/results\.md\)/);
});

test('beside the first command stand the rate and the time, and the first example is the one the command makes', () => {
  const page = html(results), top = { page: page.slice(0, page.indexOf('<section')), readme: readFileSync('README.md', 'utf8').split('\n## ')[0] };
  for (const [where, text] of Object.entries(top)) assert.match(text, /6 of (the )?(10|ten) sites/, where);
  for (const [where, text] of Object.entries(top)) assert.ok(text.includes(results.took), where);
  assert.equal(results.examples[0], 'fluid');
  assert.match(results.command, /WebGL-Fluid-Simulation$/);
});

test('one install line, the same on the page, in the README and in the skill, and what a run took is told in full', () => {
  assert.equal(results.command, 'npx unshade paveldogreat.github.io/WebGL-Fluid-Simulation');
  const page = html(results), text = readFileSync('README.md', 'utf8');
  assert.ok(page.includes(`<code id="command">${results.command}</code>`));
  assert.ok(text.includes(`\n${results.command}\n`));
  assert.ok(text.includes(results.cost));
  const skill = readFileSync('skills/unshade/SKILL.md', 'utf8');
  assert.ok(skill.includes('`npx unshade`'));
  for (const [where, told] of Object.entries({ page, README: text, skill })) assert.doesNotMatch(told, /allow-git|github:romiluz13/, where);
  assert.ok(page.includes('href="https://github.com/romiluz13/unshade"'));
  assert.ok(page.includes('<meta property="og:image" content="https://romiluz13.github.io/unshade/share.jpg">'));
});

test('the page and the README tell the same count, and failures are in both', () => {
  const site = (name, outcome, votes, more = {}) => ({ name, url: `https://${name}.example/`, effect: 'x', outcome, votes, finished: true, differentDesign: true, copies: 0, ...more });
  const made = { ...results, examples: [], tested: { date: '1 January', version: 'abc', system: 'a computer' }, sites: [site('one', 'same', [3, 3]), site('two', 'same', [2, 3], { finished: false }), site('three', 'different', [1, 3]), site('four', 'none', null, { why: 'It would not open.' }), site('five', 'missed', [3, 3], { why: 'It filmed the logo.' })] };
  assert.deepEqual(counts(made), { of: 5, same: 2, strict: 1 });
  for (const text of [html(made), full(made)]) {
    assert.match(text, /On one of the five sites we picked before testing, the rebuild has the same effect in a different design\. On two it has the same effect/);
    assert.match(text, /Without the question about the design it is 2 of 5/);
    assert.match(text, /whose original film shows the effect we had listed/);
    assert.match(text, /Not the same effect/);
    assert.match(text, /No rebuild\. It would not open\./);
    assert.match(text, /Counted as a miss\. It filmed the logo\./);
    assert.match(text, /Our own Claude instructions loaded in every run/);
    assert.match(text, /spline\.design took its place/);
  }
});

test('every site of the real test has its result, its votes and a still of its rebuild on the page', () => {
  const page = html(results);
  assert.ok(results.tested);
  assert.equal(results.sites.length, 10);
  for (const s of results.sites) {
    assert.ok(['same', 'different', 'none', 'missed'].includes(s.outcome), s.name);
    assert.ok(existsSync(`page/${s.still}`), s.still);
    assert.ok(page.includes(`src="${s.still}"`), s.still);
    assert.ok(s.outcome === 'same' || s.why, `${s.name} does not say why`);
  }
});

test('the truth check is told the same in both places, and its counts are those of its demos', () => {
  const { truth } = results, sum = (k, i) => truth.demos.reduce((n, d) => n + (d[k]?.[i] ?? 0), 0);
  assert.ok(truth.says[0].includes(`Of ${sum('facts', 1)} measured facts ${sum('facts', 0)} are right`));
  assert.ok(truth.says[0].includes(`${sum('sentences', 0)} of its ${sum('sentences', 1)} sentences are right`));
  const plain = html(results).replace(/&#(\d+);/g, (_, c) => String.fromCharCode(c)), text = full(results);
  for (const line of [...truth.says, ...truth.misses, truth.after]) for (const place of [plain, text]) assert.ok(place.includes(line), line);
  for (const d of truth.demos) for (const place of [plain, text]) assert.ok(place.includes(d.url) && place.includes(d.name), d.name);
});

test('the written page has every file it asks for, and nothing recorded but the film', () => {
  const out = make(mkdtempSync(path.join(tmpdir(), 'unshade-page-')));
  const page = readFileSync(path.join(out, 'index.html'), 'utf8');
  for (const [, from] of page.matchAll(/(?:src|href)="((?!https?:|data:|#)[^"]+)"/g)) assert.ok(existsSync(path.join(out, from)), from);
  assert.ok(existsSync(path.join(out, 'share.jpg')));
  for (const f of readdirSync(out, { recursive: true }).map(String)) assert.doesNotMatch(f, /recording|shaders|scripts|facts\.json/);
});
