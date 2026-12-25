import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pinkIn } from './helpers/picture.js';
import { go, main, turning, notes, original } from './helpers/loop.js';

let own;
before(async () => { own = await original(); });
after(() => own.pages.close());

test('a page that works is opened, filmed and shown to the agent once more, then accepted', async () => {
  const { run, result, seen } = await go(own.folder, [{ write: { 'rebuild/main.js': turning, 'rebuild/notes.json': notes(false) } }, { write: { 'rebuild/notes.json': notes(true) } }]);
  assert.equal(result.finished, true);
  assert.equal(result.rounds.length, 2);
  assert.deepEqual([result.checks.opens, result.checks.moves], [true, true]);
  assert.equal(result.notes.yourSubject, 'a knot');
  assert.equal(result.tokens, 70);
  assert.ok(existsSync(path.join(run, 'work/pictures/yours.jpg')));
  assert.ok(existsSync(path.join(run, 'rebuild-film/film/sheet.jpg')));
  const { args } = seen[0];
  assert.equal(args[args.indexOf('--tools') + 1], 'Read,Write,Edit');
  assert.ok(args.includes('--strict-mcp-config'));
  assert.ok(!JSON.stringify(seen).includes(own.pages.url), 'the address stays out of the agent');
  for (const f of readdirSync(path.join(run, 'work'), { recursive: true }).map(String).filter((n) => /\.(md|json|glsl|html|js)$/.test(n) && !/vendor/.test(n))) assert.ok(!readFileSync(path.join(run, 'work', f), 'utf8').includes(new URL(own.pages.url).host), f);
});

test('a page with an error is handed back with the error, and three failures are an honest failure', async () => {
  const { run, result, seen } = await go(own.folder, [{ write: { 'rebuild/main.js': main('nothing.here();'), 'rebuild/notes.json': notes(true) } }]);
  assert.equal(result.finished, false);
  assert.equal(seen.length, 3);
  assert.equal(result.checks.opens, false);
  assert.match(readFileSync(path.join(run, 'work/feedback.md'), 'utf8'), /nothing is not defined/);
});

test('the agent sees its whole page too, because words that its canvas covers are missing there', async () => {
  const words = "document.body.insertAdjacentHTML('beforeend', '<h1 style=\"position:fixed;margin:0;inset:0 0 auto;height:200px;background:#f0f\">Knots</h1>');";
  const { run } = await go(own.folder, [{ write: { 'rebuild/main.js': `${turning}\n${words}`, 'rebuild/notes.json': notes(true) } }]);
  assert.ok(await pinkIn(path.join(run, 'work/pictures/yours-page.jpg')) > 200000);
  assert.ok(await pinkIn(path.join(run, 'work/pictures/yours-large.jpg')) < 50000, 'the film leaves the words out');
  assert.match(readFileSync(path.join(run, 'work/feedback.md'), 'utf8'), /yours-page\.jpg/);
});
