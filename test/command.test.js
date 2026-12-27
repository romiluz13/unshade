import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { main, notes, turning } from './helpers/loop.js';
import { site } from './helpers/site.js';
import { temp } from './helpers/temp.js';

const bin = path.resolve('bin/unshade.js');
const fresh = () => temp('command');
let pages, looked;

function unshade(args, { cwd = fresh(), plan, env = {}, as = bin } = {}) {
  const file = path.join(cwd, '.plan.json');
  if (plan) writeFileSync(file, JSON.stringify(plan));
  const child = spawn(process.execPath, [as, ...args], { cwd, env: { ...process.env, UNSHADE_CLAUDE: `${process.execPath} ${path.resolve('test/helpers/stand-in.js')}`, STAND_IN_PLAN: file, ...env } });
  let out = '', err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  return new Promise((ok) => child.once('close', (code) => ok({ code, out, err, cwd })));
}

before(async () => {
  pages = await site();
  looked = await unshade(['look', `${pages.url}/three-wave.html`, '--json', '--out', 'wave']);
});
after(() => pages.close());

test('look: a folder with the recording, the page and a brief for any agent, and an answer a program can read', () => {
  assert.equal(looked.code, 0, looked.err);
  const said = JSON.parse(looked.out);
  assert.equal(said.ok, true);
  assert.equal(said.folder, path.join(looked.cwd.replace(/^\/var/, '/private/var'), 'wave'));
  assert.equal(said.engine.name, 'three.js');
  assert.ok(said.facts.some((f) => /three\.js, release/.test(f.says)));
  assert.ok(said.unseen.length > 3);
  assert.equal(said.rebuild, null);
  const at = (f) => path.join(looked.cwd, 'wave', f);
  for (const f of ['index.html', 'recording/recording.json', 'work/brief.md', 'work/facts.md', 'work/rebuild/main.js']) assert.ok(existsSync(at(f)), f);
  assert.match(readFileSync(at('.gitignore'), 'utf8'), /^\*$/m);
  assert.match(readFileSync(at('work/facts.md'), 'utf8'), /^f1 The effect is drawn on/m);
  assert.match(readFileSync(at('work/brief.md'), 'utf8'), /run `node \/\S*bin\/unshade\.js check /, 'the agent works in another folder, so the path is a whole one');
});

test('check: another agent\'s rebuild is filmed and judged by the same rules', async () => {
  const work = path.join(looked.cwd, 'wave/work/rebuild');
  writeFileSync(path.join(work, 'main.js'), main('nothing.here();'));
  writeFileSync(path.join(work, 'notes.json'), notes(true));
  const bad = await unshade(['check', 'wave', '--json'], { cwd: looked.cwd });
  assert.equal(bad.code, 19, bad.err);
  assert.equal(JSON.parse(bad.out).rebuild.finished, false);
  const told = () => readFileSync(path.join(looked.cwd, 'wave/work/feedback.md'), 'utf8');
  assert.match(told(), /It does not pass yet\. This was try 1\.[^]*Must be fixed:[^]*nothing is not defined/);
  assert.doesNotMatch(told(), /passes every check/);
  writeFileSync(path.join(work, 'main.js'), turning);
  const good = await unshade(['check', 'wave', '--json'], { cwd: looked.cwd });
  assert.equal(good.code, 0, good.err);
  assert.equal(JSON.parse(good.out).rebuild.finished, true);
  const { clock, lost } = JSON.parse(readFileSync(path.join(looked.cwd, 'wave/recording/recording.json'), 'utf8'));
  assert.match(told(), /It passes every check\. This was try 2\.[^]*Still to improve:[^]*answers to the mouse/, `the original was recorded on the ${clock} clock, visits lost: ${JSON.stringify(lost)}\n${told()}`);
  assert.doesNotMatch(told(), /filmed once more after you stop/);
  assert.equal(JSON.parse(good.out).rebuild.rounds, 2);
  assert.match(told(), /is it a different design\?/);
  assert.ok(existsSync(path.join(looked.cwd, 'wave/rebuild/main.js')));
});

test('the one command: says what it will spend, rebuilds, keeps only sentences that name real facts', async () => {
  const told = JSON.stringify({ originalSubject: 'a sheet', yourSubject: 'a knot', effect: [{ says: 'It is drawn with three.js.', facts: ['f2'] }, { says: 'It uses magic.', facts: ['f999'] }, { says: 'It has no source.', facts: [] }], done: true });
  const r = await unshade([`${pages.url}/three-wave.html`, '--no-open'], { plan: [{ write: { 'rebuild/main.js': turning, 'rebuild/notes.json': told } }] });
  assert.equal(r.code, 0, r.err);
  assert.match(r.err + r.out, /your own Claude plan/);
  assert.match(r.out, /See it with: node \S*bin\/unshade\.js open unshade-127\.0\.0\.1/);
  const folder = path.join(r.cwd, 'unshade-127.0.0.1');
  assert.deepEqual(JSON.parse(readFileSync(path.join(folder, 'rebuild.json'), 'utf8')).notes.effect, [{ says: 'It is drawn with three.js.', facts: ['f2'] }]);
  const page = readFileSync(path.join(folder, 'index.html'), 'utf8');
  assert.match(page, /It is drawn with three\.js\./);
  assert.doesNotMatch(page, /magic|no source/);
  assert.ok(page.includes(`data-command="node ${bin}"`), 'the page names the command as it was started');
});

test('without Claude Code the recording and a brief are kept, with an own exit code', async () => {
  const r = await unshade([`${pages.url}/three-wave.html`, '--no-open'], { env: { UNSHADE_CLAUDE: '/nowhere/claude' } });
  assert.equal(r.code, 16);
  assert.match(r.err, /Claude Code was not found/);
  for (const f of ['index.html', 'work/brief.md']) assert.ok(existsSync(path.join(r.cwd, 'unshade-127.0.0.1', f)), f);
});

test('mistakes are answered in one line with the next step, never with a stack', async () => {
  const taken = fresh();
  mkdirSync(path.join(taken, 'mine'));
  writeFileSync(path.join(taken, 'mine/letter.txt'), 'dear');
  const all = await Promise.all([
    unshade([]), unshade(['look']), unshade(['look', 'file:///etc/passwd']), unshade(['fly', 'x']), unshade(['look', 'http://127.0.0.1:9/', '--canvas', 'two']),
    unshade(['look', 'http://127.0.0.1:9/']), unshade(['open', 'nothing-here']), unshade(['look', 'http://127.0.0.1:9/', '--out', 'mine'], { cwd: taken }), unshade(['look', 'http://127.0.0.1:9/', '--json']),
  ]);
  assert.deepEqual(all.map((r) => r.code), [2, 2, 2, 2, 2, 11, 2, 2, 11]);
  for (const r of all) assert.doesNotMatch(r.err + r.out, /\bat .*\.js:\d+/);
  assert.equal(readFileSync(path.join(taken, 'mine/letter.txt'), 'utf8'), 'dear');
  assert.equal(JSON.parse(all[8].out).error.kind, 'did-not-load');
  const [help, version] = await Promise.all([unshade(['--help']), unshade(['--version'])]);
  assert.deepEqual([help.code, version.code, version.out.trim()], [0, 0, '0.1.2']);
  for (const word of ['look', 'check', 'open', '--json', '--canvas', '--click', '--out']) assert.ok(help.out.includes(word), word);
  assert.match(help.out, /look ADDRESS .*needs no Claude/);
  assert.match(help.out, /Claude Code reads the page's shader code, with comments and long names removed, and stills of the film\.\s+It is told to copy no line, and a check compares its code with theirs\./);
  assert.match(help.out, /WebGL and WebGPU[^]*Not covered: 3D made with CSS, SVG, video, a canvas drawn in a worker,\s+and a frame from another site\./);
});

test('the skill tells the truth about the answer and the exit codes', () => {
  const skill = readFileSync('skills/unshade/SKILL.md', 'utf8');
  const example = JSON.parse(/```json\n([\s\S]*?)```/.exec(skill)[1]);
  assert.deepEqual(Object.keys(JSON.parse(looked.out)), Object.keys(example));
  assert.deepEqual(Object.keys(JSON.parse(looked.out).facts[0]), Object.keys(example.facts[0]));
  const codes = [...readFileSync('src/trouble.js', 'utf8').matchAll(/: \[(\d+), '/g)].map((m) => m[1]);
  const told = [...skill.matchAll(/^\| ([\d, ]+) \|/gm)].flatMap((m) => m[1].split(', '));
  for (const c of codes) assert.ok(told.includes(c), `exit code ${c} is not explained`);
});

test('an address that fails leaves a page with the reason, and the same folder can be used again', async () => {
  const first = await unshade(['look', 'http://127.0.0.1:9/', '--out', 'mine']);
  assert.equal(first.code, 11);
  const page = readFileSync(path.join(first.cwd, 'mine/index.html'), 'utf8');
  assert.match(page, /Nothing was recorded[^]*did not load/);
  const again = await unshade(['look', `${pages.url}/three-wave.html`, '--out', 'mine'], { cwd: first.cwd });
  assert.equal(again.code, 0, again.err);
  assert.equal(existsSync(path.join(first.cwd, 'mine/failure.json')), false);
});

test('--out never touches a folder with somebody\'s own files in it, and takes one that a stopped run left', async () => {
  const cwd = fresh(), mine = path.join(cwd, 'mine');
  mkdirSync(mine);
  writeFileSync(path.join(mine, 'failure.json'), '{"tests": 3}');
  writeFileSync(path.join(mine, 'index.html'), 'my page');
  const refused = await unshade(['look', 'http://127.0.0.1:9/', '--out', 'mine'], { cwd });
  assert.equal(refused.code, 2);
  assert.equal(readFileSync(path.join(mine, 'index.html'), 'utf8'), 'my page');
  assert.equal((await unshade(['look', 'http://127.0.0.1:9/', '--out', 'other'], { cwd })).code, 11);
  writeFileSync(path.join(cwd, 'other/notes.txt'), 'mine');
  assert.equal((await unshade(['look', 'http://127.0.0.1:9/', '--out', 'other'], { cwd })).code, 2);
  const child = spawn(process.execPath, [bin, 'look', `${pages.url}/three-wave.html`, '--out', 'cut'], { cwd, stdio: 'ignore' });
  while (!existsSync(path.join(cwd, 'cut/.gitignore'))) await new Promise((ok) => setTimeout(ok, 20));
  child.kill('SIGTERM');
  await new Promise((ok) => child.once('exit', ok));
  assert.equal((await unshade(['look', 'http://127.0.0.1:9/', '--out', 'cut'], { cwd })).code, 11);
});

test('the last line names the command as it was started: npx with the address of the code, npx with the name, or installed', async () => {
  const cwd = fresh();
  cpSync(path.join(looked.cwd, 'wave'), path.join(cwd, 'wave'), { recursive: true });
  const through = (about) => {
    const home = path.join(fresh(), about ? '_npx/0123abcd' : 'lib'), as = path.join(home, 'node_modules/.bin/unshade');
    mkdirSync(path.dirname(as), { recursive: true });
    if (about) writeFileSync(path.join(home, 'package.json'), JSON.stringify(about));
    symlinkSync(bin, as);
    return unshade(['check', 'wave'], { cwd, as, env: { CHROME_PATH: '/nowhere/chrome' } });
  };
  const told = await Promise.all([
    through({ dependencies: { unshade: 'github:romiluz13/unshade' }, _npx: { packages: ['github:romiluz13/unshade'] } }),
    through({ dependencies: { unshade: '^0.1.0' }, _npx: { packages: ['unshade'] } }), through({ dependencies: { unshade: '^0.1.0' } }), through(null),
  ]);
  assert.deepEqual(told.map((r) => /See it with: (.*)/.exec(r.out)?.[1]), ['npx --allow-git=root github:romiluz13/unshade open wave', 'npx unshade open wave', 'npx unshade open wave', 'unshade open wave']);
});

test('a folder name cannot run anything when a shown command is pasted into a shell', async () => {
  const cwd = fresh(), name = "it's $(touch PWNED) `touch PWNED`", tools = fresh();
  const r = await unshade(['look', `${pages.url}/marked.html`, '--out', name], { cwd });
  assert.equal(r.code, 0, r.err);
  writeFileSync(path.join(tools, 'node'), '#!/bin/sh\nfor a in "$@"; do echo "$a"; done\n', { mode: 0o755 });
  const brief = readFileSync(path.join(cwd, name, 'work/brief.md'), 'utf8');
  for (const [command, folder] of [[/See it with: (.*)/.exec(r.out)[1], name], [/run `(.*)`\. It opens your page/.exec(brief)[1], realpathSync(path.join(cwd, name))]]) {
    const pasted = spawnSync('/bin/sh', ['-c', command], { cwd, encoding: 'utf8', env: { PATH: `${tools}:${process.env.PATH}` } });
    assert.equal(pasted.stdout.trim().split('\n').at(-1), folder, command);
  }
  assert.equal(existsSync(path.join(cwd, 'PWNED')), false);
});

test('stopping the command stops Claude Code too', async () => {
  const cwd = fresh(), file = path.join(cwd, 'pid'), plan = path.join(cwd, '.plan.json');
  writeFileSync(plan, JSON.stringify([{ hang: file }]));
  const child = spawn(process.execPath, [bin, `${pages.url}/three-wave.html`, '--no-open'], { cwd, stdio: 'ignore', env: { ...process.env, UNSHADE_CLAUDE: `${process.execPath} ${path.resolve('test/helpers/stand-in.js')}`, STAND_IN_PLAN: plan } });
  const ended = new Promise((ok) => child.once('exit', ok));
  while (!existsSync(file) || !readFileSync(file, 'utf8')) await new Promise((ok) => setTimeout(ok, 100));
  child.kill('SIGTERM');
  assert.equal(await ended, 143);
  await new Promise((ok) => setTimeout(ok, 500));
  assert.throws(() => process.kill(+readFileSync(file, 'utf8'), 0));
});

test('checking a rebuild without Chrome says so', async () => {
  const cwd = fresh();
  cpSync(path.join(looked.cwd, 'wave'), path.join(cwd, 'wave'), { recursive: true });
  const r = await unshade(['check', 'wave'], { cwd, env: { CHROME_PATH: '/nowhere/chrome' } });
  assert.equal(r.code, 10, r.err);
});
