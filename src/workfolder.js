import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { KINDS_OF_FILE, ORDERS } from './names.js';

const OWN = new RegExp(`^rebuild/(?!vendor/)([\\w-]+/)*[\\w-]+(\\.[\\w-]+)*\\.(${KINDS_OF_FILE})$`);
const hash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

function walk(root, inside = '') {
  return readdirSync(path.join(root, inside)).flatMap((name) => {
    const rel = inside ? `${inside}/${name}` : name;
    const s = lstatSync(path.join(root, rel));
    if (name.startsWith('.') || !(s.isDirectory() || s.isFile())) return [{ rel, odd: true }];
    return s.isDirectory() ? walk(root, rel) : [{ rel }];
  });
}

export function sealWork(work) {
  return Object.fromEntries(walk(work).map(({ rel }) => [rel, hash(path.join(work, rel))]));
}

// Anything the agent was not meant to leave behind is deleted before the next round can load it.
export function sweepWork(work, seal) {
  const files = walk(work);
  const removed = files.filter(({ rel, odd }) => odd || (!(rel in seal) && (!OWN.test(rel) || ORDERS.test(rel)))).map((f) => f.rel);
  for (const rel of removed) rmSync(path.join(work, rel), { recursive: true, force: true });
  const here = new Set(files.map((f) => f.rel));
  const changed = Object.keys(seal).filter((rel) => (!OWN.test(rel) || ORDERS.test(rel)) && (!here.has(rel) || hash(path.join(work, rel)) !== seal[rel]));
  return { removed, changed };
}
