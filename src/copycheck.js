import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { KINDS_OF_FILE } from './names.js';
import { threeFolder } from './three.js';

const blocks = fileURLToPath(new URL('../starter/blocks.js', import.meta.url));
const TEXT = new RegExp(`\\.(${KINDS_OF_FILE})$`);
// Ways to the internet that a request filter does not see. The browser that films the rebuild has them closed; the reader's own has not.
const WAY_OUT = /\b(RTCPeerConnection|WebTransport|WebSocket|EventSource|sendBeacon)\b|\brel\W{1,6}(preconnect|dns-prefetch|prefetch|prerender)\b/;
const CDN = /(^|\.)(unpkg\.com|jsdelivr\.net|cloudflare\.com|googleapis\.com|gstatic\.com|googletagmanager\.com|google-analytics\.com|127\.0\.0\.1|localhost)$/;
const KEEP = new Set(('vec2 vec3 vec4 mat2 mat3 mat4 float int bool void return if else for while uniform attribute varying in out inout const struct precision highp mediump lowp sampler2D sampler3D samplerCube discard '
  + 'sin cos tan asin acos atan abs min max pow exp exp2 log log2 sqrt inversesqrt mix clamp step smoothstep fract floor ceil round mod sign dot cross normalize length distance reflect refract dFdx dFdy fwidth texture2D texture textureLod texelFetch textureSize '
  + 'gl_Position gl_FragColor gl_FragCoord gl_PointSize gl_PointCoord main let var function new Math true false').split(' '));

// How long a shared run may be before it counts, in code tokens. Measured on unrelated code, see docs/copy-check.md.
export const RUNS = { exact: 12, shape: 48, script: 40 };
const SHAPE = 24, SCRIPT = 24;
const START = 6; // as many tokens must begin alike before a run is looked at closely
const LIST = 600, ENCODED = 1500;

const hash = (data) => createHash('sha256').update(data).digest('hex');
const blank = (s) => s.replace(/[^\n]/g, ' ');

// Every shader opens by naming its precision, so those lines say nothing about where it comes from.
const join = (text) => text.replace(/\\[nrt]/g, '  ').replace(/\bprecision\s+(low|medium|high)p\s+\w+\s*;/g, blank).replace(/(['"`])\s*\+\s*(['"`])/g, blank);
// The same text read several ways, so that neither a comment nor an address can hide what follows it.
function readings(text) {
  const joined = join(text);
  const long = (s) => s.replace(/\/\*[\s\S]*?\*\//g, blank), short = (s) => s.replace(/\/\/[^\n]*/g, blank), careful = (s) => s.replace(/(?<!:)\/\/[^\n]*/g, blank);
  return [...new Set([joined, long(joined), short(joined), short(long(joined)), careful(long(joined))])];
}

const TOKEN = /[A-Za-z_]\w*|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[^\s\w]/gi;
const token = (raw) => (/^[\d.]*\d/.test(raw) ? String(+raw.replace(/[fu]$/i, '')) : raw);
export function tokens(text) {
  const out = [];
  let line = 1, at = 0;
  for (const m of text.matchAll(TOKEN)) {
    for (; at < m.index; at++) if (text.charCodeAt(at) === 10) line++;
    out.push({ t: token(m[0]), line });
  }
  return out;
}

const exact = (list, i, n) => { let s = ''; for (let k = i; k < i + n; k++) s += `${list[k].t} `; return s; };
// The same, blind to names: the first name in the run is 1, the next new one is 2.
function shape(list, i, n) {
  const names = new Map();
  let s = '';
  for (let k = i; k < i + n; k++) {
    const { t } = list[k];
    if (!/^[A-Za-z_]/.test(t) || KEEP.has(t) || (k && list[k - 1].t === '.' && /^[xyzwrgbastpq]{1,4}$/.test(t))) s += `${t} `;
    else { if (!names.has(t)) names.set(t, names.size + 1); s += `#${names.get(t)} `; }
  }
  return s;
}

function collect(texts, how, n) {
  const all = new Set();
  for (const text of texts) for (const r of readings(text)) { const list = tokens(r); for (let i = 0; i + n <= list.length; i++) all.add(how(list, i, n)); }
  return all;
}

// Which of our runs stand in their texts? A site's scripts can be tens of megabytes, so they are read through once and never kept as runs.
function standingIn(texts, n) {
  return (runs) => {
    const both = new Set(), ids = new Map(), last = new Array(n), known = new Int32Array(n);
    const mix = (get) => { let h = 7; for (let k = 0; k < START; k++) h = (Math.imul(h, 31) + get(k)) | 0; return h; };
    const starts = new Set([...runs].map((r) => { const t = r.trimEnd().split(' '); for (const x of t) if (!ids.has(x)) ids.set(x, ids.size + 1); return mix((k) => ids.get(t[k])); }));
    if (!runs.size) return both;
    for (const text of texts) for (const reading of readings(text)) {
      let k = 0, row = 0; // how many tokens in a row we use as well
      for (const [raw] of reading.matchAll(TOKEN)) {
        const t = token(raw), id = ids.get(t) ?? 0;
        last[k % n] = t; known[k % n] = id; k++;
        row = id ? row + 1 : 0;
        if (row < n || !starts.has(mix((i) => known[(k + i) % n]))) continue;
        let run = '';
        for (let i = 0; i < n; i++) run += `${last[(k + i) % n]} `;
        if (runs.has(run)) both.add(run);
      }
    }
    return both;
  };
}
const among = (theirs) => (runs) => new Set([...runs].filter((r) => theirs.has(r)));

// The stretches of `text` that `theirs` finds in their code and that are not public, as { line, length }.
function shared(text, theirs, how, n) {
  const all = readings(text).map((r) => { const list = tokens(r); return { list, runs: Array.from({ length: Math.max(0, list.length - n + 1) }, (_, i) => how(list, i, n)) }; });
  const both = theirs(new Set(all.flatMap((r) => r.runs)));
  const read = all.map(({ list, runs }) => ({ list, runs: runs.map((r) => (both.has(r) ? r : null)) }));
  const open = alsoPublic(both, how, n);
  const found = [];
  for (const { list, runs } of read) {
    const hit = (i) => runs[i] && !open.has(runs[i]);
    for (let i = 0; i < runs.length; i++) {
      if (!hit(i)) continue;
      const from = i;
      while (hit(i + 1)) i++;
      found.push({ line: list[from].line, length: i - from + n });
    }
  }
  return found.sort((a, b) => b.length - a.length);
}

let publicCode, publicHashes;
// three.js with its addons, and our building blocks: code that belongs to everybody.
function known(hashesOnly) {
  if (publicCode || (hashesOnly && publicHashes)) return publicCode;
  const build = ['three.module.js', 'three.core.js'].map((f) => path.join(threeFolder, 'build', f));
  const addons = readdirSync(path.join(threeFolder, 'examples/jsm'), { recursive: true }).map((f) => path.join(threeFolder, 'examples/jsm', String(f))).filter((f) => f.endsWith('.js'));
  const files = [...build, ...addons, blocks].map((f) => readFileSync(f));
  publicHashes = new Set(files.map(hash));
  if (hashesOnly) return null;
  const ids = new Map();
  const lists = [...build, ...addons.filter((f) => !f.includes('/libs/')), blocks].map((f) => join(readFileSync(f, 'utf8'))).flatMap((text) => {
    const clean = text.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/(?<!:)\/\/[^\n]*/g, blank);
    return [...new Set([text, clean])].map((t) => {
      const list = tokens(t);
      return { list, exact: Int32Array.from(list, (x) => { if (!ids.has(x.t)) ids.set(x.t, ids.size + 1); return ids.get(x.t); }), shape: Int32Array.from(list, (x) => (isName(x.t) ? 0 : ids.get(x.t))) };
    });
  });
  return (publicCode = { lists, ids, numbers: new Set([...ids.keys()].filter((t) => /^\d/.test(t))) });
}
const isName = (t) => /^[A-Za-z_]/.test(t) && !KEEP.has(t);
// Which of these runs does public code contain as well? Only places that begin alike are looked at closely.
function alsoPublic(runs, how, n) {
  const both = new Set();
  if (!runs.size) return both;
  const { lists, ids } = known(), kind = how === exact ? 'exact' : 'shape';
  // A component name like .xy may be written either way in a shape, so it counts as a name here.
  const mix = (get) => { let h = 7; for (let k = 0; k < START; k++) h = (Math.imul(h, 31) + get(k)) | 0; return h; };
  const loose = (t) => (how !== exact && (t.startsWith('#') || isName(t)) ? 0 : ids.get(t) ?? -1);
  const starts = new Set([...runs].map((r) => { const t = r.split(' ', START); return mix((k) => (t[k] === '#' ? ids.get('#') ?? -1 : loose(t[k]))); }));
  for (const l of lists) { const row = l[kind]; for (let i = 0; i + n <= row.length; i++) if (starts.has(mix((k) => row[i + k]))) { const r = how(l.list, i, n); if (runs.has(r)) both.add(r); } }
  return both;
}
const unusual = (list) => list.map((x) => x.t).filter((t) => /^\d/.test(t) && t.replace(/^0?\.?0*|\./g, '').replace(/0+$/, '').length >= 4);

function theirCode(recording) {
  const read = (d) => readdirSync(path.join(recording, d)).map((f) => readFileSync(path.join(recording, d, f), 'utf8'));
  const text = read('shaders'), scripts = read('scripts');
  return {
    count: { shaders: text.length, scripts: scripts.length },
    shaders: { exact: standingIn(text, RUNS.exact), shape: among(collect(text, shape, SHAPE)) },
    scripts: standingIn(scripts, SCRIPT),
    numbers: new Set(text.flatMap((t) => unusual(tokens(t))).filter((n) => !/^3\.14159|^6\.28318|^1\.5707|^0\.318309|^2\.71828/.test(n))),
  };
}

// Where a very long list of numbers begins, however it is written: flat, in threes, or as lines of a model file.
function longList(text) {
  let numbers = 0, words = 0, from = 0;
  // Points made one by one: new Vector3(1, 2, 3) counts wherever it stands, a call by another name only in a row of them.
  let made = 0, row = 0, start = 0, end = 0;
  for (const m of text.matchAll(/(?<![\w.])(new\s+)?[\w.]+\(((?:\s*-?[\d.]+(?:e-?\d+)?\s*,){1,3}\s*-?[\d.]+(?:e-?\d+)?)\s*\)/g)) {
    const count = m[2].split(',').length;
    if (!row || (text.slice(end, m.index).match(/[A-Za-z_][\w.]*/g) ?? []).length > 3) { row = 0; start = m.index; }
    end = m.index + m[0].length;
    row += count;
    if (m[1]) made += count;
    if (row >= LIST) return text.slice(0, start).split('\n').length;
    if (made >= LIST) return 1;
  }
  for (const { t, line } of tokens(join(text))) {
    if (/^\d/.test(t)) { if (!numbers++) from = line; words = 0; if (numbers >= LIST) return from; }
    else if (/^[A-Za-z_]/.test(t) && ++words > 3) numbers = 0;
  }
  return null;
}
// Where a file written as text begins, also when it is broken into lines or pieces.
function encodedFile(text) {
  let length = 0, end = -99, from = 0;
  for (const m of text.matchAll(/[A-Za-z0-9+/]{16,}/g)) {
    if (!/[A-Za-z0-9]/.test(m[0])) continue;
    // A short piece counts if it fills its quotes or its line, stands in a row of them, or has a digit before a letter. Otherwise it may be a long name.
    const before = text.slice(Math.max(0, m.index - 40), m.index), after = text.slice(m.index + m[0].length, m.index + m[0].length + 40);
    if (m[0].length < 40 && !/\d[A-Za-z]/.test(m[0]) && !(/(^|['"`\n])[ \t]*$/.test(before) && /^=*[ \t]*(['"`\n\\]|$)/.test(after)) && !(/[,.;:|]$/.test(before) && /^=*[,.;:|]/.test(after))) { if (m.index - end <= 12) end = m.index + m[0].length; continue; }
    if (m.index - end > 12) { length = 0; from = m.index; }
    length += m[0].length;
    end = m.index + m[0].length;
    if (length >= ENCODED) return from;
  }
  return null;
}

// Compares a rebuild with what was recorded. Says what it compared; it is not a legal opinion.
export function checkCopies(recording, rebuild) {
  const facts = JSON.parse(readFileSync(path.join(recording, 'recording.json'), 'utf8'));
  known(true);
  const theirs = theirCode(recording);
  const recorded = new Set((facts.assets ?? []).map((a) => a.sha256));
  const hosts = [...new Set([facts.address, ...(facts.addresses ?? [])].map((a) => { try { return new URL(a).hostname; } catch { return ''; } }))].filter((h) => h && !CDN.test(h));
  const found = [], numbers = new Set();
  let files = 0;
  for (const name of readdirSync(rebuild, { recursive: true }).map(String).sort()) {
    const file = path.join(rebuild, name);
    if (!statSync(file).isFile()) continue;
    const data = readFileSync(file), sum = hash(data);
    const add = (what, line, extra) => found.push({ what, file: name, ...(line ? { line } : {}), ...extra });
    if (data.length && recorded.has(sum)) add('This file is identical to one the original page loaded.');
    if (publicHashes.has(sum)) continue;
    files++;
    if (!TEXT.test(name)) { add('This is not a text file, so it cannot be checked.'); continue; }
    const text = data.toString('utf8');
    const seen = new Set();
    const report = (what, list, least) => { for (const { line, length } of list) if (length >= least && !seen.has(line) && seen.size < 12) { seen.add(line); add(what, line, { tokens: length }); } };
    report('This code also stands in the original\'s shaders.', shared(text, theirs.shaders.exact, exact, RUNS.exact), RUNS.exact);
    report('This is code from the original\'s shaders with other names.', shared(text, theirs.shaders.shape, shape, SHAPE), RUNS.shape);
    report('This code also stands in the original page\'s scripts.', shared(text, theirs.scripts, exact, SCRIPT), RUNS.script);
    const lineOf = (i) => text.slice(0, i).split('\n').length;
    const list = longList(text), encoded = encodedFile(text), way = WAY_OUT.exec(text);
    if (list) add('A very long list of numbers. A rebuild makes its shapes in code.', list);
    if (encoded !== null) add('A file written as text. A rebuild makes everything in code.', lineOf(encoded));
    if (way) add(`A way to the internet (${way[1] ?? way[2]}). A rebuild works from its own folder alone, so this word may not stand in it, not even in a remark.`, lineOf(way.index));
    for (const h of hosts) { const at = new RegExp(`(?<![\\w-])${h.replaceAll('.', '\\.')}(?![\\w-])`).exec(text); if (at) add('An address of the original.', lineOf(at.index)); }
    for (const r of readings(text)) for (const n of unusual(tokens(r))) if (theirs.numbers.has(n)) numbers.add(n);
  }
  const rare = numbers.size ? [...numbers].filter((n) => !known().numbers.has(n)) : [];
  return { passes: !found.length, found, numbers: rare, compared: { files, ...theirs.count, recordedFiles: recorded.size } };
}
