import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// On exit and not in an after hook, so the folders also go when a hook or a test has failed.
const made = [];
const remove = (folder) => rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
process.on('exit', () => made.forEach(remove));

// A run that is stopped or killed never exits that way, so the next one removes its folders. The number in a name is its maker.
const gone = (pid) => { try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; } };
for (const name of readdirSync(tmpdir())) {
  const maker = /^unshade-[a-z]+-(\d+)-\w{6}$/.exec(name)?.[1];
  if (maker && gone(+maker)) remove(path.join(tmpdir(), name));
}

export function temp(name) {
  const folder = mkdtempSync(path.join(tmpdir(), `unshade-${name}-${process.pid}-`));
  made.push(folder);
  return folder;
}
