import { createRequire } from 'node:module';
import path from 'node:path';

// Where the installed three.js is.
export const threeFolder = path.resolve(path.dirname(createRequire(import.meta.url).resolve('three')), '..');
