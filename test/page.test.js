import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { counts, full, html, make, PLACES, short, withResults } from '../page/make.js';
import { openBrowser } from '../src/browser.js';
import { serve } from '../src/serve.js';
import { temp } from './helpers/temp.js';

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
  const out = make(temp('page'));
  const page = readFileSync(path.join(out, 'index.html'), 'utf8');
  for (const [, from] of page.matchAll(/(?:src|href)="((?!https?:|data:|#)[^"]+)"/g)) assert.ok(existsSync(path.join(out, from)), from);
  assert.ok(existsSync(path.join(out, 'share.jpg')));
  for (const f of readdirSync(out, { recursive: true }).map(String)) assert.doesNotMatch(f, /recording|shaders|scripts|facts\.json/);
});

const plainText = (markup) => markup.replace(/<[^>]+>/g, '').replace(/&#(\d+);/g, (_, c) => String.fromCharCode(c)).replace(/\s+/g, ' ');
test('the first screen says what Claude reads, who judged, and how to do without Claude', () => {
  const page = html(results), top = { page: plainText(page.slice(0, page.indexOf('<section'))), readme: readFileSync('README.md', 'utf8').split('\n## ')[0] };
  for (const [where, text] of Object.entries(top)) {
    assert.match(text, /Claude Code reads the page's shader code, with comments and long names removed, and stills of the film/, where);
    assert.match(text, /told to copy no line, and a check compares its code with theirs/, where);
    assert.match(text, /[Tt]he judges were Claude agents looking at film stills/, where);
    assert.match(text, /npx unshade look [^\n]*needs no Claude/, where);
  }
});

test('what is not covered is named wherever the tool is described, and nothing claims more', () => {
  const places = { page: plainText(html(results)), readme: readFileSync('README.md', 'utf8'), skill: readFileSync('skills/unshade/SKILL.md', 'utf8') };
  for (const [where, text] of Object.entries(places)) {
    assert.match(text, /WebGL and WebGPU/, where);
    assert.match(text, /Not covered: 3D made with CSS, SVG, video, a canvas drawn in a worker, and a frame from another site\./, where);
    assert.match(text, /shader code, with comments and long names removed/, where);
    if (/which of these it met/.test(text)) assert.match(text, /which of these it met\. Small ones, such as an SVG icon, are left out\./, where);
    assert.doesNotMatch(text, /\b(any|all|every) (3D |web )*technolog|\bthe first (tool|to)\b|never (the|someone's) art, code or models/i, where);
  }
});

async function opened(t, view) {
  const server = await serve(make(temp('page'))), chrome = await openBrowser();
  t.after(async () => { await chrome.close(); await server.close(); });
  const page = await chrome.browser.newPage();
  await page.setViewport(view);
  await page.goto(server.url, { waitUntil: 'load' });
  const show = async (nth) => {
    const frame = (await page.$$('.rebuild iframe'))[nth];
    await frame.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const inside = await frame.contentFrame();
    await inside.waitForSelector('canvas');
    return { inside, box: await frame.boundingBox() };
  };
  return { page, show, at: () => page.evaluate(() => scrollY) };
}

test('on a phone each running rebuild is large enough to play with, and a swipe up on it scrolls the page', async (t) => {
  const { page, show, at } = await opened(t, { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390);
  const client = await page.createCDPSession();
  for (const nth of [0, 1]) {
    const { inside, box } = await show(nth), size = await inside.$eval('canvas', (c) => { const r = c.getBoundingClientRect(); return [r.width, r.height]; });
    assert.ok(size[0] >= 340 && size[1] >= 300, `${nth}: ${size}`);
    const before = await at();
    await client.send('Input.synthesizeScrollGesture', { x: box.x + box.width / 2, y: box.y + box.height * 0.7, yDistance: -200, gestureSourceType: 'touch' });
    assert.ok(await at() > before + 100, `${nth}: the page stayed at ${before}`);
  }
  // The browser took that swipe away from the fluid. Colour fades within seconds, so what is there later was poured later.
  // The picture is of the canvas itself: a part of the page cut out by numbers can miss it and see the light page instead.
  const brightest = async () => {
    const { inside } = await show(0);
    const shot = await (await inside.$('canvas')).screenshot({ encoding: 'base64' });
    return page.evaluate(async (data) => {
      const m = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()), c = new OffscreenCanvas(m.width, m.height).getContext('2d');
      c.drawImage(m, 0, 0);
      return c.getImageData(0, 0, m.width, m.height).data.reduce((most, v, i) => (i % 4 < 3 ? Math.max(most, v) : most), 0);
    }, shot);
  };
  const wait = () => new Promise((ok) => setTimeout(ok, 12000));
  // The demo must be on screen while we wait: the page drags only what is seen.
  await show(0);
  await wait();
  const swiped = await brightest();
  assert.ok(swiped > 150, `the demo is dark after a swipe: ${swiped}`);
  const { box } = await show(0);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height * 0.7 }] });
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await wait();
  const tapped = await brightest();
  assert.ok(tapped > 150, `the demo is dark after a tap: ${tapped}`);
});

test('the wheel over a running rebuild scrolls the page', async (t) => {
  const { page, show, at } = await opened(t, { width: 1440, height: 900 });
  for (const nth of [0, 1]) {
    const { box } = await show(nth), before = await at();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2);
    await page.mouse.wheel({ deltaY: 200 });
    await page.waitForFunction((from) => scrollY > from + 100, { timeout: 3000 }, before).catch(() => assert.fail(`${nth}: the page stayed at ${before}`));
  }
});
