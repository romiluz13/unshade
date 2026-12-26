import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { forShell, workIn } from './agent.js';
import { prepareWork } from './brief.js';
import { factsOf } from './facts.js';
import { check, rebuild } from './rebuild.js';
import { record } from './record.js';
import { show, writeFailure, writePage } from './show/show.js';
import { Trouble } from './trouble.js';

const HELP = `unshade: see how a 3D website was made, and get a small working rebuild of the effect with new content.

  unshade ADDRESS          record the page, explain it, and let Claude Code rebuild the effect
  unshade look ADDRESS     record and measure only, and write a brief for any coding agent; needs no Claude
  unshade check FOLDER     film and test a rebuild made in FOLDER/work/rebuild
  unshade open FOLDER      show a result in your browser (runs until you press Ctrl-C)

  --out FOLDER             where to put the result (default: unshade-SITE)
  --canvas N               study canvas number N of the page instead of the one that moves most
  --click "TEXT"           press the button with this text first
  --json                   print the result as JSON
  --no-open                do not open a browser at the end
  --help, --version

The rebuild uses your own Claude plan. Nothing is sent to us.
To learn the technique, Claude Code reads the page's shader code, with comments and long names removed, and stills of the film.
It is told to copy no line, and a check compares its code with theirs.

It measures canvases drawn with WebGL and WebGPU. Not covered: 3D made with CSS, SVG, video, a canvas drawn in a worker,
and a frame from another site.
`;
// What to type to run this again: from a checkout, through npx, or installed.
// npx may have been given the address of the code instead of the name, and writes down which. From version 12 it
// fetches from an address only when told that it may.
const typed = (near = path.relative('', process.argv[1] ?? '')) => {
  const at = process.argv[1] ?? '', npx = /^.*[\\/]_npx[\\/][^\\/]+/.exec(at)?.[0];
  if (at.endsWith('.js')) return `node ${forShell(near)}`;
  const from = npx && (read(path.join(npx, 'package.json'))?._npx?.packages?.[0] ?? 'unshade');
  return npx ? `npx ${/^git/.test(from) ? '--allow-git=root ' : ''}${from}` : 'unshade';
};
// The same, for reading from another folder.
const always = () => typed(process.argv[1]);
const COMMANDS = ['look', 'check', 'open'];
const OPTIONS = { out: { type: 'string' }, canvas: { type: 'string' }, click: { type: 'string' }, json: { type: 'boolean' }, 'no-open': { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } };

const usage = (detail) => new Trouble('usage', detail);

function understand(args) {
  let parsed;
  try { parsed = parseArgs({ args, options: OPTIONS, allowPositionals: true }); } catch (e) { throw usage(e.message.split('\n')[0]); }
  const { values, positionals: words } = parsed;
  if (values.help || values.version) return { values };
  const verb = COMMANDS.includes(words[0]) ? words.shift() : 'rebuild';
  if (words.length !== 1) throw usage(words.length ? `I do not know "${words[0]}".` : `${verb === 'check' || verb === 'open' ? 'A folder' : 'An address'} is missing.`);
  if (values.canvas !== undefined && !/^[1-9]\d?$/.test(values.canvas)) throw usage('--canvas needs a number.');
  return { verb, what: words[0], values };
}

function address(text) {
  let url;
  try { url = new URL(/^[a-z][\w+.-]*:/i.test(text) && !/^[\w.-]+:\d+(\/|$)/.test(text) ? text : `https://${text}`); } catch { throw usage(`"${text}" is not an address.`); }
  if (!/^https?:$/.test(url.protocol)) throw usage('Only http and https addresses can be opened.');
  return url;
}

const recordedIn = (folder) => existsSync(path.join(folder, 'recording/recording.json'));
const MARK = '# Made by unshade. Nothing in here is for publishing.\n*\n';
const WRITTEN = ['_show', 'failure.json', 'index.html', 'recording'];
// A folder may be used again when we made it, nothing was recorded in it, and nobody has put anything else there.
const oursOnly = (folder) => {
  const ignore = path.join(folder, '.gitignore');
  return existsSync(ignore) && readFileSync(ignore, 'utf8') === MARK && !recordedIn(folder) && readdirSync(folder).every((f) => ['.gitignore', '.DS_Store', ...WRITTEN].includes(f));
};
const failedIn = (folder) => existsSync(path.join(folder, 'failure.json')) && oursOnly(folder);

function newFolder(url, wanted) {
  const base = path.resolve(wanted ?? `unshade-${url.hostname.replace(/[^\w.-]/g, '')}`);
  const free = (f) => !existsSync(f) || oursOnly(f) || (wanted && !readdirSync(f).length);
  let folder = base;
  if (wanted) { if (!free(base)) throw usage(`${wanted} already has something in it.`); } else for (let i = 2; !free(folder); i++) folder = `${base}-${i}`;
  mkdirSync(folder, { recursive: true });
  for (const f of WRITTEN) rmSync(path.join(folder, f), { recursive: true, force: true });
  writeFileSync(path.join(folder, '.gitignore'), MARK);
  return realpathSync(folder);
}

function oldFolder(name) {
  const folder = path.resolve(name);
  if (!recordedIn(folder)) throw usage(`There is no recording in ${name}.`);
  return realpathSync(folder);
}

const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);

function answer(folder) {
  const r = read(path.join(folder, 'recording/recording.json')), result = read(path.join(folder, 'rebuild.json'));
  return { folder, address: r.address, engine: r.engine, canvas: r.target.kind, ...factsOf(r), rebuild: result && { finished: result.finished, checks: result.checks, notes: result.notes, rounds: result.rounds.length, tokens: result.tokens } };
}

async function present(folder, browse) {
  if (recordedIn(folder)) writePage(folder, always());
  const server = await show(folder);
  console.log(`\n${server.url}\nPress Ctrl-C to stop.`);
  if (browse) {
    const [opener, ...rest] = { darwin: ['open'], win32: ['cmd', '/c', 'start', ''] }[process.platform] ?? ['xdg-open'];
    spawn(opener, [...rest, server.url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  }
  await new Promise((ok) => { for (const s of ['SIGINT', 'SIGTERM']) process.once(s, ok); });
  await server.close();
}

async function carryOut({ verb, what, values }, tell, state) {
  if (verb === 'open') {
    const failed = path.resolve(what);
    await present(failedIn(failed) ? realpathSync(failed) : oldFolder(what), !values['no-open']);
    return;
  }
  if (verb === 'check') {
    state.folder = oldFolder(what);
    const result = await check(state.folder, { tell });
    writePage(state.folder, always());
    if (!result.finished) throw new Trouble('not-passed', `What to change is in ${path.relative('', path.join(workIn(state.folder), 'feedback.md'))}.`);
    return;
  }
  const url = address(what), folder = newFolder(url, values.out);
  state.folder = folder;
  const from = path.join(folder, 'recording');
  const recording = await record(url.href, from, { canvas: values.canvas && Number(values.canvas), click: values.click, tell }).catch((e) => {
    const { kind = 'unexpected', message, next = '' } = e, failure = { address: url.href, kind, message, next };
    writeFileSync(path.join(folder, 'failure.json'), JSON.stringify(failure, null, 1));
    writeFailure(folder, failure);
    throw e;
  });
  const brief = () => prepareWork(recording, from, workIn(folder), { command: `${always()} check`, folder });
  brief();
  writePage(folder, always());
  if (verb === 'look') return;
  tell('Now the rebuild. It runs on your own Claude plan and usually takes 5 to 15 minutes.');
  tell(`Claude Code may read and write only in ${path.relative('', workIn(folder)) || '.'}. Your own Claude instructions load as well.`);
  try {
    const result = await rebuild(folder, { tell });
    if (!result.finished) throw new Trouble('not-passed');
    if (result.stopped) tell(`${result.stopped} The rebuild from round ${result.used} had passed its checks, so that is the result.`);
  } catch (e) {
    if (e.kind === 'no-claude') brief();
    throw e;
  } finally { writePage(folder, always()); }
}

export async function command(args) {
  const json = args.includes('--json'), state = {};
  const tell = (line) => process.stderr.write(`${line}\n`);
  let trouble = null, asked;
  try {
    asked = understand(args);
    if (asked.values.help) { process.stdout.write(HELP); return 0; }
    if (asked.values.version) { console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version); return 0; }
    await carryOut(asked, tell, state);
  } catch (e) {
    if (!(e instanceof Trouble) && process.env.UNSHADE_DEBUG) throw e;
    trouble = e instanceof Trouble ? e : { kind: 'unexpected', code: 1, message: `Something unexpected happened: ${String(e.message).split('\n')[0]}`, next: 'Set UNSHADE_DEBUG=1 to see where.' };
  }
  const recorded = state.folder && recordedIn(state.folder);
  if (json) {
    const { kind, code, message, next } = trouble ?? {};
    console.log(JSON.stringify({ ok: !trouble, ...(recorded ? answer(state.folder) : {}), ...(trouble ? { error: { kind, code, message, next } } : {}) }, null, 1));
    return trouble?.code ?? 0;
  }
  if (trouble) process.stderr.write(`\n${trouble.message}\n${trouble.next}\n`);
  if (recorded) {
    const shown = path.relative('', state.folder) || '.';
    if (process.stdout.isTTY && !asked.values['no-open'] && asked.verb !== 'check') await present(state.folder, true);
    else console.log(`${trouble ? 'What was found is kept' : 'Done'}. See it with: ${typed()} open ${forShell(shown)}`);
  }
  return trouble?.code ?? 0;
}
