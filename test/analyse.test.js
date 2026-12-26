import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse } from '../src/analyse.js';

// A stored recording of one program with one value, made by hand.
const trace = (start, valueAt) => ({
  start, errors: [], textures: [], engines: {}, three: null,
  programs: [{ id: 'p1', ctx: 'c1', vs: 'v', fs: 'f', maxCount: 3, modes: ['TRIANGLES'], uniforms: [{ name: 'x', type: 'float' }] }],
  frameData: Array.from({ length: 180 }, (_, i) => ({ t: start + i * 16, pc: { p1: 1 }, u: { 'p1#0': { x: [valueAt(i)] } }, d: [{ c: 'c1', p: 'p1', fb: 0, st: '', vp: '0,0,9,9' }] })),
});
const facts = (traces) => analyse({ target: { id: 'c1' }, traces, virtual: true });
const wobble = (shift) => (i) => Math.sin((i + shift) / 9);

test('a visit that started at another moment is not used to blame the mouse', () => {
  const r = facts({ rest: trace(100, wobble(0)), rest2: trace(100, wobble(0)), mouse: trace(300, wobble(4)), scroll: trace(100, wobble(0)) });
  assert.deepEqual(r.programs[0].values[0].causes, ['time']);
  assert.deepEqual(r.uncompared, ['mouse']);
});

test('a still value that moves only with the mouse is still found when the visits did not line up', () => {
  const r = facts({ rest: trace(100, () => 1), rest2: trace(100, () => 1), mouse: trace(300, (i) => (i > 40 ? 2 : 1)), scroll: trace(100, () => 1) });
  assert.deepEqual(r.programs[0].values[0].causes, ['mouse']);
});

test('a value that already differs before anything is touched has another cause', () => {
  const r = facts({ rest: trace(100, () => 1), rest2: trace(100, () => 1), mouse: trace(100, () => 5), scroll: trace(100, () => 1) });
  assert.deepEqual(r.programs[0].values, []);
});

test('a program that runs only while dragging: a value that stays the same is a setting, not a movement', () => {
  const idle = () => ({ ...trace(100, () => 1), frameData: trace(100, () => 1).frameData.map((f) => ({ ...f, pc: {}, u: {}, d: [] })) });
  const still = facts({ rest: idle(), rest2: idle(), mouse: trace(100, () => 1.6), scroll: idle() }).programs[0];
  assert.deepEqual([still.values, still.constants], [[], { x: 1.6 }]);
  const moving = facts({ rest: idle(), rest2: idle(), mouse: trace(100, (i) => i), scroll: idle() }).programs[0];
  assert.deepEqual(moving.values[0].causes, ['mouse']);
});

test('a change too small to print is not told as a movement', () => {
  const idle = () => ({ ...trace(100, () => 1), frameData: trace(100, () => 1).frameData.map((f) => ({ ...f, pc: {}, u: {}, d: [] })) });
  const r = facts({ rest: idle(), rest2: idle(), mouse: idle(), scroll: trace(100, (i) => 1000 + i * 1e-7) });
  assert.deepEqual(r.programs[0].values, []);
});

test('an engine has one name, however it was found, and a mark that is no text names none', () => {
  const run = (more) => { const t = () => ({ ...trace(100, wobble(0)), ...more }); return facts({ rest: t(), rest2: t(), mouse: t(), scroll: t() }).engine; };
  const marked = (mark) => run({ contexts: [{ id: 'c1', type: 'webgl', mark }] });
  for (const [key, mark, name] of [['babylon', 'Babylon.js v7.54.3', 'Babylon.js'], ['playcanvas', 'PlayCanvas 7.54.3', 'PlayCanvas']]) {
    const found = { name, version: '7.54.3' };
    assert.deepEqual(marked(mark), found);
    assert.deepEqual(run({ contexts: [{ id: 'c1', type: 'webgl' }], engines: { [key]: [{ version: '7.54.3' }] } }), found);
  }
  for (const mark of [{ toString: 1, valueOf: 1 }, 7, ['PlayCanvas 1'], null]) assert.equal(marked(mark).name, null);
});

test('a WebGPU program keeps its own fields, and a GLSL one says it is GLSL', () => {
  const stored = (extra) => { const t = trace(100, wobble(0)); Object.assign(t.programs[0], extra); return t; };
  const run = (extra) => facts({ rest: stored(extra), rest2: stored(extra), mouse: stored(extra), scroll: stored(extra) });
  const wgsl = run({ language: 'wgsl', kind: 'draw', code: 'fn vs() {}', entry: 'vs fs', uniforms: [{ name: 'x', type: 'f32' }, { name: 'map', type: 'texture_2d<f32>' }] });
  assert.deepEqual([wgsl.programs[0].language, wgsl.programs[0].code, wgsl.programs[0].kind, wgsl.programs[0].pictures], ['wgsl', 'shaders/1.wgsl', 'draw', ['map']]);
  assert.equal(wgsl.shaders['shaders/1.wgsl'], 'fn vs() {}');
  assert.equal(run({}).programs[0].language, 'glsl');
});
