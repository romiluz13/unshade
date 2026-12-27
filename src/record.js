import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { analyse } from './analyse.js';
import { openBrowser } from './browser.js';
import { darkroom } from './darkroom.js';
import { Trouble } from './trouble.js';

export const VIEW = { width: 1280, height: 800 };
export const WINDOW = 3000;
const SETTLE = 6000;
const PROBE = 600;
const SCREENS = 10;
const GIVE_UP_HERE = 10000;
const MOUSE = [[0.5, 0.5], [0.2, 0.3], [0.35, 0.5], [0.5, 0.5], [0.65, 0.6], [0.8, 0.5], [0.6, 0.35]];
const IDLE = 2500;
const SILENCE = 6000;
const ENTER = ['enter', 'enter site', 'enter experience', 'start', 'start experience', 'begin', 'explore', 'launch experience', 'click to enter'];
const SMALLEST = 0.03 * VIEW.width * VIEW.height; // a canvas or frame below this is an ornament
const LIMIT = { load: 45000, wait: 45000, realWait: 20000, pass: 150000, scripts: 40e6, asset: 60e6, trace: 200e6 };

const source = (name) => readFileSync(new URL(`./page/${name}`, import.meta.url), 'utf8').trim().replace(/;$/, '');
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const between = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
const mouseAt = (ms) => {
  const k = Math.min(MOUSE.length - 1.0001, Math.max(0, (ms - 200) / 400)), i = Math.floor(k), f = k - i;
  return [0, 1].map((a) => MOUSE[i][a] + (MOUSE[i + 1][a] - MOUSE[i][a]) * f);
};

// One visit to the page. The page's own clock stands still unless we move it, so every visit goes through the same moments.
async function visit(browser, url, { virtual, collect, allow, limit }) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport(VIEW);
  // The motion is what is studied, so a computer set to show less of it must not pass that on to the site.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
  const client = await page.createCDPSession();
  await client.send('Emulation.setFocusEmulationEnabled', { enabled: true });
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  const open = new Set();
  let lastBusy = Date.now(), arrived = Date.now();
  for (const e of ['requestWillBeSent', 'dataReceived', 'loadingFinished', 'loadingFailed']) client.on(`Network.${e}`, () => { arrived = Date.now(); });
  await client.send('Network.enable');
  const got = { scripts: [], assets: [], addresses: new Set(), bytes: 0, left: 0, jobs: [], blocked: [], errors: [] };
  const wrong = (text) => { if (got.errors.length < 10) got.errors.push(String(text).replace(/https?:\/\/127\.0\.0\.1:\d+/g, '').slice(0, 600)); };
  page.on('pageerror', (e) => wrong(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.location().url ?? '')) wrong(m.text()); });
  if (allow) {
    await page.setRequestInterception(true);
    page.on('request', (r) => (allow(r.url()) ? r.continue() : (got.blocked.push(r.url()), r.abort())));
    // Ways out that are not requests. The browser itself has no way out either; this is so that it gets told.
    client.on('Network.webSocketCreated', (e) => got.blocked.push(e.url));
    await page.exposeFunction('__unshadeWayOut', (name) => { got.blocked.push(name); });
    await page.evaluateOnNewDocument(() => {
      for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport']) if (window[name]) window[name] = function () { window.__unshadeWayOut(name); throw new Error(`${name} is not allowed here`); };
    });
  }
  page.on('request', (r) => { if (!/^(data|blob):/.test(r.url())) { open.add(r); lastBusy = Date.now(); } });
  const done = (r) => { if (open.delete(r)) lastBusy = Date.now(); };
  page.on('requestfailed', done);
  page.on('requestfinished', (r) => {
    done(r);
    if (!collect || !/^https?:/.test(r.url())) return;
    got.addresses.add(r.url());
    got.jobs.push((async () => {
      const type = r.resourceType(), answer = r.response();
      if (['stylesheet', 'font', 'ping', 'preflight'].includes(type) || !answer.ok() || /favicon/.test(r.url())) return;
      const keep = (code) => { if ((got.bytes += code.length) <= limit.scripts) got.scripts.push(code); else got.left++; };
      let body;
      try { body = await answer.buffer(); } catch { if (type === 'script') got.left++; return; }
      if (!body.length) return;
      if (type === 'script') keep(body);
      else if (type === 'document') {
        for (const [, how, code] of body.toString('utf8').matchAll(/<script\b([^>]*)>([^]*?)<\/script/gi)) if (code.trim() && !/\bsrc\s*=|json|importmap/i.test(how)) keep(Buffer.from(code));
      } else if (body.length <= limit.asset) {
        got.assets.push({ kind: type === 'image' ? 'picture' : type === 'media' ? 'video or sound' : 'data', bytes: body.length, sha256: createHash('sha256').update(body).digest('hex') });
      }
    })().catch(() => {}));
  });
  await page.evaluateOnNewDocument(`(${source('clock.js')})(${JSON.stringify({ virtual, seed: 7, rafHz: 60, freezeAtStart: virtual, date: virtual ? 1767225600000 : undefined })});`);
  const inFrame = `(() => { let p = '', w = self; while (w !== w.parent) { let i = 0; while (i < w.parent.length && w.parent[i] !== w) i++; p = 'f' + i + '.' + p; w = w.parent; } return p; })()`;
  await page.evaluateOnNewDocument(`(${source('gl-hooks.js')})({ ...${JSON.stringify({ paused: true, sceneJson: false, snapshotCanvases: false, maxFrames: 600 })}, idPrefix: ${inFrame} });`);
  await page.evaluateOnNewDocument(source('webgpu.js'));
  await page.evaluateOnNewDocument(source('helper.js'));

  // Work that did not end while we waited for it, such as a picture that never arrives, is not waited for again.
  let stuck = 0;
  const working = async () => (await everywhere((f) => f.evaluate(() => window.__unshade.working()))).reduce((a, b) => a + (b ?? 0), 0);
  const quiet = async () => {
    const until = Date.now() + 2500;
    while (Date.now() < until) {
      const under = virtual ? await working() : 0;
      stuck = Math.min(stuck, under);
      if (virtual && (under > stuck || (await everywhere((f) => f.evaluate(() => window.__mcClock.busy()))).some(Boolean))) lastBusy = Date.now();
      else if (!open.size && Date.now() - lastBusy > 40) return;
      await sleep(10);
    }
    open.clear();
    if (virtual) stuck = await working();
  };
  // A frame of the same site is read like the page itself. One from another site is only counted.
  const siteOf = (u) => { const h = u.hostname; return /^[\d.]+$|^\[/.test(h) ? h : h.split('.').slice(-2).join('.'); };
  const ours = (frame) => {
    const u = new URL(frame.url() || 'about:blank');
    return u.protocol === 'about:' || u.protocol === 'blob:' || u.protocol === 'data:' || siteOf(u) === siteOf(new URL(page.url()));
  };
  const frames = () => [page.mainFrame(), ...page.frames().filter((f) => f !== page.mainFrame() && !f.detached && ours(f))];
  // Where a frame sits on the screen, or null when it is not shown.
  const place = async (frame) => (frame === page.mainFrame() ? { x: 0, y: 0, ...VIEW } : (await frame.frameElement())?.boundingBox());
  const everywhere = (ask) => Promise.all(frames().map((f) => (f === page.mainFrame() ? following(() => ask(f)) : ask(f).catch(() => null))));
  // A page may take us to its next page at any moment. Then we wait for that one and ask again. It has a clock of its own, which starts again.
  const following = async (ask) => {
    for (let tries = 0; ; tries++) {
      try { return await ask(); } catch (e) {
        if (tries > 4 || !/context was destroyed|cannot find context|navigat|detached/i.test(e.message)) throw e;
        const until = Date.now() + limit.load;
        while (!(await page.evaluate(() => document.readyState === 'complete' && !!window.__unshade).catch(() => false))) {
          if (Date.now() > until) throw new Trouble('timed-out', 'It went on to another page, which did not finish loading.');
          await sleep(50);
        }
        if (guarded) await page.evaluate(() => window.__unshade.stay());
      }
    }
  };
  let guarded = false;
  const prefix = (frame) => {
    const chain = [];
    for (let f = frame; f.parentFrame(); f = f.parentFrame()) chain.unshift(`f${f.parentFrame().childFrames().indexOf(f)}.`);
    return chain.join('');
  };
  let now = 0, asked = 0;
  page.on('request', () => { asked = now; });
  const v = {
    page, got, virtual, limit, screens: 1,
    ask: (...a) => following(() => page.evaluate(...a)),
    guard: () => { guarded = true; return v.ask(() => window.__unshade.stay()); },
    hold: () => everywhere((f) => f.evaluate(() => window.__unshade.hold())),
    now: () => now,
    idle: () => now - asked,
    async to(ms) {
      if (ms <= now) return;
      if (virtual) await everywhere((f) => f.evaluate((d) => (window.__unshade.locked() ? null : window.__mcClock.advance(d)), ms - now));
      else await sleep(ms - now);
      now = ms;
    },
    // Small steps, so that whatever the page downloads arrives at the same moment of its own time on every visit.
    async step(ms) { while (now < ms) { await v.to(Math.min(ms, now + 100)); if (virtual) await quiet(); } },
    async canvases() {
      const scroll = await v.ask(() => Math.round(scrollY));
      const lists = await everywhere(async (f) => {
        const list = await f.evaluate(() => window.__unshade.canvases());
        if (f === page.mainFrame()) return list;
        const box = await place(f);
        if (!box) return [];
        const onScreen = (c) => {
          const x = Math.max(0, box.x, box.x + c.seen.x), y = Math.max(0, box.y, box.y + c.seen.y);
          return { x, y, width: Math.max(0, Math.min(VIEW.width, box.x + box.width, box.x + c.seen.x + c.seen.width) - x), height: Math.max(0, Math.min(VIEW.height, box.y + box.height, box.y + c.seen.y + c.seen.height) - y) };
        };
        return list.map((c) => ({ ...c, seen: onScreen(c), top: Math.round(c.top + box.y + scroll), left: Math.round(c.left + box.x) }));
      });
      return lists.flatMap((l) => l ?? []);
    },
    // The frame a canvas belongs to, going by the start of its id.
    frameOf: (id) => frames().find((f) => prefix(f) === id.slice(0, id.lastIndexOf('.') + 1)),
    // Hides everything but one canvas, and says where on the screen it is.
    async only(id) {
      const frame = v.frameOf(id);
      if (!frame) return null;
      for (let f = frame; f.parentFrame(); f = f.parentFrame()) {
        await f.parentFrame().evaluate(() => window.__unshade.only(null));
        await (await f.frameElement()).evaluate((el) => el.setAttribute('data-unshade', ''));
      }
      const clip = await frame.evaluate((i) => window.__unshade.only(i), id);
      const box = clip && await place(frame);
      return box ? { ...clip, x: clip.x + box.x, y: clip.y + box.y } : null;
    },
    place,
    // What is on the page besides canvases that draw, in every frame that can be read, and how many frames cannot.
    async seen() {
      const sum = { video: 0, css3d: 0, svg: 0, silentCanvas: 0, worker: 0, foreign: 0 };
      for (const one of await everywhere((f) => f.evaluate((least) => window.__unshade.seen(least), SMALLEST))) for (const [k, n] of Object.entries(one ?? {})) sum[k] += n;
      for (const f of frames()) for (const child of f.childFrames()) {
        if (ours(child)) continue;
        const box = await place(child).catch(() => null);
        if (box && box.width * box.height >= SMALLEST) sum.foreign++;
      }
      return sum;
    },
    // Where the page ends up, after the browser has had real frames to notice what is now in view.
    async scrollTo(y) {
      const at = await v.ask((to) => { scrollTo({ top: to, behavior: 'instant' }); return Math.round(scrollY); }, y);
      await v.rendered();
      return at;
    },
    rendered: () => (virtual ? page.evaluate(() => window.__mcClock.rendered()) : sleep(100)),
    async shot(clip, type = 'jpeg') {
      const [x, y] = await page.evaluate(() => [scrollX, scrollY]);
      return page.screenshot({ clip: { ...clip, x: clip.x + x, y: clip.y + y }, type, quality: type === 'jpeg' ? 88 : undefined, captureBeyondViewport: false, encoding: 'binary' });
    },
    close: () => context.close(),
  };
  try {
    const until = Date.now() + limit.load;
    const answer = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: limit.load }).catch((e) => { if (e.name !== 'TimeoutError') throw e; return 'slow'; });
    if (answer === 'slow' && page.url() === 'about:blank') throw new Trouble('timed-out', `It did not answer within ${Math.round(limit.load / 1000)} seconds.`);
    if (answer !== 'slow' && answer && answer.status() >= 400) {
      const wall = await page.evaluate(() => window.__unshade.wall()).catch(() => null);
      const refused = [401, 403, 407, 429, 451].includes(answer.status());
      throw new Trouble(wall || refused ? 'blocked' : 'did-not-load', wall ? WALLS[wall] : `It answered with ${answer.status()}.`);
    }
    // Then everything it asked for, unless nothing at all has arrived for a while: one picture may never come.
    while (Date.now() < until && Date.now() - arrived < SILENCE && !(await page.evaluate(() => document.readyState === 'complete').catch(() => false))) await sleep(50);
    await quiet();
  } catch (e) {
    await v.close();
    throw e instanceof Trouble ? e : new Trouble('did-not-load', e.message.split('\n')[0]);
  }
  return v;
}

const UNREAD = [['worker', 'worker canvas'], ['foreign', 'frame from another site']];
const notSeenIn = (seen) => [...UNREAD.map(([k, what]) => ({ what, count: seen[k] })), { what: 'canvas that never drew', count: seen.silentCanvas }].filter((x) => x.count);

const WALLS = { human: 'It wants proof that a person is looking.', login: 'It asks for a login.' };

async function nothing(v, detail, press) {
  const seen = await v.seen();
  const wall = await v.page.evaluate(() => window.__unshade.wall()).catch(() => null);
  const pressed = press && (press.left ? `The button "${press.text}" was pressed, but it led to another site, so the press was undone.` : `The button "${press.text}" was pressed, but nothing drew after it.`);
  const why = [
    pressed,
    seen.worker && 'A canvas is drawn in a worker, which this tool cannot read.',
    seen.foreign && 'Part of the page is a frame from another site, which this tool cannot read.',
    seen.video && 'There is a video, which is not 3D that can be read.',
    seen.css3d && 'There is 3D made with CSS, not drawn on a canvas.',
    seen.svg && 'There is a drawing made with SVG, not drawn on a canvas.',
    seen.silentCanvas && 'There is a canvas, but it never drew.',
  ].filter(Boolean).join(' ');
  const far = !detail && v.screens > 1 ? ` We looked ${v.screens} screens down the page.` : '';
  const { video, css3d, svg, silentCanvas } = seen;
  const kind = wall ? 'blocked' : !detail && (seen.worker || seen.foreign) ? 'not-readable' : 'no-3d';
  const trouble = new Trouble(kind, wall ? WALLS[wall] : (detail ?? why + far).trim());
  if (pressed && kind === 'no-3d') trouble.next = 'If another button starts the effect, name that one with --click "its text". This tool presses one button only, and no keys.';
  else if (detail && kind === 'no-3d') trouble.next = 'Run it again. If it ends the same way, try another canvas or another page.';
  return Object.assign(trouble, { found: { video, css3d, svg, silentCanvas }, notSeen: notSeenIn(seen) });
}

const area = (c) => c.seen.width * c.seen.height;
const usable = (list) => list.filter((c) => c.drawn > 0 && area(c) >= SMALLEST);

const solid = (list) => usable(list).filter((c) => c.kind !== '2d');

// Goes down one screen at a time. Returns the first canvas with 3D that draws, with the page scrolled to it.
async function lookDown(v, nothingHere) {
  let screens = 1, wheeled = 0;
  const told = (answer) => { v.screens = Math.max(v.screens, answer.screens); return answer; };
  const found = new Map();
  const look = async () => {
    screens++;
    await v.step(v.now() + 600);
    const stayed = wheeled && !(await v.ask(() => scrollY)) ? wheeled : 0; // a page that moves itself
    for (const c of solid(await v.canvases())) if (!found.has(c.id)) found.set(c.id, { ...c, top: c.top + stayed });
  };
  for (let n = 1, at = 0; n <= SCREENS; n++) {
    const next = await v.scrollTo(n * VIEW.height);
    if (next <= at) break;
    at = next;
    await look();
  }
  // Some pages move themselves when the wheel turns and never really scroll.
  if (!found.size && nothingHere && v.virtual) {
    await v.scrollTo(0);
    screens = 1;
    await v.page.mouse.move(VIEW.width / 2, VIEW.height / 2);
    while (wheeled < SCREENS * VIEW.height && !found.size) {
      // A page that shows no new frames may never answer a wheel event.
      await Promise.race([v.page.mouse.wheel({ deltaY: VIEW.height }).catch(() => {}), sleep(300)]);
      wheeled += VIEW.height;
      await v.rendered();
      await look();
    }
  }
  const first = [...found.values()].sort((a, b) => a.top - b.top)[0];
  if (wheeled) return told({ screens, down: first ? wheeled : 0, first });
  // A canvas that stays on the screen and only began while we were looking is not further down.
  await v.scrollTo(0);
  if (first && usable((await v.canvases()).filter((c) => c.id === first.id)).length) return told({ screens: 1, down: 0 });
  const down = await v.scrollTo(first ? Math.max(0, first.top - Math.max(0, (VIEW.height - first.height) / 2)) : 0);
  return told({ screens, down, first });
}

// The moment the page is really showing something: loading is over, and a canvas with 3D on it draws if there is one.
// Every visit comes this way, so it arrives at the same moment of the page's own time.
async function arrive(v, { wait = v.virtual ? v.limit.wait : v.limit.realWait, look = true, words } = {}) {
  const real = Date.now() + 75000;
  let drew = null, looked = null, pressed = null, from = null;
  const here = (t) => ({ t, screens: 1, down: 0, ...looked });
  // Pressed at most once, and only when loading is over. It is looked for on whole half seconds of the page's time.
  const press = async (t) => {
    if (!words || pressed || t % 500 || (v.idle() < 500 && t < 15000)) return false;
    const hit = await v.ask((w) => window.__unshade.button(w), words.map((w) => w.toLowerCase()));
    if (!hit) return false;
    pressed = words.find((w) => w.toLowerCase() === hit.text);
    from = new URL(v.page.url()).origin;
    wait = Math.max(wait, t + 15000); // what begins with the press gets time to begin
    await v.guard();
    await v.page.mouse.click(hit.x, hit.y);
    return true;
  };
  const reach = async () => {
    for (let t = 0; t <= wait && Date.now() < real; t = Math.max(t, v.now()) + 100) {
      await v.step(t);
      if (await press(t)) { drew = null; continue; }
      const all = await v.canvases();
      const settled = v.idle() >= IDLE;
      let ready = false;
      if (usable(all).length) {
        drew ??= t;
        const deep = all.filter((c) => c.kind !== '2d' && area(c) >= SMALLEST);
        ready = settled && (!deep.length || usable(deep).length > 0);
      }
      const waited = !drew && settled && t >= GIVE_UP_HERE && await v.ask(() => document.documentElement.scrollHeight > 1.2 * innerHeight);
      if (look && !looked && !solid(all).length && (ready || waited)) {
        looked = await lookDown(v, !usable(all).length);
        if (looked.first) return here(v.now());
      }
      if (ready) return here(v.now());
    }
    if (drew !== null) return here(v.now());
    if (look) {
      looked = await lookDown(v, true);
      if (looked.first) return here(v.now());
    }
    return null;
  };
  // Blocked by the page's own guard, or gone there all the same.
  const outcome = async () => pressed && { text: pressed, left: new URL(v.page.url()).origin !== from || !!(await v.ask(() => window.__unshade.left?.())) };
  const found = await reach();
  if (!found) { v.pressed = await outcome(); return null; }
  // The button may fade in after the drawing has begun.
  for (let t = v.now() + 100; words && !pressed && t <= found.t + SETTLE; t += 100) {
    await v.step(t);
    if (await press(t)) found.t = v.now();
  }
  if (words) await v.step(found.t + SETTLE);
  v.pressed = await outcome();
  return { ...found, pressed: v.pressed };
}

// The canvas whose picture changes most while nobody touches the page; size breaks a tie.
async function pickTarget(v, room, start, wanted, first) {
  const all = await v.canvases();
  if (wanted > all.length) throw new Trouble('not-there', all.length === 1 ? 'There is 1 canvas on it.' : `There are ${all.length} canvases on it.`);
  const list = wanted ? [all[wanted - 1]] : first ? all.filter((c) => c.id === first.id) : usable(all).sort((a, b) => area(b) - area(a)).slice(0, 6);
  if (!list.length) throw await nothing(v, v.pressed && `The button "${v.pressed.text}" was pressed, and what drew then was gone before it could be filmed.`);
  if (list.length > 1) {
    const look = async () => { const out = []; for (const c of list) { const clip = await v.only(c.id); out.push([clip, await v.shot(clip, 'png')]); } return out; };
    const first = await look();
    await v.step(start - 100);
    const second = await look();
    for (const [i, c] of list.entries()) {
      const same = ['x', 'y', 'width', 'height'].every((k) => first[i][0][k] === second[i][0][k]);
      c.changed = Math.round((same ? await room.change(first[i][1], second[i][1]) : 1) * area(c));
    }
    list.sort((a, b) => b.changed - a.changed || area(b) - area(a));
  }
  return { all, target: list[0] };
}

const above = (frame) => (frame ? [frame, ...above(frame.parentFrame())] : []);
async function run(v, kind, target, start) {
  await v.step(start);
  let clip = await v.only(target);
  if (clip && !clip.width) { // chosen by number, and not on the screen the page is at
    await v.scrollTo((await v.canvases()).find((c) => c.id === target).top);
    clip = await v.only(target);
  }
  if (!clip?.width) throw await nothing(v, 'The canvas was gone on a second visit.');
  const frame = v.frameOf(target);
  const inside = await v.place(frame);
  await v.hold();
  await frame.evaluate(() => window.__mcgl.begin());
  // Every frame has a clock of its own, which started when the frame did.
  const begun = await frame.evaluate(() => performance.now());
  const film = [];
  const acts = [];
  const shootAt = kind === 'mouse' ? between(600, 2600, 400) : between(0, 2500, 500);
  for (const t of shootAt) acts.push([t, async () => film.push(await v.shot(kind === 'scroll' ? { x: 0, y: 0, ...VIEW } : clip))]);
  let held = false;
  // Some effects answer only to dragging. The button goes down on the bare canvas only and never comes up, so nothing is clicked.
  const hold = async () => {
    held = await v.page.evaluate((x, y) => {
      let el = document.elementFromPoint(x, y);
      while (el?.shadowRoot?.elementFromPoint(x, y) && el.shadowRoot.elementFromPoint(x, y) !== el) el = el.shadowRoot.elementFromPoint(x, y);
      return !!el?.hasAttribute('data-unshade') && !el.closest('a,button');
    }, ...[0, 1].map((i) => [clip.x, clip.y][i] + [clip.width, clip.height][i] * mouseAt(1400)[i]));
    if (held) await v.page.mouse.down();
  };
  const move = (x, y) => v.page.mouse.move(clip.x + clip.width * x, clip.y + clip.height * y);
  if (kind === 'mouse') for (const t of between(200, 2600, 50)) acts.push([t - 1, () => move(...mouseAt(t))]);
  if (kind === 'mouse') acts.push([1399.5, hold]);
  if (kind === 'scroll') for (const t of between(200, 2600, 100)) acts.push([t - 1, () => v.page.mouse.wheel({ deltaY: 100 })]);
  for (const [t, act] of acts.sort((a, b) => a[0] - b[0])) { await v.to(start + t); await act(); }
  await v.to(start + WINDOW);
  const trace = await frame.evaluate((max) => {
    window.__mcgl.end();
    const text = JSON.stringify(window.__mcgl.export());
    return text.length > max ? null : text;
  }, v.limit.trace);
  if (!trace) throw new Trouble('timed-out', 'It draws more than this tool can record.');
  const quick = [];
  if (kind === 'mouse') {
    for (let i = 0; i < 8; i++) {
      await move(0.6 - 0.05 * i, 0.35 + 0.035 * i);
      await v.to(start + WINDOW + 100 * (i + 1));
      quick.push(await v.shot(clip));
    }
  }
  if (!await frame.evaluate(() => window.__unshadeHeld)) throw new Trouble('timed-out', 'The page went on to another one while it was filmed.');
  return { film, quick, trace: { ...JSON.parse(trace), start: begun }, clip, held, leaves: (await Promise.all(above(frame).map((f) => f.evaluate(() => window.__unshade.wouldLeave())))).some(Boolean) };
}

async function limited(ms, task) {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new Trouble('timed-out')), ms); });
  try { return await Promise.race([task, late]); } finally { clearTimeout(timer); }
}

// Waits for a task, but no longer than that.
async function atMost(ms, task) {
  let timer;
  try { return await Promise.race([task, new Promise((ok) => { timer = setTimeout(ok, ms); })]); } finally { clearTimeout(timer); }
}

export async function record(url, out, { canvas, click, allow, own = false, tell = () => {}, virtual = true, secondTry = false, limits } = {}) {
  const chrome = await openBrowser({ only: own ? url : undefined });
  try {
    const room = await darkroom(chrome.browser);
    const limit = { ...LIMIT, ...limits };
    const options = { virtual, allow, limit };
    tell('Opening the page and waiting for it to draw');
    let words = own ? null : click ? [click.replace(/\s+/g, ' ').trim()] : ENTER;
    let left = null;
    const see = () => limited(limit.pass, (async () => {
      const v = await visit(chrome.browser, url, { ...options, collect: true });
      const arrived = await arrive(v, own ? { wait: 8000, look: false } : { words });
      // Undone: the whole visit is thrown away and made again without the press.
      if (v.pressed?.left) {
        await v.close();
        left = v.pressed;
        words = null;
        return see();
      }
      if (click && !v.pressed && !left) { await v.close(); throw new Trouble('not-there', `No button on it says "${words[0]}".`); }
      if (!arrived) {
        const trouble = Object.assign(await nothing(v, undefined, v.pressed ?? left), { errors: v.got.errors, blocked: v.got.blocked });
        await v.close();
        return { trouble };
      }
      const drew = arrived.t;
      const start = drew + SETTLE + PROBE;
      await v.step(drew + SETTLE);
      const whole = own ? await v.page.screenshot({ type: 'jpeg', quality: 88, captureBeyondViewport: false }) : null;
      const { all, target } = await pickTarget(v, room, start, canvas, arrived.first);
      const title = (await v.page.title()).slice(0, 120);
      const rest = await run(v, 'rest', target.id, start);
      await atMost(8000, Promise.all(v.got.jobs));
      const seen = await v.seen();
      await v.close();
      return { all, target, whole, drew, title, rest, seen, got: v.got, down: arrived.down, screens: arrived.screens, pressed: arrived.pressed };
    })());
    const first = await see();
    if (first.trouble) {
      const { found, notSeen, kind } = first.trouble;
      // Another try is made only if something might still draw.
      const anotherTryMayDraw = !own && kind !== 'blocked' && !(!found.silentCanvas && (found.video || found.css3d || notSeen.length));
      if (!virtual || !anotherTryMayDraw) throw first.trouble;
      await chrome.close();
      // One visit can fail for a reason that does not come back, and real time cannot tell what the mouse or scrolling does.
      // So our clock gets a second Chrome before real time does.
      return await record(url, out, { canvas, click, allow, tell, limits, secondTry: true, virtual: !secondTry });
    }
    tell('Watching it again: untouched, with the mouse, and while scrolling');
    const again = (kind, more = 2) => limited(limit.pass, (async () => {
      const v = await visit(chrome.browser, url, options);
      const drew = (await arrive(v, own ? { look: false } : { words }))?.t;
      if (drew === undefined) throw await nothing(v, 'It drew on the first visit only.');
      if (virtual && drew !== first.drew && more) { await v.close(); return again(kind, more - 1); }
      const r = await run(v, kind, first.target.id, drew + SETTLE + PROBE);
      await v.close();
      return r;
    })());
    // A later visit that fails is made once more: without the second untouched one, nothing can be said about the mouse or scrolling.
    // Not one that ran out of time, and not in a rebuild, where failing now and then is itself the fault.
    // One that fails again costs only what it would have told. In its place stands the first one, which blames nothing.
    const lost = [];
    const retried = (visit) => visit().catch((e) => { if (own || e.kind === 'timed-out') throw e; return visit(); });
    const orLost = (name, visit) => retried(visit).catch((e) => {
      if (own || !chrome.browser.connected) throw e;
      lost.push(name);
      return { trace: structuredClone(first.rest.trace), film: [], quick: [], held: false };
    });
    const [rest2, mouse, scroll] = await Promise.all([orLost('rest2', () => again('rest')), orLost('mouse', () => again('mouse')), orLost('scroll', () => again('scroll'))]);

    for (const d of ['film', 'shaders', 'scripts']) mkdirSync(path.join(out, d), { recursive: true });
    const save = (name, list) => list.map((b, i) => { const f = `film/${name}-${String(i + 1).padStart(2, '0')}.jpg`; writeFileSync(path.join(out, f), b); return f; });
    const film = { rest: save('rest', first.rest.film), mouse: save('mouse', mouse.film), quick: save('quick', mouse.quick), scroll: save('scroll', scroll.film), sheet: 'film/sheet.jpg', quickSheet: mouse.quick.length ? 'film/sheet-quick.jpg' : null, scrollSheet: scroll.film.length ? 'film/sheet-scroll.jpg' : null };
    if (first.whole) writeFileSync(path.join(out, film.page = 'film/page.jpg'), first.whole);
    writeFileSync(path.join(out, film.sheet), await room.sheet([...first.rest.film, ...mouse.film], 3, 640));
    if (film.quickSheet) writeFileSync(path.join(out, film.quickSheet), await room.sheet(mouse.quick, 4, 480));
    if (film.scrollSheet) writeFileSync(path.join(out, film.scrollSheet), await room.sheet(scroll.film, 3, 640));
    first.got.scripts.forEach((b, i) => writeFileSync(path.join(out, 'scripts', `${i + 1}.js`), b));

    const dropped = Math.max(0, ...[first.rest, rest2, mouse, scroll].flatMap((x) => x.trace.frameData.map((f) => f.more ?? 0)));
    const notSeen = [...notSeenIn(first.seen), ...(dropped ? [{ what: 'too much to record', count: dropped }] : [])];
    const { shaders, ...facts } = analyse({ target: first.target, traces: { rest: first.rest.trace, rest2: rest2.trace, mouse: mouse.trace, scroll: scroll.trace }, virtual: virtual && !lost.includes('rest2') });
    for (const [file, text] of Object.entries(shaders)) writeFileSync(path.join(out, file), text);
    const starts = { rest: first.rest.trace.start, rest2: rest2.trace.start, mouse: mouse.trace.start, scroll: scroll.trace.start };
    const result = {
      address: url, title: first.title, clock: virtual ? 'virtual' : 'real', starts, view: VIEW,
      canvases: first.all, target: { ...first.target, shown: first.rest.clip }, down: first.down, screens: first.screens, pressed: left ?? first.pressed, notSeen, lost, leaves: Object.entries({ rest: first.rest, mouse, scroll }).filter(([, r]) => r.leaves).map(([k]) => k), ...facts, film,
      scriptsLeftOut: first.got.left, assets: first.got.assets, addresses: [...first.got.addresses], blocked: first.got.blocked, errors: first.got.errors, dragged: mouse.held,
    };
    writeFileSync(path.join(out, 'recording.json'), JSON.stringify(result, null, 1));
    return result;
  } catch (e) {
    if (!(e instanceof Trouble) && !chrome.browser.connected) throw new Trouble('chrome-stopped');
    throw e;
  } finally {
    await chrome.close();
  }
}
