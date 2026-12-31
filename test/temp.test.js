import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { temp } from './helpers/temp.js';

// A test run of its own, in its own temporary folder, that makes one folder and then stays until it is killed.
async function run(t, TMPDIR) {
  const child = spawn(process.execPath, ['--input-type=module', '-e', "const { temp } = await import('./test/helpers/temp.js'); console.log(temp('one')); setInterval(() => {}, 1000);"], { env: { ...process.env, TMPDIR } });
  const folder = await new Promise((ok) => child.stdout.once('data', (d) => ok(`${d}`.trim())));
  const kill = () => new Promise((ok) => { if (child.exitCode ?? child.signalCode) return ok(); child.once('exit', ok); child.kill('SIGKILL'); });
  t.after(kill);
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
