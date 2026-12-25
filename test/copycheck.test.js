import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkCopies } from '../src/copycheck.js';

// A shader and a script of our own, playing the part of the captured ones.
const THEIRS = `uniform float uSwell; varying vec2 vPlace; uniform vec3 uDeep;
float ridge(vec2 at, float grow) { float sum = 0.0; for (int k = 0; k < 4; k++) { sum += abs(sin(at.x * 1.7321 + uSwell) - cos(at.y * 2.4142 - grow)) * 0.3183; at = at.yx * 1.6180 + sum; } return sum; }
void main() { vec2 lean = vPlace * 3.75 - uSwell * 0.125; float high = ridge(lean, 0.875) + ridge(lean.yx * 0.5, 1.43719); vec3 paint = mix(uDeep, vec3(0.9375, 0.4375, 0.1875), smoothstep(0.21, 0.84, high)); gl_FragColor = vec4(pow(paint, vec3(0.4545)) * (1.0 - length(vPlace - 0.5)), 1.0); }`;
const MINE = `import * as THREE from 'three';
import { snoise } from './vendor/blocks.js';
const shade = \`\${snoise} uniform float tide; varying vec3 where; void main() { float n = snoise(where * 2.0 + tide); gl_FragColor = vec4(vec3(n * 0.5 + 0.5), 1.0); }\`;
for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; console.log(Math.cos(a), Math.sin(a)); }`;
const MODEL = Buffer.from('glTF pretend model');
const line = THEIRS.replace(/\n/g, ' ');

function place() {
  const base = mkdtempSync(path.join(tmpdir(), 'unshade-copy-'));
  const recording = path.join(base, 'recording'), rebuild = path.join(base, 'rebuild');
  mkdirSync(path.join(recording, 'shaders'), { recursive: true });
  mkdirSync(path.join(recording, 'scripts'));
  mkdirSync(path.join(rebuild, 'vendor'), { recursive: true });
  writeFileSync(path.join(recording, 'shaders/1.frag'), THEIRS);
  writeFileSync(path.join(recording, 'scripts/1.js'), `export function sail(a,b,c){const d=a.map(e=>e*b+c);return d.reduce((e,f)=>e+Math.hypot(f,b),0)/d.length}${Array.from({ length: 30 }, (_, i) => `sail.step${i}=(q)=>q.wind*${i}.25+q.hull[${i}]-Math.sqrt(q.keel+${i});`).join('')}`);
  writeFileSync(path.join(recording, 'recording.json'), JSON.stringify({ address: 'https://their-studio.example/home', addresses: ['https://their-studio.example/home', 'https://cdn.their-studio.example/ship.glb'], assets: [{ sha256: createHash('sha256').update(MODEL).digest('hex'), bytes: MODEL.length }], programs: [{ vertex: 'shaders/1.frag', fragment: 'shaders/1.frag' }] }));
  cpSync('starter/blocks.js', path.join(rebuild, 'vendor/blocks.js'));
  cpSync('node_modules/three/build/three.core.js', path.join(rebuild, 'vendor/three.core.js'));
  writeFileSync(path.join(rebuild, 'main.js'), MINE);
  return { recording, rebuild, main: path.join(rebuild, 'main.js') };
}
const rename = (text) => { const keep = new Set('uniform float varying vec2 vec3 vec4 for int return void main abs sin cos mix smoothstep pow length gl_FragColor x y yx'.split(' ')); const names = new Map(); return text.replace(/[A-Za-z_]\w*/g, (n) => { if (keep.has(n)) return n; if (!names.has(n)) names.set(n, `z${names.size}`); return names.get(n); }); };

test('own work that uses the public blocks, three.js and ordinary code passes', () => {
  const p = place();
  const r = checkCopies(p.recording, p.rebuild);
  assert.deepEqual(r.found, []);
  assert.equal(r.passes, true);
});

const plants = {
  'a copied function': (p) => appendFileSync(p.main, `\nconst s = \`${THEIRS}\`;`),
  'a copy after an address on the same line': (p) => appendFileSync(p.main, `\nconst a = 'https://example.org'; const s = \`${line}\`;`),
  'a copy inside an ordinary comment': (p) => appendFileSync(p.main, `\n// ${line}`),
  'a copy cut into quoted pieces': (p) => appendFileSync(p.main, `\nconst s = ${line.match(/.{1,40}/g).map((x) => JSON.stringify(x)).join(' + ')};`),
  'a copy with line breaks written as \\n': (p) => appendFileSync(p.main, `\nconst s = ${JSON.stringify(THEIRS.replace(/ /g, '\n'))};`),
  'a copy with every name changed': (p) => appendFileSync(p.main, `\nconst s = \`${rename(THEIRS)}\`;`),
  'a copy hidden inside the three.js file': (p) => appendFileSync(path.join(p.rebuild, 'vendor/three.core.js'), `\n/* */const s = \`${THEIRS}\`;`),
  'a copy hidden inside the blocks file': (p) => appendFileSync(path.join(p.rebuild, 'vendor/blocks.js'), `\nexport const s = \`${THEIRS}\`;`),
  'a copied file under another name': (p) => writeFileSync(path.join(p.rebuild, 'shape.json'), MODEL),
  'a file that is not text': (p) => writeFileSync(path.join(p.rebuild, 'ship.glb'), 'anything'),
  'a model turned into numbers': (p) => appendFileSync(p.main, `\nconst points = [${Array.from({ length: 3000 }, (_, i) => (Math.sin(i) * 9).toFixed(4))}];`),
  'a picture or model written as text': (p) => appendFileSync(p.main, `\nconst data = '${Buffer.from(Array.from({ length: 6000 }, (_, i) => (i * 7919) % 251)).toString('base64')}';`),
  'an address of the original': (p) => appendFileSync(p.main, "\nfetch('//cdn.their-studio.example/ship.glb');"),
  'their script': (p) => cpSync(path.join(p.recording, 'scripts/1.js'), path.join(p.rebuild, 'sail.js')),
  'a model written in threes': (p) => appendFileSync(p.main, `\nconst points = [${Array.from({ length: 900 }, (_, i) => `new V(${(i * 0.37).toFixed(3)}, ${(i * 0.11).toFixed(3)}, ${(i % 7) - 3})`).join(',\n')}];`),
  'a model in the lines of a model file': (p) => appendFileSync(p.main, `\nconst obj = \`${Array.from({ length: 900 }, (_, i) => `v ${(i * 0.37).toFixed(3)} ${(i * 0.11).toFixed(3)} ${(i % 7) - 3}`).join('\n')}\`;`),
  'a file written as text in many short lines': (p) => appendFileSync(p.main, `\nconst data = [${Buffer.from(Array.from({ length: 6000 }, (_, i) => (i * 7919) % 251)).toString('base64').match(/.{1,76}/g).map((l) => `'${l}'`).join(',\n')}].join('');`),
  'a model written as calls': (p) => appendFileSync(p.main, `\nconst points = [${Array.from({ length: 900 }, (_, i) => `new THREE.Vector3(${(i * 0.37).toFixed(3)}, ${(i * 0.11).toFixed(3)}, ${(i % 7) - 3})`).join(',\n')}];`),
  'a file written as text in very short lines': (p) => appendFileSync(p.main, `\nconst data = [${Buffer.from(Array.from({ length: 6000 }, (_, i) => (i * 7919) % 251)).toString('base64').match(/.{1,36}/g).map((l) => `'${l}'`).join(',\n')}].join('');`),
  'a socket': (p) => appendFileSync(p.main, "\nnew WebSocket('wss://example.org');"),
  'a call from browser to browser': (p) => appendFileSync(p.main, '\nnew RTCPeerConnection({ iceServers: [] });'),
  'a link that connects ahead': (p) => appendFileSync(p.main, "\ndocument.head.innerHTML += '<link rel=\"preconnect\" href=\"//example.org\">';"),
};
for (const [name, plant] of Object.entries(plants)) {
  test(`caught: ${name}`, () => {
    const p = place();
    plant(p);
    const r = checkCopies(p.recording, p.rebuild);
    assert.equal(r.passes, false);
    assert.ok(r.found.every((f) => f.what && f.file), JSON.stringify(r.found));
  });
}

test('a finding names the file and the line, and shared unusual numbers are listed', () => {
  const p = place();
  appendFileSync(p.main, `\nconst fine = 1;\nconst s = \`${THEIRS}\`;`);
  const r = checkCopies(p.recording, p.rebuild);
  assert.equal(r.found[0].file, 'main.js');
  assert.ok(r.found[0].line >= 6 && r.found[0].line <= 8, `line ${r.found[0].line}`);
  const q = place();
  appendFileSync(q.main, '\nconst speed = 1.43719;');
  const s = checkCopies(q.recording, q.rebuild);
  assert.equal(s.passes, true);
  assert.deepEqual(s.numbers, ['1.43719']);
});

test('the opening lines that every shader has are nobody\'s', () => {
  const p = place(), opening = 'precision highp float;\nprecision highp int;\nprecision highp sampler2D;\n';
  writeFileSync(path.join(p.recording, 'shaders/2.frag'), `${opening}void main() {}`);
  appendFileSync(p.main, `\nconst head = \`${opening}\`;`);
  assert.deepEqual(checkCopies(p.recording, p.rebuild).found, []);
});

test('the name of a site inside an ordinary word is not its address', () => {
  const p = place();
  const file = path.join(p.recording, 'recording.json'), r = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...r, address: 'https://e.co/', addresses: ['https://e.co/', 'https://t.co/x'] }));
  appendFileSync(p.main, '\nscene.count = 3; const one = { e: { colour: 1 } }; one.e.colour = object.color; sprite.copy(m);');
  assert.deepEqual(checkCopies(p.recording, p.rebuild).found, []);
  appendFileSync(p.main, "\nconst from = 'https://t.co/x';");
  assert.equal(checkCopies(p.recording, p.rebuild).passes, false);
});

test('empty files are not copies, and a recording without its shaders is not compared in silence', () => {
  const p = place();
  const file = path.join(p.recording, 'recording.json'), r = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...r, assets: [{ sha256: createHash('sha256').update('').digest('hex'), bytes: 0 }] }));
  writeFileSync(path.join(p.rebuild, 'empty.css'), '');
  assert.deepEqual(checkCopies(p.recording, p.rebuild).found, []);
  rmSync(path.join(p.recording, 'shaders'), { recursive: true });
  assert.throws(() => checkCopies(p.recording, p.rebuild));
});

test('forty megabytes of scripts are read in little memory, and a copy from their end is still found', { timeout: 120000 }, () => {
  const p = place();
  const words = Array.from({ length: 400 }, (_, i) => `w${(i * 7919).toString(36)}`);
  const filler = Array.from({ length: 60000 }, (_, i) => `function ${words[i % 400]}${i}(a,b){return a.${words[(i * 7) % 400]}*b+${i % 97}}`).join(';');
  for (let i = 2; i < 14; i++) writeFileSync(path.join(p.recording, `scripts/${i}.js`), filler);
  const theirs = Array.from({ length: 12 }, (_, i) => `keel.sail${i}=(q)=>q.wind*${i}.5+q.hull[${i}]-Math.sqrt(q.mast+${i});`).join('');
  writeFileSync(path.join(p.recording, 'scripts/14.js'), filler + theirs);
  appendFileSync(p.main, `\n${theirs}`);
  const code = `import { checkCopies } from './src/copycheck.js'; const r = checkCopies(${JSON.stringify(p.recording)}, ${JSON.stringify(p.rebuild)}); console.log(JSON.stringify(r.found.map((f) => f.file)));`;
  const done = spawnSync(process.execPath, ['--max-old-space-size=700', '--input-type=module', '-e', code], { encoding: 'utf8' });
  assert.equal(done.status, 0, done.stderr.slice(-300));
  assert.ok(JSON.parse(done.stdout).includes('main.js'));
});

test('honest code is not stopped for a row of slashes', () => {
  const p = place();
  appendFileSync(p.main, `\n${`//${'/'.repeat(76)}\n`.repeat(24)}const fine = 1;`);
  assert.deepEqual(checkCopies(p.recording, p.rebuild).found, []);
});

test('ordinary settings, imports and places pass, and pieces with commas between are one file', () => {
  for (const code of [Array.from({ length: 80 }, (_, i) => `smoothBrightnessLevel${i}: 0.5,`).join('\n'), Array.from({ length: 90 }, (_, i) => `  MeshStandardNodeMaterial${i},`).join('\n'), Array.from({ length: 210 }, (_, i) => `m${i}.position.set(${i}, 0, 1);\nm${i}.name = 'wing' + side;\nscene.add(m${i}, light, floor);`).join('\n'), Array.from({ length: 155 }, (_, i) => `gui.add(state, 'k', 0, ${i}, 0.1, 5);`).join('\n')]) {
    const p = place();
    appendFileSync(p.main, `\n${code}\n`);
    assert.deepEqual(checkCopies(p.recording, p.rebuild).found, [], code.slice(0, 60));
  }
  const pieces = Array.from({ length: 60 }, (_, i) => `QUJDREVGR0hJSktMTU5PUFFSU1RVVldYW${100 + i}`);
  const calls = Array.from({ length: 220 }, (_, i) => `points.push(new THREE.Vector3(${i}, 0.${i}, 3));`).join('\n');
  const rows = (end) => Array.from({ length: 30 }, (_, i) => pieces.slice(2 * i, 2 * i + 2).map((x) => x.slice(0, 30)).join(end));
  const bytes = createHash('sha512').update('a model').digest(), model = Buffer.concat(Array.from({ length: 140 }, (_, i) => createHash('sha512').update(bytes).update(String(i)).digest())).toString('base64');
  for (const code of [`const m = \`\n${model.match(/.{16}/g).map((x) => `${x},`).join('\n')}\n\`;`, `const m = [${rows(',').map((r) => `'${r}'`).join(',\n')}];`, `const m = [${rows('.').map((r) => `'${r}'`).join(',\n')}];`, `const m = \`\n${pieces.map((x) => `${x.slice(0, 30)},`).join('\n')}\n\`;`, `const m = '${pieces.join(',')}'.split(',');`, `const m = '${pieces.join('.')}';`, calls, "const a = 'x\\\n/*'; const s = new WebSocket('wss:' + h); const b = '*/';"]) {
    const p = place();
    appendFileSync(p.main, `\n${code}\n`);
    assert.equal(checkCopies(p.recording, p.rebuild).passes, false, code.slice(0, 60));
  }
});

test('a way out is found wherever its name stands, also in a remark, and a model written as calls is a model', () => {
  for (const code of ['if (/^wss?:\\/\\//.test(u)) s = new WebSocket(u);', '// no WebSocket here', Array.from({ length: 1000 }, () => 'this.points.push(v(1, 0.1, 3));').join('\n'), "const h = '//example.org/live', s = new WebSocket('wss:' + h);", "const a = 'shaders/*';\nconst s = new WebSocket(x);\nconst b = '*/x';", Array.from({ length: 220 }, (_, i) => `p.push(new V(${i}, 0.${i}, 3));`).join('\n')]) {
    const p = place();
    appendFileSync(p.main, `\n${code}`);
    assert.equal(checkCopies(p.recording, p.rebuild).passes, false, code.slice(0, 80));
  }
  const p = place();
  appendFileSync(p.main, `\nconst sum = ${Array.from({ length: 60 }, (_, i) => `uSmoothBrightness${i} * smoothBrightness${i}`).join(' + ')};`);
  assert.deepEqual(checkCopies(p.recording, p.rebuild).found, []);
});

test('a long word does not hold the check up', () => {
  const p = place();
  appendFileSync(p.main, `\nconst m = '${'0f3a'.repeat(50000)}';`);
  const from = Date.now();
  assert.equal(checkCopies(p.recording, p.rebuild).passes, false);
  assert.ok(Date.now() - from < 15000, `${Date.now() - from} ms`);
});
