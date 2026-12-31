import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { temp } from './helpers/temp.js';

// A test run of its own, in its own temporary folder, that makes one folder and then stays until it is killed.
async function run(t, TMPDIR) {
  const child = spawn(process.execPath, ['--input-type=module', '-e', "const { temp } = await import('./test/helpers/temp.js'); console.log(temp('one')); setInterval(() => {}, 1000);"], { env: { ...process.env, TMPDIR } });
  const ended = new Promise((ok) => child.once('exit', ok));
  const kill = () => { child.kill('SIGKILL'); return ended; };
  t.after(kill);
  let said = '';
  child.stderr.on('data', (d) => { said += d; });
  const folder = await new Promise((ok, no) => {
    child.stdout.once('data', (d) => ok(`${d}`.trim()));
    ended.then(() => no(new Error(said)));
  });
  return { folder, kill };
}

test('what a killed test run left behind is removed by the next one, and nothing else is', { timeout: 30000 }, async (t) => {
  const place = temp('sweep'), theCommands = path.join(place, 'unshade-browser-a1b2c3');
  mkdirSync(theCommands);
  const killed = await run(t, place), running = await run(t, place);
  await killed.kill();
  assert.equal(existsSync(killed.folder), true);
  await run(t, place);
  assert.equal(existsSync(killed.folder), false);
  assert.equal(existsSync(running.folder), true);
  assert.equal(existsSync(theCommands), true);
});

test('a leftover that cannot be removed does not stop the next run', { timeout: 30000 }, async (t) => {
  const dead = spawnSync(process.execPath, ['-e', '']).pid, place = temp('stuck');
  const locked = path.join(place, `unshade-old-${dead}-a1b2c3`, 'locked');
  mkdirSync(path.join(locked, 'inside'), { recursive: true });
  chmodSync(locked, 0o500);
  t.after(() => chmodSync(locked, 0o700));
  assert.equal(existsSync((await run(t, place)).folder), true);
});
