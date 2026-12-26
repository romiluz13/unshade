import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// On exit and not in an after hook, so the folders also go when a hook or a test has failed.
const made = [];
process.on('exit', () => { for (const folder of made) rmSync(folder, { recursive: true, force: true, maxRetries: 5 }); });

export function temp(name) {
  const folder = mkdtempSync(path.join(tmpdir(), `unshade-${name}-`));
  made.push(folder);
  return folder;
}
