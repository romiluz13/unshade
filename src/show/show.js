import { cpSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { factsOf, proofOf } from '../facts.js';
import { serve } from '../serve.js';
import { faults } from '../verdict.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const REELS = [['rest', 'Untouched', 500], ['mouse', 'Mouse', 400], ['quick', 'Mouse, close up', 100], ['scroll', 'Scrolling', 500]];
const SHOWN = 1500;

const partLink = (id) => `<a class="part" href="#${esc(id)}">${esc(id.slice(1))}</a>`;

function evidence(r, at) {
  const value = JSON.stringify(proofOf(r, at), (k, v) => (k === 'sha256' ? `${String(v).slice(0, 12)}...` : v), 1).replace(/\[\s+([^[\]{}]*?)\s+\]/g, (_, l) => `[${l.replace(/\s+/g, ' ')}]`);
  const program = /^programs\/(\d+)/.exec(at) && r.programs[+at.split('/')[1]];
  const files = program ? [['Vertex shader', program.vertex], ['Fragment shader', program.fragment], ['Shader', program.code]].filter(([, f]) => f) : [];
  return `<p class="where">recording.json, ${esc(at)}${files.map(([n, f]) => ` <a href="recording/${esc(f)}" target="_blank">${n}</a>`).join('')}</p>
<pre tabindex="0">${esc(value.slice(0, SHOWN))}${value.length > SHOWN ? '\n(cut here, the file has all of it)' : ''}</pre>`;
}

function verdict(result) {
  const { checks } = result;
  const words = { broken: ['It does not open without errors.'], still: ['Nothing in it moves.'], asked: ['It asked for something outside its own folder.'], untold: ['It came without a description of itself.'], copied: checks.copies.map((c) => `${c.file}${c.line ? `, line ${c.line}` : ''}: ${c.what}`) };
  const wrong = faults(checks, result.notes).flatMap((f) => words[f]);
  if (result.finished && !wrong.length) return '<p id="verdict">The rebuild opens, moves and stays inside its own files. Whether it is the same effect is for you to judge.</p>';
  return `<div id="verdict" class="red"><p><strong>This rebuild did not pass.</strong> It is shown so you can see how far it got.</p><ul>${wrong.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>`;
}

function copyCheck({ checks }) {
  const { copies, compared, sharedNumbers } = checks;
  if (!compared) return '';
  return `<section aria-labelledby="copy"><h2 id="copy">${copies.length ? 'Copied code or files were found' : 'No copied code or files found'}</h2>
<p>We compared ${esc(compared.files)} files of the rebuild with ${esc(compared.shaders)} shader programs, ${esc(compared.scripts)} of the page's scripts and the fingerprints of ${esc(compared.recordedFiles)} files the page loaded. This is not legal advice, and it does not judge whether the two designs look alike.</p>
${sharedNumbers?.length ? `<p>Unusual numbers that both sides use: ${sharedNumbers.slice(0, 40).map((x) => `<code>${esc(x)}</code>`).join(' ')}</p>` : ''}</section>`;
}

function explanation(result, facts) {
  const lines = Array.isArray(result?.notes?.effect) ? result.notes.effect : [];
  if (!lines.length) return '';
  const known = new Set(facts.map((f) => f.id));
  return `<section aria-labelledby="how"><h2 id="how">How it works</h2>
<p class="aside">Written by an AI from the facts below. The numbers show what it used, not that it is right.</p>
<p class="told">${lines.map((l) => `${esc(l.says)} ${l.facts.filter((id) => known.has(id)).map(partLink).join(' ')}`).join(' ')}</p></section>`;
}

function page(run, command) {
  const read = (f) => (existsSync(path.join(run, f)) ? JSON.parse(readFileSync(path.join(run, f), 'utf8')) : null);
  const r = read('recording/recording.json'), result = read('rebuild.json');
  const { facts, unseen } = factsOf(r);
  const host = new URL(r.address).host;
  const reels = REELS.filter(([k]) => r.film[k]?.length);
  // A frame with more in it makes a larger file. Some effects are an empty screen until the mouse moves.
  const fullest = (k) => Math.max(0, ...(r.film[k] ?? []).map((f) => statSync(path.join(run, 'recording', f)).size));
  const first = fullest('mouse') > fullest('rest') * 1.25 ? 'mouse' : reels[0]?.[0];
  const groups = [...Map.groupBy(facts, (f) => f.group)];
  const ratio = r.film.rest.length ? `${Math.round(r.target.shown.width)} / ${Math.round(r.target.shown.height)}` : '16 / 9';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>How ${esc(host)} does it</title><link rel="icon" href="data:,"><link rel="stylesheet" href="_show/show.css"><script src="_show/film.js" defer></script></head>
<body><main>
<header><h1>How ${esc(host)} does it</h1>
<p><a href="${esc(r.address)}" target="_blank" rel="noreferrer noopener">Open the live site</a></p>
${result ? verdict(result) : '<p id="verdict">Nothing was rebuilt. This is the recording and what was measured in it.</p>'}</header>

<section id="stage" class="${result ? 'two' : 'one'}" aria-label="${result ? 'Original and rebuild, side by side' : 'The original, filmed'}">
<figure id="film"><div class="screen"><img src="recording/${esc(r.film[first]?.[0])}" alt="The original, filmed on this computer" style="aspect-ratio:${ratio}"></div>
<figcaption><strong>The original, on film.</strong> ${esc((result?.notes?.originalSubject ?? '').replace(/[^.!?]$/, '$&.'))}</figcaption>
<form id="controls" aria-label="Film controls"><div class="buttons"><button type="button" id="back">Step back</button><button type="button" id="play">Play</button><button type="button" id="next">Step on</button></div>
<fieldset class="reels"><legend>What we did while filming</legend>${reels.map(([k, name, ms]) => `<label><input type="radio" name="reel" value="${k}" data-ms="${ms}" data-files="${esc(r.film[k].join(' '))}"${k === first ? ' checked' : ''}> ${name}</label>`).join('')}</fieldset></form></figure>
${result ? `<figure id="rebuild"><p id="alone" class="red" hidden>You opened this file by itself, and the rebuild cannot run that way. In a terminal, run <code data-command="${esc(command)}"></code></p><div class="screen"><iframe data-src="rebuild/index.html" sandbox="allow-scripts" title="The rebuild, running" style="aspect-ratio:${ratio}"></iframe></div>
<figcaption><strong>The rebuild, running.</strong> ${esc((result.notes?.yourSubject ?? '').replace(/[^.!?]$/, '$&.'))}${first === 'mouse' ? ' Hold the mouse button and drag across it.' : ''} <button type="button" id="big">Fill the screen</button></figcaption></figure>` : ''}
</section>

${explanation(result, facts)}
<section aria-labelledby="facts"><h2 id="facts">What was measured</h2>
<p class="aside">Read from the recording by code, not by an AI. Open a line to see where it comes from.</p>
${groups.map(([name, list]) => `<h3>${esc(name)}</h3><ol class="facts">${list.map((f) => `<li id="${f.id}"><details><summary><span class="part">${f.id.slice(1)}</span><span>${esc(f.says)}</span></summary>${f.proof.map((at) => evidence(r, at)).join('')}</details></li>`).join('')}</ol>`).join('\n')}</section>

<section class="unseen" aria-labelledby="unseen"><h2 id="unseen">What could not be seen</h2><ul>${unseen.map((u) => `<li>${esc(u)}</li>`).join('')}</ul></section>
${result ? copyCheck(result) : ''}
<footer><p>The film and the recording show somebody else's work. They are for your own study on this computer. Please do not publish them.</p></footer>
</main></body></html>
`;
}

// The page's own looks go into the folder, so that they are there when somebody opens the file by hand.
function write(run, text) {
  for (const f of ['show.css', 'film.js', 'fonts']) cpSync(new URL(f, import.meta.url), path.join(run, '_show', f), { recursive: true });
  writeFileSync(path.join(run, 'index.html'), text);
}

// What a person finds in the folder when nothing could be recorded.
export const writeFailure = (run, { address, message, next }) => write(run, `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Nothing was recorded</title><link rel="icon" href="data:,"><link rel="stylesheet" href="_show/show.css"></head>
<body><main><header><h1>Nothing was recorded</h1>
<p><a href="${esc(address)}" target="_blank" rel="noreferrer noopener">${esc(address)}</a></p>
<p id="verdict" class="red">${esc(message)}</p><p>${esc(next)}</p></header></main></body></html>
`);

// The command is the one that starts this tool, for the reader of a page opened by hand.
export const writePage = (run, command = 'npx unshade') => write(run, page(run, command));

const PAGE = "default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const REBUILD = "default-src 'self' blob: data: 'unsafe-inline'; connect-src 'self' blob: data:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox allow-scripts";

// A picture may hold scripts, and opened as a page it would run them.
const PICTURE = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";

// No policy stops these three, so they are taken away before the rebuild's own code runs.
const CLOSED = '<!doctype html><script>for (const k of ["RTCPeerConnection", "webkitRTCPeerConnection", "WebTransport"]) delete window[k]</script>';

// Everything comes from one server on this computer. The rebuild gets an origin of its own, so it can read its files and nothing else.
export async function show(run) {
  const server = await serve(run, {
    mounts: { '/_show/': fileURLToPath(new URL('.', import.meta.url)) },
    before: (asked, file) => (asked.startsWith('/rebuild/') && file.endsWith('.html') ? CLOSED : ''),
    headers: (asked, file) => (asked.startsWith('/rebuild/') ? { 'content-security-policy': file.endsWith('.svg') ? PICTURE : REBUILD, 'access-control-allow-origin': '*' } : { 'content-security-policy': PAGE, 'referrer-policy': 'no-referrer' }),
  });
  return { ...server, url: `${server.url}/index.html` };
}
