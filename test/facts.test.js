import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factsOf, proofOf } from '../src/facts.js';
import { recording } from './fixtures/recording.js';

const says = (r) => factsOf(r).facts.map((f) => f.says);

test('a recording becomes plain sentences with the numbers in them', () => {
  const all = says(recording());
  for (const sentence of [
    'The effect is drawn on a WebGL 2 canvas, shown 1,280 by 640 pixels large.',
    'It is made with three.js, release 170.',
    'One more canvas on the page drew something. This report leaves it out. Use --canvas 2 to study it.',
    'A perspective camera looks at the scene, with a view 35 degrees high.',
    'Each frame takes 13 draws. 12 of them go into 1 hidden buffer, 1 goes to the screen.',
    'It is drawn by 2 shader programs. 1 of them ran only in the visit with the mouse.',
    'Program 1 draws 12 times for each frame, up to 2,400 points at a time, and reads 1 image.',
    'Program 2 draws 1 time for each frame, one triangle at a time. It ran only in the visit with the mouse.',
    'By itself, 1 shader value and 1 number in the scene change.',
    'With the mouse, 2 shader values are different.',
    'No value that this tool follows was clearly different while scrolling. The film may still show a change.',
    'uTime in program 1 rises steadily, by 1 each second.',
    'uPull in program 1 moves between 0 and 0.4. It is different with the mouse.',
    'The renderer is set to ACES Filmic tone mapping, at exposure 1.',
    'Settings seen in program 1: uSize 2; uTint (0.1, 0.2, 0.3); uLamps[0].place (0, 2, 0).',
    'uWay in program 1 is different from draw to draw: (1, 0), then (0, 1).',
    '12 objects share one kind of shape, with 2,400 points each.',
    'uAt in program 1 holds 2 numbers, which move by up to 3. It is different with the mouse.',
    'The page loaded 1 image file (0.5 MB) and 2 other files (1.5 MB). Other files can be sounds, models or answers from other services, and need not belong to the effect.',
  ]) assert.ok(all.includes(sentence), `missing: ${sentence}\n${all.join('\n')}`);
});

test('every fact has its own id and points at something that is in the recording', () => {
  const r = recording(), { facts } = factsOf(r);
  assert.equal(new Set(facts.map((f) => f.id)).size, facts.length);
  for (const f of facts) {
    assert.ok(f.proof.length, f.says);
    for (const at of f.proof) assert.notEqual(proofOf(r, at), undefined, `${f.says} -> ${at}`);
  }
});

test('what could not be seen is always said, and grows with what went wrong', () => {
  const quiet = factsOf(recording()).unseen;
  assert.ok(quiet.some((s) => s.startsWith('The recorder sits inside the page')));
  assert.ok(quiet.some((s) => s.includes('only a fingerprint and a size')));
  assert.match(quiet.join('\n'), /Nothing was clicked/);
  assert.match(factsOf({ ...recording(), dragged: true }).unseen.join('\n'), /mouse button was held down[^.]*, but not let go[^]*a click does/);
  const r = { ...recording(), clock: 'real', uncompared: ['mouse'], notSeen: [{ what: 'worker canvas', count: 2 }, { what: 'frame from another site', count: 1 }] };
  const loud = factsOf(r).unseen.join('\n');
  assert.match(loud, /2 canvases are drawn in a worker/);
  assert.match(loud, /1 frame comes from another site/);
  assert.match(loud, /real time/);
  assert.match(loud, /mouse visit started at another moment/);
});

test('causes that could not be separated are never told as time, mouse or scrolling', () => {
  const r = recording();
  r.programs[0].values = [{ ...r.programs[0].values[0], causes: ['not separated'] }];
  const all = says(r);
  assert.ok(all.includes('1 shader value changes, but what changes it could not be separated.'));
  assert.ok(!all.some((s) => s.startsWith('uTime') && !s.endsWith('What changes it could not be separated.')), all.join('\n'));
});

test('what the camera and the object matrices do is not told value by value, on WebGPU either', () => {
  const r = recording();
  Object.assign(r.programs[0].constants, { 'object.cameraProjectionMatrix': [1, 2], 'object.cameraPosition': [0, 0, 7] });
  assert.doesNotMatch(JSON.stringify(factsOf(r)), /cameraProjectionMatrix|cameraPosition/);
});

test('a calculation on the graphics card is not counted as a draw', () => {
  const says = (steps) => factsOf({ ...recording(), steps }).facts.find((f) => f.proof.includes('steps')).says;
  const work = { program: 1, to: 'compute', draws: 1, state: 'compute, 4x1x1 workgroups' }, hidden = { program: 2, to: 'picture 1', draws: 2, state: '' }, screen = { program: 2, to: 'screen', draws: 1, state: '' };
  assert.equal(says([work, hidden, screen]), 'Each frame takes 3 draws. 2 of them go into 1 hidden buffer, 1 goes to the screen. Before that, 1 calculation runs on the graphics card.');
  assert.equal(says([work, work, screen]), 'Each frame takes 1 draw. It goes straight to the screen. Before that, 2 calculations run on the graphics card.');
  assert.equal(says([screen, work]), 'Each frame takes 1 draw. It goes straight to the screen. Besides that, 1 calculation runs on the graphics card.');
});

test('a canvas on which nothing was drawn is told as that, not as one that nothing changes', () => {
  const r = { ...recording(), programs: [], steps: [], frames: 0, camera: null, objects: [], objectCount: 0, moving: [], movingBy: {}, alike: ['mouse', 'scroll'], draws: { rest: 0, rest2: 0, mouse: 0, scroll: 0 } };
  const all = says(r).join('\n');
  assert.match(all, /No shader program was seen drawing on this canvas while it was recorded\. The effect may wait for something this tool did not do, such as a click or a key\./);
  assert.doesNotMatch(all, /clearly different/);
});

test('settings that do not fit are counted, and an unknown library is told as unknown to this tool', () => {
  const r = recording();
  r.engine = { name: null, version: null };
  r.programs[0].constants = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`k${i}`, i + 1]));
  const all = says(r).join('\n');
  assert.match(all, /k7 8, and 3 more\./);
  assert.match(all, /This tool recognised no 3D library on this canvas\. It misses many, so the page may still use one\./);
});

test('what is cut to a top list is said to be cut, and only that', () => {
  const r = recording(), [one] = r.programs;
  const unseen = (programs, values) => factsOf({ ...r, programs: Array.from({ length: programs }, (_, i) => ({ ...one, id: i + 1, values: i ? [] : Array.from({ length: values }, (_, k) => ({ ...one.values[1], name: `u${k}`, max: k + 1 })) })) }).unseen.join('\n');
  const cuts = [/How often each draws is told only for the 8 busiest of its 13 programs/, /Settings are told only for the 12 busiest of its 13 programs/, /Only 20 of 21 lines about moving values are told/];
  const said = (text) => cuts.map((c) => c.test(text));
  assert.deepEqual(said(unseen(8, 20)), [false, false, false]);
  assert.deepEqual(said(unseen(13, 2)), [true, true, false]);
  assert.deepEqual(said(unseen(1, 21)), [false, false, true]);
  assert.match(unseen(9, 1), /8 busiest of its 9 programs/);
  assert.doesNotMatch(unseen(9, 1), /Settings are told only/);
});
