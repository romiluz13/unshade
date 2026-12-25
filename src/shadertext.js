import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ShaderChunk, ShaderLib } from 'three';
import { threeFolder } from './three.js';

const tidy = (line) => line.replace(/\s+/g, ' ').trim();
let library;

// Every line three.js itself puts into a shader.
function libraryLines() {
  if (library) return library;
  library = new Set();
  const add = (text) => { for (const l of text.split('\n')) if (/[\w]{2}/.test(l)) library.add(tidy(l.replace(/\/\/.*$/, ''))); };
  Object.values(ShaderChunk).forEach(add);
  for (const s of Object.values(ShaderLib)) { add(s.vertexShader); add(s.fragmentShader); }
  const build = readFileSync(path.join(threeFolder, 'build/three.module.js'), 'utf8');
  for (const [, , s] of build.matchAll(/(['"`])((?:#define|uniform|attribute|varying|precision|in|out|layout|struct|vec[234]|float)[^'"`\n]{4,})\1/g)) add(s);
  return library;
}

// Minified shaders are one long line; a reader needs one statement per line.
function unfold(line) {
  let depth = 0, now = '';
  const out = [];
  for (const c of line) {
    if (c === '(') depth++;
    if (c === ')') depth--;
    now += c;
    if (!depth && (c === ';' || c === '{' || c === '}')) { out.push(now.trim()); now = ''; }
  }
  return [...out, now.trim()].filter(Boolean);
}

// WGSL comments nest, so the end of an inner one does not end the outer one.
function unnest(text) {
  let out = '', deep = 0;
  for (let i = 0; i < text.length; i++) {
    const two = text.slice(i, i + 2);
    if (two === '//' && !deep) { while (i < text.length && text[i] !== '\n') i++; out += '\n'; }
    else if (two === '/*') { deep++; i++; }
    else if (two === '*/' && deep) { deep--; i++; out += ' '; }
    else if (!deep) out += text[i];
  }
  return out;
}

// What stands between #if 0 and its #endif is never compiled, so it can say anything.
function live(lines) {
  let dead = 0;
  return lines.filter((l) => {
    if (dead) { if (/^#\s*if/.test(l)) dead++; else if (/^#\s*endif/.test(l)) dead--; else if (dead === 1 && /^#\s*el(se|if)/.test(l)) dead = 0; return false; }
    if (/^#\s*if\s+(0|false)\s*$/.test(l)) { dead = 1; return false; }
    return true;
  });
}
// Code never has three words in a row with nothing but spaces between them, not counting words of the language itself.
const LANGUAGE = new RegExp(`^(${['const|in|out|inout|uniform|attribute|varying|flat|smooth|centroid|invariant|layout|highp|mediump|lowp|precision|struct|void|u?int|float|bool|double|[iub]?vec[234]|mat[234](x[234])?|[iu]?sampler\\w+',
  'return|if|else|for|while|do|switch|case|default|break|continue|discard|define|defined|ifdef|ifndef|elif|undef|endif|override|enable|requires|fn|let|var|alias|loop|continuing'].join('|')})$`);
const prose = (line) => line.replace(/^#\s*\w+/, '').split(/[^\w\s']+/).some((part) => {
  let row = 0;
  return part.trim().split(/\s+/).some((w) => (row = !/^[A-Za-z]/.test(w) ? 0 : LANGUAGE.test(w) ? row : row + 1) >= 3);
});
// A shader may be one long line. Then only the statement with the words in it goes.
const spoken = (line) => (!prose(line) ? [line] : line.startsWith('#') ? [] : unfold(line).filter((l) => !prose(l)));

// Page text is data. Comments, messages and library parts go, and a name too long to be a name becomes name_N.
export function cleanShader(text, language) {
  const known = libraryLines();
  const names = new Map();
  let lines = (language === 'wgsl' ? unnest(text) : text).replace(/\/\*[\s\S]*?(\*\/|$)|\/\/[^\n]*/g, ' ').replace(/"[^"\n]*"?/g, '""').split('\n').map(tidy)
    .filter((l) => l && !/^#(line|error|pragma|version|extension)\b/.test(l) && !/^#define SHADER_(NAME|TYPE)\b/.test(l));
  lines = live(lines).flatMap(spoken);
  const mark = lines.map((l) => (/\w{2}/.test(l) ? known.has(l) : null));
  const near = (i, d) => { for (let k = i + d; k >= 0 && k < mark.length; k += d) if (mark[k] !== null) return mark[k]; return false; };
  const theirs = mark.map((m, i) => (m === null ? near(i, -1) && near(i, 1) : m));
  const out = [];
  let skipped = 0;
  const flush = () => { if (skipped) out.push(`// ${skipped} standard three.js lines left out here`); skipped = 0; };
  lines.forEach((l, i) => { if (theirs[i]) skipped++; else { flush(); out.push(l); } });
  flush();
  return out.flatMap((l) => (l.length > 160 && !l.startsWith('#') ? unfold(l) : [l])).join('\n').replace(/\b[A-Za-z_]\w{32,}\b/g, (n) => { if (!names.has(n)) names.set(n, `name_${names.size + 1}`); return names.get(n); });
}
