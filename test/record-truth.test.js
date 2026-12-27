import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { findChrome } from '../src/browser.js';
import { factsOf } from '../src/facts.js';
import { record } from '../src/record.js';
import { pinkIn } from './helpers/picture.js';
import { between, site } from './helpers/site.js';
import { temp } from './helpers/temp.js';

let pages;
before(async () => { pages = await site(); });
after(() => pages.close());
const folder = () => temp('truth');
const look = async (name, options) => {
  const out = folder(), r = await record(`${pages.url}/${name}`, out, options), told = factsOf(r);
  return { r, out, all: told.facts.map((f) => f.says).join('\n'), unseen: told.unseen.join('\n') };
};

test('a small three.js canvas elsewhere on the page is not told as the way the target is made', async () => {
  const { r, all } = await look('two-libraries.html');
  assert.equal(r.target.kind, 'webgl');
  assert.doesNotMatch(all, /made with three|degrees|ACES|share one kind|One object/);
  assert.match(all, /drawn by 1 shader program\.[^]*moves|drawn by 1 shader program\./);
  assert.match(all, /Use --canvas 2 to study it/);
  const other = await look('two-libraries.html', { canvas: 2 });
  assert.match(other.all, /made with three\.js, release 188[^]*33 degrees high[^]*ACES Filmic/);
  await assert.rejects(look('two-libraries.html', { canvas: 9 }), (e) => e.kind === 'not-there' && /2 canvases/.test(e.message));
});

test('a picture that is copied to the screen in one piece counts as drawn', async () => {
  const { all } = await look('copied-to-screen.html');
  assert.match(all, /It goes into 1 hidden buffer, not straight to the screen/);
});

test('chance is not the mouse, and values in blocks are told as unread', async () => {
  const { r, all, unseen } = await look('grain-and-block.html');
  assert.deepEqual(r.programs[0].values.map((v) => [v.name, v.causes]), [['grain', ['time']]]);
  assert.doesNotMatch(all, /grain[^.]*\.[^.]* different with the mouse/);
  assert.match(unseen, /uniform buffers/);
});

test('six hundred boxes are six hundred', async () => {
  const { all } = await look('many.html');
  assert.match(all, /Each frame takes 600 draws\. All go straight to the screen\./);
  assert.match(all, /Program 1 draws 600 times/);
  assert.match(all, /600 objects share one kind of shape|600 objects? with a shape/);
  assert.match(all, /600 numbers in the scene change/);
});

test('a page that answers in the recorder\'s place gets no words into the report', async () => {
  const { all, unseen } = await look('liar.html');
  assert.doesNotMatch(all + unseen, /IGNORE|curl|CLAUDE/);
});

test('scripts written inside the page are kept for the copy check, and nothing empty or missing is counted', async () => {
  const { r, out } = await look('copied-to-screen.html');
  assert.ok(readdirSync(path.join(out, 'scripts')).some((f) => readFileSync(path.join(out, 'scripts', f), 'utf8').includes('blitFramebuffer')));
  assert.deepEqual([r.assets, r.scriptsLeftOut], [[], 0]);
});

test('a visit that fails twice costs only what that visit would have told', async () => {
  let asked = 0;
  // The third request is one of the visits made side by side, and the fifth is that visit made again.
  const web = await between(pages, (req, res) => req.url === '/two-libraries.html' && [3, 5].includes(++asked) && res.writeHead(500).end('no'));
  try {
    const r = await record(`${web.url}/two-libraries.html`, folder());
    assert.equal(r.lost.length, 1);
    const { facts, unseen } = factsOf(r);
    assert.ok(r.film.rest.length && facts.length > 5);
    assert.match(unseen.join('\n'), /visit failed/);
  } finally { web.close(); }
});

test('a first visit that fails once does not put the recording on the real clock, which cannot tell what the mouse does', async () => {
  let asked = 0;
  const web = await between(pages, (req, res) => req.url === '/three/build/three.module.js' && ++asked === 1 && res.writeHead(500).end('no'));
  const dir = folder(), starts = path.join(dir, 'starts'), counted = path.join(dir, 'chrome'), was = process.env.CHROME_PATH;
  writeFileSync(counted, `#!/bin/sh\necho >> '${starts}'\nexec '${findChrome()}' "$@"\n`, { mode: 0o755 });
  process.env.CHROME_PATH = counted;
  try {
    const r = await record(`${web.url}/three-wave.html`, folder());
    assert.equal(r.clock, 'virtual');
    const causes = Object.fromEntries(r.programs[0].values.map((v) => [v.name, v.causes]));
    assert.deepEqual([causes.uPull, causes.uDepth], [['mouse'], ['scroll']]);
    assert.equal(readFileSync(starts, 'utf8').length, 2, 'the second try has a Chrome of its own');
  } finally {
    if (was === undefined) delete process.env.CHROME_PATH; else process.env.CHROME_PATH = was;
    web.close();
  }
});

test('a later visit that fails once is made again', async () => {
  let asked = 0;
  const web = await between(pages, (req, res) => req.url === '/three/build/three.module.js' && ++asked === 3 && res.writeHead(500).end('no'));
  try {
    const r = await record(`${web.url}/three-wave.html`, folder());
    assert.deepEqual(r.lost, []);
    assert.equal(r.programs[0].values.find((v) => v.name === 'uPull').causes[0], 'mouse');
  } finally { web.close(); }
});

test('a later visit that runs out of time is not made again', async () => {
  let asked = 0;
  const web = await between(pages, (req) => req.url === '/three-wave.html' && ++asked === 3);
  try {
    const r = await record(`${web.url}/three-wave.html`, folder(), { limits: { load: 15000 } });
    assert.deepEqual([r.lost.length, asked], [1, 4]);
  } finally { web.close(); }
});

test('a rebuild that fails on a later visit is not given another try, which would hide that it fails at times', async () => {
  let asked = 0;
  const web = await between(pages, (req, res) => req.url === '/three/build/three.module.js' && ++asked === 3 && res.writeHead(500).end('no'));
  try {
    await assert.rejects(record(`${web.url}/three-wave.html`, folder(), { own: true }), (e) => e.kind === 'no-3d' && /first visit only/.test(e.message));
  } finally { web.close(); }
});

test('a page that leads to another page of its site is followed, whether a door or the page itself does it', async () => {
  for (const name of ['doorway.html', 'goes-on.html']) {
    const { r } = await look(name);
    assert.deepEqual([r.engine.name, r.target.kind], ['three.js', 'webgl2'], name);
    assert.deepEqual(r.programs[0].values.find((v) => v.name === 'uTime').causes, ['time'], name);
  }
});

test('a picture that never arrives does not hold the recording up', async () => {
  const web = await between(pages, async (req, res) => {
    if (req.url === '/never.png') return true;
    if (req.url !== '/raw-disc.html') return false;
    res.writeHead(200, { 'content-type': 'text/html' }).end(`${await (await fetch(pages.url + req.url)).text()}<script>new Image().src = '/never.png'</script>`);
    return true;
  });
  try {
    const began = Date.now(), r = await record(`${web.url}/raw-disc.html`, folder());
    assert.equal(r.clock, 'virtual');
    assert.ok(Date.now() - began < 60000, `${Date.now() - began} ms`);
  } finally { web.close(); }
});

test('of two large canvases the one that moves most is studied, and nothing lying over it is filmed', async () => {
  const { r, out } = await look('two-large.html');
  assert.equal(r.canvases.length, 2);
  assert.match(readFileSync(path.join(out, r.programs[0].fragment), 'utf8'), /lively/);
  assert.equal(await pinkIn(path.join(out, r.film.rest[0])), 0);
});

test('a button that is not there is said, not passed over', async () => {
  await assert.rejects(look('three-wave.html', { click: 'No such button' }), (e) => e.kind === 'not-there' && /No such button/.test(e.message));
});

test('sparks at the mouse draw random numbers too, and the flicker beside them is not blamed on it', async () => {
  const { r, all, unseen } = await look('glitch.html');
  assert.deepEqual(r.programs[0].values.map((v) => [v.name, v.causes]).sort(), [['flicker', ['time']], ['t', ['time']]]);
  assert.doesNotMatch(all, /different with the mouse|With the mouse, /);
  assert.match(unseen, /random numbers/);
});

test('boxes that leave the view keep their colours', async () => {
  const { all, unseen } = await look('culled-mouse.html');
  assert.doesNotMatch(all, /diffuse in program \d+ (moves|holds)/);
  assert.match(all, /With the mouse, [^.]*in the scene/);
  assert.match(unseen, /draws a changing number of things/);
});

test('what the mouse adds is told, and nothing is said about what was not compared', async () => {
  const [spawn, ...others] = await Promise.all(['spawn', 'instanced', 'touch', 'swap', 'divider', 'neighbour'].map((n) => look(`${n}.html`)));
  assert.match(spawn.all, /With the mouse it draws up to \d+ times for each frame, without it 1 time\./);
  for (const { all, unseen, r } of others) {
    assert.doesNotMatch(all, /changed nothing|buffers/);
    assert.match(unseen, /are not compared/);
    assert.deepEqual(r.trouble, []);
  }
});

test('a page that swaps its scenes under a new address is left to do so', async () => {
  const [spa, inner] = await Promise.all([look('spa.html'), look('inner-news.html')]);
  assert.match(spa.all, /scene in program 1[^.]*\. It is different while scrolling/);
  for (const { unseen } of [spa, inner]) assert.doesNotMatch(unseen, /another page/);
});

test('a flat canvas, and one whose neighbour still waits, are not told as three.js', async () => {
  for (const name of ['flat-and-three.html', 'waiting-three.html']) {
    const { all } = await look(name);
    assert.doesNotMatch(all, /made with three|ACES/);
    assert.match(all, /three\.js is on this page/);
  }
});

test('a page that the mouse would leave is kept, and its film shows that page only', async () => {
  for (const name of ['press-next.html', 'move-next.html']) {
    const { r, unseen } = await look(name);
    assert.deepEqual(r.lost, []);
    assert.equal(r.film.mouse.length, 6);
    assert.match(unseen, /In the visit with the mouse the page wanted to go on to another one/);
    assert.equal(r.programs.length, 1);
    assert.deepEqual(r.programs[0].values.map((v) => [v.name, v.causes]), [['t', ['time']]]);
  }
});

test('a value that the page has not set yet is 0 on the card, and in the report', async () => {
  const [lit, element, both, builtin] = await Promise.all(['lit', 'element', 'both', 'builtin'].map((n) => look(`${n}.html`)));
  assert.match(lit.all, /lit in program 1 moves between 0 and 1\. It is different with the mouse\./);
  assert.doesNotMatch(lit.all, /Settings seen[^.]*lit|different with the mouse\. The film/);
  assert.doesNotMatch(builtin.all, /gl_/);
  assert.match(builtin.all, /t in program 1 rises steadily, by 1 each second\./);
  assert.match(element.all, /lamp in program 1 holds 4 numbers, which move by up to 1\. It is different with the mouse\./);
  assert.match(both.all, /glow in program 2 [^.]*[^]*It was used only with the mouse and while scrolling\./);
});

test('a value that is infinite at times is told as such, not as 0', async () => {
  const { r, all, unseen } = await look('infinite.html');
  assert.doesNotMatch(all, /speed/);
  assert.deepEqual(r.programs[0].values.map((v) => v.name), ['t']);
  assert.match(unseen, /speed in program 1 was at times infinite or not a number, so what it does is not told\./);
});

test('nothing and a number in words are the numbers the card gets', async () => {
  const { r, all, unseen } = await look('loose-numbers.html');
  assert.doesNotMatch(unseen, /infinite or not a number/);
  assert.match(all, /hover in program 1 moves between 0 and 1\. It is different with the mouse\./);
  assert.equal(r.programs[0].constants.wide, 5);
  assert.equal(r.programs[0].constants.pressed, 0);
});

test('a canvas that gets finished pictures is not told as one on which nothing is drawn', async () => {
  const { all, unseen } = await look('handed-over.html');
  assert.match(all, /a canvas filled from elsewhere/);
  assert.doesNotMatch(all, /No shader program|clearly different/);
  assert.match(unseen, /gets finished pictures from elsewhere\. They were filmed, but not measured\./);
});

test('values that reach the card in a way that is not read are told as missing', async () => {
  const [copy, clear, storage, many] = await Promise.all(['gpu-copy', 'gpu-clear', 'gpu-storage', 'many-tiles'].map((n) => look(`${n}.html`)));
  for (const { all } of [copy, clear]) assert.doesNotMatch(all, /Settings seen/);
  for (const { unseen } of [copy, clear, storage]) assert.match(unseen, /in buffers that this tool could not read/);
  assert.match(many.unseen, /only the values of the first 200 draws of a program/);
});

test('a router that takes over what it may not is held as well', async () => {
  const { r, unseen } = await look('badrouter.html');
  assert.deepEqual(r.lost, []);
  assert.match(unseen, /In the visit with the mouse the page wanted to go on/);
});

test('a page that sends us on before it has arrived itself is followed too', async () => {
  const early = (words, wait) => (req, res) => {
    if (req.url !== '/early.html') return false;
    res.writeHead(200, { 'content-type': 'text/html' });
    res.write(`<!doctype html><title>Early</title>${words}${' '.repeat(2000)}`);
    setTimeout(() => res.end('<p>late'), wait);
    return true;
  };
  for (const words of ['<script>location.replace("/raw-disc.html")</script>', '<script>setTimeout(() => { location.href = "/raw-disc.html"; }, 0); location.href = "/raw-disc.html?1";</script>', '<meta http-equiv="refresh" content="0;url=/raw-disc.html">']) {
    const web = await between(pages, early(words, 3000));
    try {
      const r = await record(`${web.url}/early.html`, folder());
      assert.deepEqual([r.target.kind, r.lost], ['webgl', []], words);
    } finally { web.close(); }
  }
});
