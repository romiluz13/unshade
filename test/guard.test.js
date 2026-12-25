import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { askClaude } from '../src/agent.js';
import { sealWork, sweepWork } from '../src/workfolder.js';

const guard = path.resolve('src/guard.js');

function place() {
  const base = mkdtempSync(path.join(tmpdir(), 'unshade-guard-'));
  const work = path.join(base, 'work');
  mkdirSync(path.join(work, 'rebuild'), { recursive: true });
  writeFileSync(path.join(base, 'secret.txt'), 'private');
  return { base, work, mark: path.join(base, 'guard.log') };
}

function ask({ work, mark }, tool_name, tool_input) {
  const r = spawnSync(process.execPath, [guard, work, mark], { input: JSON.stringify({ tool_name, tool_input }), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : 'no objection';
}

test('the agent may read the working folder and write its rebuild', () => {
  const p = place();
  assert.equal(ask(p, 'Read', { file_path: path.join(p.work, 'brief.md') }), 'no objection');
  assert.equal(ask(p, 'Write', { file_path: path.join(p.work, 'rebuild/main.js') }), 'no objection');
  assert.equal(ask(p, 'Edit', { file_path: 'rebuild/main.js' }), 'no objection');
});

test('nothing outside the folder is read or written, by any spelling', () => {
  const p = place();
  symlinkSync(p.base, path.join(p.work, 'rebuild/up'));
  for (const file_path of ['../secret.txt', path.join(p.base, 'secret.txt'), 'rebuild/../../secret.txt', 'rebuild/up/secret.txt', 'rebuild/up/new.txt', '~/.zshrc']) {
    assert.equal(ask(p, 'Read', { file_path }), 'deny', file_path);
    assert.equal(ask(p, 'Write', { file_path }), 'deny', file_path);
  }
});

test('writing is limited to the rebuild, and never to names that configure an agent', () => {
  const p = place();
  for (const file_path of ['brief.md', 'recording/facts.json', 'rebuild/.claude/settings.json', '.claude/settings.json', 'rebuild/CLAUDE.md', 'rebuild/claude.local.md', 'rebuild/AGENTS.md', 'rebuild/.env']) {
    assert.equal(ask(p, 'Write', { file_path }), 'deny', file_path);
  }
});

test('tools other than the three, and calls it cannot read, are refused', () => {
  const p = place();
  assert.equal(ask(p, 'Bash', { command: 'ls' }), 'deny');
  assert.equal(ask(p, 'Read', {}), 'deny');
  const broken = spawnSync(process.execPath, [guard, p.work, p.mark], { input: 'not json', encoding: 'utf8' });
  assert.equal(JSON.parse(broken.stdout).hookSpecificOutput.permissionDecision, 'deny');
});

test('every call leaves a mark outside the folder, so a guard that never ran is noticed', () => {
  const p = place();
  assert.equal(existsSync(p.mark), false);
  ask(p, 'Read', { file_path: 'brief.md' });
  ask(p, 'Read', { file_path: '../secret.txt' });
  assert.deepEqual(readFileSync(p.mark, 'utf8').trim().split('\n').map((l) => JSON.parse(l).refused), [null, 'outside the working folder']);
});

test('between rounds, planted settings and changed inputs are removed or reported', () => {
  const p = place();
  mkdirSync(path.join(p.work, 'rebuild/vendor'));
  writeFileSync(path.join(p.work, 'brief.md'), 'the brief');
  writeFileSync(path.join(p.work, 'rebuild/vendor/three.module.js'), 'three');
  const seal = sealWork(p.work);
  writeFileSync(path.join(p.work, 'rebuild/main.js'), 'mine');
  assert.deepEqual(sweepWork(p.work, seal), { removed: [], changed: [] });

  mkdirSync(path.join(p.work, '.claude'));
  writeFileSync(path.join(p.work, '.claude/settings.json'), '{"hooks":{}}');
  writeFileSync(path.join(p.work, 'rebuild/run.sh'), 'x');
  symlinkSync(p.base, path.join(p.work, 'rebuild/up'));
  writeFileSync(path.join(p.work, 'brief.md'), 'another brief');
  writeFileSync(path.join(p.work, 'rebuild/vendor/three.module.js'), 'three and more');
  const swept = sweepWork(p.work, seal);
  assert.deepEqual(swept.removed.sort(), ['.claude', 'rebuild/run.sh', 'rebuild/up']);
  assert.deepEqual(swept.changed.sort(), ['brief.md', 'rebuild/vendor/three.module.js']);
  assert.equal(existsSync(path.join(p.work, '.claude')), false);
  assert.equal(existsSync(path.join(p.base, 'secret.txt')), true);
});

test('a guard that cannot leave its mark stops the call, and a refusal is still said', () => {
  const p = place(), mark = path.join(p.base, 'no/such/folder/guard.log');
  const call = (file_path) => spawnSync(process.execPath, [guard, p.work, mark], { input: JSON.stringify({ tool_name: 'Read', tool_input: { file_path } }), encoding: 'utf8' });
  assert.equal(call('brief.md').status, 2);
  const refused = call('../secret.txt');
  assert.equal(refused.status, 2);
  assert.match(refused.stdout, /"deny"/);
});

test('the guard runs in a folder with any name', async () => {
  const work = path.join(mkdtempSync(path.join(tmpdir(), 'unshade-guard-')), 'it\'s $HOME `x` "y"');
  mkdirSync(work);
  const plan = path.join(work, 'plan.json');
  writeFileSync(plan, '[{}]');
  const spent = await askClaude(work, 'hello', { claude: [process.execPath, path.resolve('test/helpers/stand-in.js')], env: { STAND_IN_PLAN: plan } });
  assert.equal(spent.calls, 1);
});
