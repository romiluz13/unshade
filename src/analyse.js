import { createHash } from 'node:crypto';

// In every visit nothing is touched for the first 190 ms (counted in tenths), so a difference by then has another cause.
const UNTOUCHED = 1900;
const VISITS = ['rest', 'rest2', 'mouse', 'scroll'];
const PICTURE = /sampler|^texture/i;
const DRAWS = 200, LONG = 64;

const plain = (s, max = 40) => String(s ?? '').replace(/[^\w .-]+/g, ' ').trim().slice(0, max);
const round = (v) => (typeof v === 'number' ? +v.toPrecision(5) : v);
const finite = (v) => (Number.isFinite(v) ? v : null);
const count = (v) => (Number.isFinite(v) && v >= 0 ? v : 0);
const word = (v, rule, other) => (typeof v === 'string' && rule.test(v) ? v : other);
const NAME = /^[A-Za-z_][\w.[\]]{0,80}$/, TYPE = /^\w[\w<>,]{0,40}$/, KIND = /^\w{1,32}$/, VERSION = /^[\w.-]{1,24}$/;
const STATE = /^(blend|no-blend|depth|cull|no-depth-write|compute|workgroups|ZERO|ONE|(ONE_MINUS_)?(SRC|DST|CONSTANT)1?(_COLOR|_ALPHA)?|SRC_ALPHA_SATURATED?|ADD|SUB(TRACT)?|REV(ERSE)?_SUB(TRACT)?|MIN|MAX|\d+(x\d+)*)$/;
const state = (v) => (typeof v === 'string' ? v.split(' ').filter((w) => w.replace(/,$/, '').split(',').every((x) => STATE.test(x))).join(' ') : '');

// The page shares a room with the recorder and could answer in its place. So numbers must be numbers and names must look like names.
function believe(trace) {
  for (const p of trace.programs) {
    Object.assign(p, {
      vs: String(p.vs ?? ''), fs: String(p.fs ?? ''), maxCount: count(p.maxCount), maxInstances: count(p.maxInstances) || undefined, blocks: count(p.blocks), state: state(p.state),
      kind: word(p.kind, KIND), modes: (p.modes ?? []).filter((m) => /^[A-Z_]{3,16}$|^[a-z]+-(list|strip)$/.test(m)),
      uniforms: (p.uniforms ?? []).filter((u) => NAME.test(u.name)).map((u) => ({ name: u.name, type: word(String(u.type ?? '').replace(/\s+/g, ''), TYPE, 'unknown'), size: count(u.size) || 1 })),
      attributes: (p.attributes ?? []).filter((a) => NAME.test(a.name)).map((a) => ({ name: a.name, type: word(String(a.type).replace(/\s+/g, ''), TYPE, 'unknown') })),
    });
  }
  for (const f of trace.frameData) {
    f.more = count(f.more);
    for (const d of f.d) d.st = state(d.st);
    for (const values of Object.values(f.u ?? {})) for (const [k, v] of Object.entries(values)) values[k] = [v].flat().slice(0, LONG).map(finite);
  }
  return trace;
}
const same = (list) => (list.length === 1 ? list[0] : list);
const hash = (p) => createHash('sha256').update(p.language === 'wgsl' ? `${p.kind} ${p.entry} ${p.variant}\n${p.code}` : `${p.vs}\n//\n${p.fs}`).digest('hex').slice(0, 12);

// Two programs made from the same source are one shader: the draws of the second come after those of the first.
const ordinal = (p, i) => `${p.twin}.${i}`;

const ours = (f, target) => (f.tr ?? []).filter((r) => r.engine === 'three' && (r.c === target || r.c === undefined));

// Turns the changes recorded per frame back into full values per frame: key -> [[time, value]].
function series(trace, only, alive) {
  const byId = new Map(trace.programs.map((p) => [p.id, p]));
  const out = new Map();
  const put = (key, t, v) => { let s = out.get(key); if (!s) out.set(key, (s = [])); s.push([t, v]); };
  const now = new Map(), scene = {}, odd = new Set();
  for (const f of trace.frameData) {
    const t = Math.round((f.t - trace.start) * 10);
    for (const [k, d] of Object.entries(f.u ?? {})) now.set(k, { ...now.get(k), ...d });
    for (const [pid, n] of Object.entries(f.pc ?? {})) {
      const p = byId.get(pid);
      if (!p || p.ctx !== only) continue;
      for (let i = 0; i < Math.min(n, DRAWS); i++) for (const [name, v] of Object.entries(now.get(`${pid}#${i}`) ?? {})) {
        // Infinite, or not a number: null by now, which would count as 0.
        if (v.includes(null)) odd.add(`${p.key}|${name}`);
        put(`${p.key}|${name}|${ordinal(p, i)}`, t, v);
      }
    }
    if (f.sg) Object.assign(scene, f.sg);
    if (ours(f, only).length) for (const [k, v] of Object.entries(scene)) if (alive.has(k) || !out.has(`scene|${k}`)) put(`scene|${k}`, t, [finite(v)]);
  }
  out.odd = odd;
  return out;
}

// The numbers of the scene that change at all, in any visit. The rest need to be kept only once.
function changing(traces, target) {
  const first = new Map(), alive = new Set();
  for (const t of traces) {
    const shown = new Set(t.frameData.flatMap((f) => ours(f, target).map((r) => `three:s${r.s}/`)));
    for (const f of t.frameData) for (const [k, v] of Object.entries(f.sg ?? {})) {
      if (k.includes('/mat:') || !shown.has(k.slice(0, k.indexOf('/') + 1))) continue;
      if (!first.has(k)) first.set(k, v); else if (first.get(k) !== v) alive.add(k);
    }
  }
  return { alive, first };
}

// How far two visits are apart at most, counted in steps that are too small to matter for that number.
const largest = (a, b, step) => {
  if (!a || !b) return 0;
  const at = new Map(b);
  let most = 0;
  for (const [t, v] of a) { const w = at.get(t); if (w) for (let i = 0; i < v.length; i++) most = Math.max(most, Math.abs(v[i] - (w[i] ?? 0)) / step[i]); }
  return most;
};
// Most moments of the visit have no counterpart in the untouched one, so they were not compared.
const rarelyTogether = (a, b) => { const at = new Set(a.map(([t]) => t)); return !!b && b.filter(([t]) => at.has(t)).length < b.length / 2; };
const varies = (points) => !!points?.some(([, v]) => String(v) !== String(points[0][1]));

// What moves one value: compare the untouched visits with each other, then with the mouse and the scroll visits.
function causes(key, all, virtual) {
  const { rest, rest2, mouse, scroll } = all;
  const base = rest.get(key);
  if (!base) return !virtual || rest2.has(key) || all.uncompared.some((k) => all[k].has(key)) ? ['not separated'] : ['mouse', 'scroll'].filter((k) => varies(all[k].get(key)));
  const first = base[0][1];
  const step = first.map((_, i) => 1e-6 + 1e-4 * base.reduce((m, [, v]) => Math.max(m, Math.abs(v[i])), 0));
  const moves = base.some(([, v]) => v.some((x, i) => Math.abs(x - first[i]) > step[i]));
  const noise = largest(base, rest2.get(key), step);
  // Two visits that nobody touched already differ. Then a difference with the mouse says nothing.
  if (virtual && noise > 1) for (const k of ['mouse', 'scroll']) all.unclear.add(k);
  if (virtual && noise > 1) return moves || ['rest2', 'mouse', 'scroll'].some((k) => varies(all[k].get(key))) ? ['not separated'] : [];
  const early = base.filter(([t]) => t < UNTOUCHED);
  const found = [];
  if (moves) found.push(virtual ? 'time' : 'not separated');
  if (virtual) {
    for (const [name, visit] of [['mouse', mouse], ['scroll', scroll]]) {
      if (moves && all.uncompared.includes(name)) continue;
      const far = largest(base, visit.get(key), step);
      if (far > 1 || rarelyTogether(base, visit.get(key))) all.unclear.add(name);
      if (far <= Math.max(noise, largest(early, visit.get(key), step)) * 1.5 + 1) continue;
      // The page used more or fewer random numbers in this visit, so what moves by itself may have got others.
      if (moves && all.dice.has(name)) all.unsure.add(name); else found.push(name);
    }
  }
  return found;
}

// How a value moves over the window: like a clock, there and back, or towards an end.
function shape(points) {
  const n = points.length;
  const width = points[0][1].length;
  let pick = 0, best = -1;
  for (let i = 0; i < width; i++) { const v = points.map((p) => p[1][i]); const r = Math.max(...v) - Math.min(...v); if (r > best) { best = r; pick = i; } }
  const t = points.map((p) => p[0] / 10000), v = points.map((p) => p[1][pick]);
  let turns = 0, sign = 0;
  for (let i = 1; i < n; i++) { const d = v[i] - v[i - 1]; if (Math.abs(d) < best * 0.002) continue; const s = Math.sign(d); if (sign && s !== sign) turns++; sign = s; }
  const mt = t.reduce((a, b) => a + b, 0) / n, mv = v.reduce((a, b) => a + b, 0) / n;
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < n; i++) { xy += (t[i] - mt) * (v[i] - mv); xx += (t[i] - mt) ** 2; yy += (v[i] - mv) ** 2; }
  if (turns === 0 && xx && yy && (xy * xy) / (xx * yy) > 0.995) return { pick, how: 'steady', perSecond: round(xy / xx) };
  return { pick, how: turns === 0 ? 'one way' : turns < 3 ? 'there and back' : 'back and forth' };
}

const bounds = (points) => {
  const cols = points[0][1].map((_, i) => points.map((p) => p[1][i]));
  return { min: same(cols.map((c) => round(Math.min(...c)))), max: same(cols.map((c) => round(Math.max(...c)))) };
};
// Of a long list only the number that moves most is shown.
const samples = (points, pick) => Array.from({ length: 7 }, (_, i) => { const v = points[Math.round((i * (points.length - 1)) / 6)][1]; return v.length > 16 ? round(v[pick]) : same(v.map(round)); });

const everyPoint = (key, all) => VISITS.flatMap((k) => all[k].get(key) ?? []);

function describe(key, all, virtual) {
  const found = causes(key, all, virtual);
  if (!found.length) return null;
  const points = (found.includes('time') || found.includes('not separated') ? all.rest.get(key) : found.includes('mouse') ? all.mouse.get(key) : all.scroll.get(key)) ?? all.mouse.get(key) ?? all.scroll.get(key) ?? all.rest2.get(key);
  const range = bounds(everyPoint(key, all));
  if (String(range.min) === String(range.max)) return null;
  const { pick, ...how } = shape(points);
  return { causes: found, ...(all.rest.has(key) ? {} : { only: ['mouse', 'scroll'].filter((k) => all[k].has(key)) }), ...range, ...how, over: samples(points, pick) };
}

const reach = (v) => { const a = [v.min].flat(), b = [v.max].flat(); return Math.max(...a.map((x, i) => Math.abs(b[i] - x))); };
const ends = (list, side, pick) => { const all = list.map((v) => [v[side]].flat()); return same(all[0].map((_, i) => pick(...all.map((v) => v[i] ?? 0)))); };
// One value of a shader over all its draws. The movement shown is that of the draw where it moves most.
function together(moved, of) {
  const { perSecond, ...most } = moved.reduce((a, b) => (reach(b) > reach(a) ? b : a));
  const alike = moved.every((m) => m.how === 'steady' && Math.abs(m.perSecond - perSecond) <= 0.02 * Math.abs(perSecond));
  const causes = [...new Set(moved.flatMap((m) => m.causes))];
  return { ...most, ...(alike ? { perSecond } : {}), min: ends(moved, 'min', Math.min), max: ends(moved, 'max', Math.max), causes: causes.includes('not separated') ? ['not separated'] : causes, draws: moved.length, of };
}

// Things that only swap places in the drawing order have the same values in every frame, in another order.
function onlySwapped(keys, all) {
  let first = null;
  for (const visit of VISITS) {
    const lists = keys.map((k) => all[visit].get(k)).filter(Boolean);
    for (let i = 0; i < (lists[0]?.length ?? 0); i++) {
      const now = lists.map((l) => String(l[i]?.[1])).sort().join(' ');
      if ((first ??= now) !== now) return false;
    }
  }
  return true;
}

// With a changing number of draws, the third draw of one frame need not be the third of the next. Values can then be followed only when all draws share them.
function unevenIn(traces, target) {
  const seen = new Map();
  for (const t of traces) {
    const byId = new Map(t.programs.filter((p) => p.ctx === target).map((p) => [p.id, p]));
    for (const f of t.frameData) {
      const now = new Map();
      for (const [id, n] of Object.entries(f.pc ?? {})) { const p = byId.get(id); if (p) now.set(p.key, `${now.get(p.key) ?? ''} ${p.twin}:${n}`); }
      for (const [key, counts] of now) { if (!seen.has(key)) seen.set(key, new Set()); seen.get(key).add(counts); }
    }
  }
  return new Set([...seen].filter(([, counts]) => counts.size > 1).map(([key]) => key));
}
function sharedByAll(keys, all) {
  const out = { uncompared: all.uncompared, dice: all.dice, unsure: all.unsure, unclear: all.unclear, apart: all.apart };
  for (const visit of VISITS) {
    const at = new Map();
    for (const k of keys) for (const [t, v] of all[visit].get(k) ?? []) { if (at.has(t) && String(at.get(t)) !== String(v)) return null; at.set(t, v); }
    out[visit] = new Map(at.size ? [['all', [...at].sort((a, b) => a[0] - b[0])]] : []);
  }
  return out;
}

// The same number in every frame of every visit.
const kept = (key, all) => { const [[, first], ...more] = everyPoint(key, all), is = String(first.map(round)); return more.every(([, v]) => String(v.map(round)) === is); };
const sameLength = (key, all) => { const [[, first], ...more] = everyPoint(key, all); return more.every(([, v]) => v.length === first.length); };

// The most draws in one frame of a visit.
function mostDraws(t, target) {
  const drawing = new Set(t.programs.filter((p) => p.ctx === target && p.kind !== 'compute').map((p) => p.id));
  return Math.max(0, ...t.frameData.map((f) => Object.entries(f.pc ?? {}).reduce((n, [id, k]) => n + (drawing.has(id) ? count(k) : 0), 0)));
}

function sceneFacts(trace, all, virtual, target) {
  const shown = new Set(trace.frameData.flatMap((f) => ours(f, target).map((r) => r.s)));
  if (!trace.three || !shown.size) return { camera: null, objects: [], objectCount: 0, moving: [], movingCount: 0, movingBy: {}, followed: null };
  const views = new Map();
  for (const f of trace.frameData) for (const r of ours(f, target)) if (r.cam) views.set(`${r.s}|${r.cam}`, r.type);
  const value = (k) => all.rest.get(`scene|${k}`)?.[0][1][0];
  const three = (k) => ['x', 'y', 'z'].map((c) => round(value(`${k}.${c}`)));
  const [main] = [...views].map(([k, type]) => {
    const [s, cam] = k.split('|');
    return { s: +s, cam, type, fov: value(`three:s${s}/cam:${cam}.fov`), objects: trace.three.scenes[s]?.objects ?? 0 };
  }).sort((a, b) => (b.fov ? 1 : 0) - (a.fov ? 1 : 0) || b.objects - a.objects);
  const camKey = main && `three:s${main.s}/cam:${main.cam}`;
  const camera = main ? { type: word(main.type, KIND, 'Camera'), fov: round(main.fov), position: three(`${camKey}.position`), rotation: three(`${camKey}.rotation`), near: round(value(`${camKey}.near`)), far: round(value(`${camKey}.far`)) } : null;
  const numbers = (o) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => ['number', 'boolean'].includes(typeof v)).map(([k, v]) => [plain(k), round(v)]));
  const objects = trace.three.scenes.flatMap((s, i) => (shown.has(i) ? s.tree ?? [] : []).filter((o) => o.geometry).map((o) => ({
    scene: i, key: `three:s${i}/${o.key}`, type: word(o.type, KIND, 'Object'), name: plain(o.name), visible: !!o.visible, position: o.position?.map(finite), rotation: o.rotation?.map(finite), scale: o.scale?.map(finite),
    geometry: { type: word(o.geometry.type, KIND, 'Geometry'), vertices: count(o.geometry.vertices), settings: numbers(o.geometry.parameters), attributes: (o.geometry.attributes ?? []).filter((a) => NAME.test(a)), instances: count(o.geometry.instances) || undefined },
    materials: (o.material ?? []).map((m) => ({ type: word(m.type, KIND, 'Material'), transparent: !!m.transparent, blending: finite(m.blending), side: finite(m.side), opacity: finite(m.opacity), color: word(m.color, /^#[\da-f]{6}$/) })),
  }))).sort((a, b) => (b.geometry.vertices ?? 0) * (b.geometry.instances ?? 1) - (a.geometry.vertices ?? 0) * (a.geometry.instances ?? 1));
  const moving = [];
  for (const key of all.rest.keys()) {
    if (!key.startsWith('scene|')) continue;
    const d = describe(key, all, virtual);
    if (d) moving.push({ name: plain(key.replace(/^scene\|three:s\d+\//, '').replace('cam:', 'camera '), 80), ...d });
  }
  const movingBy = {};
  for (const m of moving) for (const c of m.causes) movingBy[c] = (movingBy[c] ?? 0) + 1;
  const scenes = trace.three.scenes.filter((_, i) => shown.has(i));
  const followed = count(trace.three.followed), most = Math.max(0, ...scenes.map((s) => count(s.objects)));
  return {
    camera, objects: objects.slice(0, 80), objectCount: Math.max(objects.length, scenes.reduce((n, s) => n + count(s.shapes), 0)),
    moving: moving.slice(0, 60), movingCount: moving.length, movingBy, followed: followed && most > followed ? { first: followed, of: most } : null,
  };
}

// The library that draws the target. One that is only somewhere else on the page is not it.
function engineOf(trace, target) {
  const own = trace.contexts?.find((c) => c.id === target.id), renderers = trace.three?.renderers ?? [];
  // Alone, whether or not the others have drawn yet.
  const alone = own?.type !== '2d' && target.kind !== '2d' && (trace.contexts ?? []).filter((c) => c.type !== '2d').length < 2 && renderers.every((x) => x.ctx === undefined || x.ctx === target.id);
  const r = renderers.find((x) => x.ctx === target.id) ?? (alone ? renderers[0] : undefined);
  const others = Object.entries(trace.engines ?? {}).filter(([key]) => /^(pixi|playcanvas|babylon|ogl)$/.test(key)).map(([key, found]) => [{ playcanvas: 'PlayCanvas', babylon: 'Babylon.js' }[key] ?? key, found]);
  if (trace.three && (r || alone)) {
    const engine = { name: 'three.js', version: word(`${trace.three.revision ?? ''}`, VERSION, null) };
    return r ? { ...engine, toneMapping: finite(r.toneMapping), exposure: finite(r.toneMappingExposure), background: r.clearColor?.map?.(finite), backgroundAlpha: finite(r.clearAlpha) } : engine;
  }
  // three.js, Babylon.js and PlayCanvas write their name on their canvas.
  const [, name, version] = /^(three\.js|Babylon\.js|PlayCanvas) [rv]?(\S+)/.exec(typeof own?.mark === 'string' ? own.mark : '') ?? [];
  if (name) return { name, version: word(version, VERSION, null) };
  if (others.length && alone && !trace.three) return { name: others[0][0], version: word(`${others[0][1][0]?.version ?? ''}`, VERSION, null) };
  return { name: null, version: null, ...(trace.three || others.length ? { nearby: trace.three ? 'three.js' : others[0][0] } : {}) };
}

// In which visits a program ran says when it runs, as far as that can be known.
function whenOf(ran, virtual, uncompared) {
  if (ran.rest) return 'always';
  if (!virtual || ran.rest2 || uncompared.some((k) => ran[k])) return 'in some of the visits only';
  if (ran.mouse && ran.scroll) return 'only in the visits with the mouse and with scrolling';
  return ran.mouse ? 'only in the visit with the mouse' : 'only in the visit with scrolling';
}

export function analyse({ target, traces, virtual }) {
  for (const t of Object.values(traces)) {
    believe(t);
    const twins = new Map();
    for (const p of t.programs) { p.key = hash(p); const k = `${p.ctx} ${p.key}`; p.twin = twins.get(k) ?? 0; twins.set(k, p.twin + 1); }
  }
  const { alive } = changing(Object.values(traces), target.id);
  const all = Object.fromEntries(Object.entries(traces).map(([k, t]) => [k, series(t, target.id, alive)]));
  all.uncompared = ['mouse', 'scroll'].filter((k) => traces[k].start !== traces.rest.start);
  // In which visits the page used another number of random numbers than in the untouched one.
  const throws = (t) => t.frameData.map((f) => count(f.rn) - count(t.frameData[0].rn));
  const still = throws(traces.rest);
  all.dice = new Set(['mouse', 'scroll'].filter((k) => throws(traces[k]).some((n, i) => i < still.length && n !== still[i])));
  all.unsure = new Set();
  const uneven = unevenIn(Object.values(traces), target.id), unfollowed = [], notNumbers = [];
  const trace = traces.rest;
  const drawn = (t) => t.frameData.filter((f) => f.d.some((d) => d.c === target.id));
  const frames = drawn(trace);
  // Visits that share less than half of their moments of drawing with the untouched one.
  const moments = new Set(frames.map((f) => f.t));
  const apart = !virtual ? [] : ['mouse', 'scroll'].filter((k) => {
    const at = drawn(traces[k]);
    return at.length && !all.uncompared.includes(k) && at.filter((f) => moments.has(f.t)).length < Math.max(at.length, frames.length) / 2;
  });
  all.unclear = new Set(apart);

  // How often each shader draws on the target, per frame, in one visit. Past the recorder's limit only its own count is left.
  const work = (t) => {
    const byId = new Map(t.programs.map((p) => [p.id, p])), at = drawn(t), out = new Map();
    for (const f of at) {
      const add = (id, n) => { const p = byId.get(id); if (p && p.ctx === target.id) out.set(p.key, (out.get(p.key) ?? 0) + n); };
      if (f.more) for (const [id, n] of Object.entries(f.pc)) add(id, count(n)); else for (const d of f.d) if (d.c === target.id) add(d.p, 1);
    }
    return { out, frames: at.length };
  };
  const visits = Object.fromEntries(Object.entries(traces).map(([k, t]) => [k, work(t)]));

  const shaders = {}, programs = [], numbers = new Map(), unmeasured = new Set();
  const listed = {};
  for (const visit of Object.keys(traces)) { listed[visit] = new Map(); for (const k of all[visit].keys()) { const at = k.lastIndexOf('|'), name = k.slice(0, at); if (!listed[visit].has(name)) listed[visit].set(name, []); listed[visit].get(name).push(k); } }
  for (const visit of ['rest', 'mouse', 'scroll', 'rest2']) for (const p of traces[visit].programs) {
    const draws = visits[visit].out.get(p.key);
    if (!draws || p.ctx !== target.id || numbers.has(p.key)) continue;
    const twins = VISITS.flatMap((k) => traces[k].programs.filter((x) => x.key === p.key && x.ctx === p.ctx));
    const n = programs.length + 1;
    const source = (file, text) => { shaders[file] = String(text ?? '').slice(0, 300000); return file; };
    const text = p.language === 'wgsl'
      ? { language: 'wgsl', code: source(`shaders/${n}.wgsl`, p.code), kind: p.kind }
      : { language: 'glsl', vertex: source(`shaders/${n}.vert`, p.vs), fragment: source(`shaders/${n}.frag`, p.fs) };
    if (p.blocks) unmeasured.add('uniform blocks');
    if (VISITS.some((k) => traces[k].programs.some((x) => x.key === p.key && x.unread))) unmeasured.add('card buffers');
    if (VISITS.some((k) => traces[k].programs.some((x) => x.key === p.key && x.ctx === p.ctx && x.assumed))) unmeasured.add('shared card');
    if (VISITS.some((k) => traces[k].frameData.some((f) => traces[k].programs.some((x) => x.key === p.key && f.pc?.[x.id] > DRAWS)))) unmeasured.add('many draws');
    if (Object.keys(p.longUniforms ?? {}).length) unmeasured.add('long lists');
    const values = [], constants = {}, perObject = [];
    for (const u of p.uniforms) {
      // Without its type a value could be the number of a picture.
      if (PICTURE.test(u.type) || (u.type === 'unknown' && p.language !== 'wgsl')) continue;
      const keys = [...new Set(Object.values(listed).flatMap((l) => l.get(`${p.key}|${u.name}`) ?? []))];
      const name = plain(u.name, 60);
      if (!keys.length) continue;
      if (VISITS.some((k) => all[k].odd.has(`${p.key}|${u.name}`))) { notNumbers.push({ program: n, name }); continue; }
      if (!keys.every((k) => sameLength(k, all))) { unmeasured.add('lists that change'); continue; }
      const one = uneven.has(p.key) ? sharedByAll(keys, all) : null;
      if (uneven.has(p.key) && !one) { if (!unfollowed.includes(n)) unfollowed.push(n); continue; }
      const moved = (one ? [describe('all', one, virtual)] : keys.map((k) => describe(k, all, virtual))).filter(Boolean);
      if (moved.length && !(keys.length > 1 && !one && onlySwapped(keys, all))) { values.push({ name, type: u.type, ...together(moved, one ? 1 : keys.length) }); continue; }
      const first = one ? [everyPoint('all', one)[0][1].map(round)] : keys.map((k) => everyPoint(k, all)[0][1].map(round));
      const differ = first.some((v) => String(v) !== String(first[0]));
      if (differ) perObject.push({ name, type: u.type, draws: first.length, examples: first.slice(0, 6).map(same) });
      else if (one ? kept('all', one) : keys.every((k) => kept(k, all))) constants[name] = same(first[0]);
    }
    programs.push({
      id: n, label: plain(p.label), ...text, when: whenOf(Object.fromEntries(Object.entries(visits).map(([k, v]) => [k, v.out.has(p.key)])), virtual, all.uncompared), drawsPerFrame: round(draws / visits[visit].frames),
      vertices: Math.max(...twins.map((x) => x.maxCount)), instances: Math.max(0, ...twins.map((x) => x.maxInstances ?? 0)) || undefined, shapes: [...new Set(twins.flatMap((x) => x.modes))], state: p.state,
      attributes: p.attributes.map((a) => `${a.type} ${plain(a.name)}`), pictures: p.uniforms.filter((u) => PICTURE.test(u.type)).map((u) => plain(u.name)), pictureCount: p.uniforms.filter((u) => PICTURE.test(u.type)).reduce((n, u) => n + u.size, 0), values, constants, perObject,
    });
    numbers.set(p.key, n);
  }
  const number = new Map(trace.programs.map((p) => [p.id, numbers.get(p.key)]));
  const middle = frames[Math.floor(frames.length / 2)];
  const steps = [];
  const names = new Map([[0, 'screen']]);
  for (const d of middle?.d ?? []) {
    if (d.c !== target.id) continue;
    if (d.fb !== 'compute' && !names.has(d.fb)) names.set(d.fb, `picture ${names.size}`);
    const to = names.get(d.fb) ?? 'compute', program = number.get(d.p), last = steps.at(-1);
    if (last && last.program === program && last.to === to && last.state === d.st) last.draws++;
    else steps.push({ program, to, size: d.vp?.split(',').slice(2).map(Number), draws: 1, state: d.st });
  }
  const scene = sceneFacts(trace, all, virtual, target.id);
  const draws = Object.fromEntries(VISITS.map((k) => [k, mostDraws(traces[k], target.id)]));
  const comparable = virtual && target.kind !== '2d' && draws.rest === draws.rest2;
  // In which visits every value that was followed stayed as it was.
  const alike = !comparable || notNumbers.length ? [] : ['mouse', 'scroll'].filter((k) => draws[k] === draws.rest && ![all.uncompared, [...all.unsure], [...all.unclear]].some((l) => l.includes(k)) && !scene.movingBy[k]
    && !programs.some((p) => p.when.includes(k) || p.values.some((v) => v.causes.includes(k) || v.causes.includes('not separated'))));
  const kinds = {};
  for (const t of trace.textures) { const k = `${word(t.src?.kind, KIND, 'empty')} ${count(t.w)}x${count(t.h)}`; kinds[k] = (kinds[k] ?? 0) + 1; }
  return {
    engine: engineOf(trace, target), uncompared: all.uncompared, unmeasured: [...unmeasured], frames: frames.length, evenFrames: new Set(frames.map((f) => f.d.filter((d) => d.c === target.id).length + (f.more ?? 0))).size < 2, programs, steps, stepsMissing: middle?.more ?? 0, ...scene, alike, draws: comparable ? Object.fromEntries(Object.entries(draws).filter(([k]) => !all.uncompared.includes(k))) : null, unsure: [...all.unsure], apart, unfollowed, notNumbers,
    textures: Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([what, count]) => ({ what, count })),
    trouble: trace.errors.slice(0, 10).map((e) => plain(e, 120)), shaders,
  };
}
