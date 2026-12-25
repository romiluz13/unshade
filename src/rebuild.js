import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { askClaude, workIn } from './agent.js';
import { prepareWork } from './brief.js';
import { checkCopies } from './copycheck.js';
import { factsOf } from './facts.js';
import { record } from './record.js';
import { serve } from './serve.js';
import { Trouble } from './trouble.js';
import { faults } from './verdict.js';
import { sealWork, sweepWork } from './workfolder.js';

const ROUNDS = 3;
const reacts = (r, to) => (r.draws?.[to] ?? r.draws?.rest) !== r.draws?.rest || r.programs.some((p) => p.values.some((v) => v.causes.includes(to)) || p.when.includes(to)) || r.moving.some((m) => m.causes.includes(to));

// Opens a rebuild the way the original was opened, in a browser that can reach nothing but its folder.
export async function film(folder, out) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const server = await serve(folder);
  try {
    const r = await record(`${server.url}/index.html`, out, { allow: (u) => u.startsWith(`${server.url}/`) || /^(data|blob):/.test(u), own: true });
    const picture = (f) => readFileSync(path.join(out, f)).toString('base64');
    return { recording: r, errors: r.errors, asked: r.blocked, moves: new Set([...r.film.rest, ...r.film.mouse].map(picture)).size > 1 };
  } catch (e) {
    if (!(e instanceof Trouble) || ['no-chrome', 'chrome-stopped'].includes(e.kind)) throw e;
    return { recording: null, errors: [...(e.errors ?? []), e.message], asked: e.blocked ?? [], moves: false };
  } finally {
    await server.close();
  }
}

function readNotes(work, original) {
  try {
    const n = JSON.parse(readFileSync(path.join(work, 'rebuild/notes.json'), 'utf8'));
    const line = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
    const known = new Set(factsOf(original).facts.map((f) => f.id));
    const told = (Array.isArray(n.effect) ? n.effect : []).slice(0, 12).map((s) => ({ says: line(s?.says, 400), facts: [s?.facts].flat().filter((f) => typeof f === 'string') }));
    const effect = told.filter((s) => s.says && s.facts.length && s.facts.every((f) => known.has(f)));
    return { originalSubject: line(n.originalSubject, 200), yourSubject: line(n.yourSubject, 200), effect, refused: told.length - effect.length, done: n.done === true };
  } catch { return null; }
}

function feedback(original, now, checks, notes, { n, passes, again }) {
  const say = {
    broken: () => `The page did not work. Fix this first:\n${now.errors.map((e) => `  - ${e}`).join('\n')}`,
    still: () => 'Nothing on the canvas moved or changed in the film.',
    asked: () => `It tried to reach something outside its folder, which is not allowed: ${checks.asked.join(', ')}`,
    copied: () => `These places in your files cannot stay. Write each one again in your own way, with another structure, or use \`vendor/blocks.js\`:\n${checks.copies.map((c) => `  - ${c.file}${c.line ? `, line ${c.line}` : ''}: ${c.what}`).join('\n')}`,
    untold: () => '`rebuild/notes.json` is missing or is not valid JSON.',
  };
  const todo = faults(checks, notes).map((f) => say[f]());
  if (notes && (notes.refused || !notes.effect.length)) todo.push('In `rebuild/notes.json`, every sentence of "effect" must name at least one number that stands in `facts.md`. The others were thrown away.');
  if (now.recording) for (const to of ['mouse', 'scroll']) if (reacts(original, to) && !reacts(now.recording, to)) todo.push(`The original answers to ${to === 'mouse' ? 'the mouse' : 'scrolling'}. In your page no value that this tool follows was different then. If yours answers in another way, such as by new shapes or pictures, compare the films instead.`);
  return `# What your page looks like now

${passes ? 'It passes every check.' : 'It does not pass yet.'} This was try ${n}. The checks do not judge whether the effect is the same; you do.
${todo.length ? `\n${passes ? 'Still to improve' : 'Must be fixed'}:\n\n${todo.map((t) => `- ${t}`).join('\n')}\n` : ''}
${now.recording ? `Your page was filmed exactly like the original. Look at both, one after the other:

- \`pictures/original.jpg\` and \`pictures/yours.jpg\`
- \`pictures/original-large.jpg\` and \`pictures/yours-large.jpg\`
- \`pictures/yours-page.jpg\`: your whole first screen, words included. The other pictures show the canvas alone. Is every word there, readable and not covered by the canvas?
${original.film.quickSheet ? '- \`pictures/original-quick.jpg\` and \`pictures/yours-quick.jpg\`\n' : ''}${original.film.scrollSheet ? '- \`pictures/original-scroll.jpg\` and \`pictures/yours-scroll.jpg\`\n' : ''}
First, is it a different design? Lay a still of yours over the same still of the original in your mind. If the horizon, the main shapes or the empty places line up, it is the original in other colours, and it does not count. Move the viewer to another height, angle or distance and arrange the things in another way, without weakening the effect.

Then judge like a stranger: is this the same effect? Compare how many things there are and how big, how dark and light it is, how surfaces look, shadow, depth, blur and glow, how far and how fast things move, and what the mouse does. Name the three biggest differences to yourself and fix them, the most visible first. The subject, colours and composition must stay different from the original's.
` : ''}
Then update \`rebuild/notes.json\`. Set "done" to true only if you would call it the same effect at the same level of finish; ${again}
`;
}

// Films what stands in the work folder and runs every check on it. The result of each round is kept.
async function judge(run, original, n) {
  const made = path.join(workIn(run), 'rebuild'), round = path.join(run, `round-${n}`);
  rmSync(round, { recursive: true, force: true });
  const now = await film(made, path.join(round, 'film'));
  const notes = readNotes(workIn(run), original);
  const copies = checkCopies(path.join(run, 'recording'), made);
  const checks = { opens: !!now.recording && !now.errors.length, moves: now.moves, asked: now.asked, copies: copies.found, sharedNumbers: copies.numbers, compared: copies.compared };
  cpSync(made, path.join(round, 'rebuild'), { recursive: true });
  return { now, notes, checks, passes: !faults(checks, notes).length };
}

function handBack(run, n, original, now, checks, notes, passes, again) {
  writeFileSync(path.join(workIn(run), 'feedback.md'), feedback(original, now, checks, notes, { n, passes, again }));
  if (now.recording) for (const [name, file] of [['yours', now.recording.film.sheet], ['yours-large', now.recording.film.rest[0]], ['yours-page', now.recording.film.page], ['yours-quick', now.recording.film.quickSheet], ['yours-scroll', now.recording.film.scrollSheet]]) cpSync(path.join(run, `round-${n}/film`, file), path.join(workIn(run), 'pictures', `${name}.jpg`));
}

function keep(run, n) {
  for (const [to, part] of [['rebuild', 'rebuild'], ['rebuild-film', 'film']]) {
    rmSync(path.join(run, to), { recursive: true, force: true });
    if (existsSync(path.join(run, `round-${n}`, part))) cpSync(path.join(run, `round-${n}`, part), path.join(run, to), { recursive: true });
  }
}

// Judges a rebuild that another agent, or a person, made in the work folder.
export async function check(run, { tell = () => {} } = {}) {
  const original = JSON.parse(readFileSync(path.join(run, 'recording/recording.json'), 'utf8'));
  if (!existsSync(path.join(workIn(run), 'rebuild/index.html'))) throw new Trouble('usage', 'There is no work/rebuild/index.html in that folder.');
  tell('Opening and filming the rebuild');
  const last = path.join(run, 'rebuild.json');
  const before = existsSync(last) ? JSON.parse(readFileSync(last, 'utf8')) : { rounds: [], tokens: 0, cost: 0 };
  const n = before.rounds.length + 1;
  const { now, notes, checks, passes } = await judge(run, original, n);
  handBack(run, n, original, now, checks, notes, passes, 'If you change anything, run the check again.');
  keep(run, n);
  const result = { finished: passes, used: n, checks, notes, rounds: [...before.rounds, { round: n, checks, errors: now.errors, passes }], tokens: before.tokens, cost: before.cost };
  writeFileSync(last, JSON.stringify(result, null, 1));
  return result;
}

export async function rebuild(run, { claude, env, tell = () => {} } = {}) {
  const from = path.join(run, 'recording'), work = workIn(run);
  const original = JSON.parse(readFileSync(path.join(from, 'recording.json'), 'utf8'));
  rmSync(work, { recursive: true, force: true });
  prepareWork(original, from, work);
  let seal = sealWork(work);
  const rounds = [];
  let best = null, stopped = null;
  for (let n = 1; n <= ROUNDS; n++) {
    tell(`Round ${n} of at most ${ROUNDS}: Claude Code is ${n === 1 ? 'studying the recording and building' : 'comparing and improving'}`);
    const began = Date.now();
    let round;
    try {
      const spent = await askClaude(work, n === 1 ? 'Read brief.md in this folder and do what it says.' : 'Read brief.md in this folder, then feedback.md, and improve the page in rebuild/ as it says.', { claude, env });
      const { removed, changed } = sweepWork(work, seal);
      if (changed.length) throw new Trouble('agent-failed', `It changed files it was given: ${changed.join(', ')}.`);
      tell('Opening and filming the rebuild');
      round = { spent, removed, ...await judge(run, original, n) };
    } catch (e) {
      // What an earlier round made was already judged and put aside, so it can still be shown.
      if (!best) throw e;
      stopped = e;
      break;
    }
    const { now, notes, checks, passes } = round;
    rounds.push({ round: n, seconds: Math.round((Date.now() - began) / 1000), ...round.spent, removed: round.removed, checks, errors: now.errors, passes });
    if (passes || !best?.passes) best = { n, passes, checks, notes };
    if (passes && notes.done && n > 1) break;
    if (n === ROUNDS) break;
    handBack(run, n, original, now, checks, notes, passes, 'The page is filmed once more after you stop.');
    seal = sealWork(work);
  }
  keep(run, best.n);
  const result = { finished: best.passes, used: best.n, checks: best.checks, notes: best.notes, ...(stopped ? { stopped: stopped.message } : {}), rounds, tokens: rounds.reduce((a, r) => a + r.tokens, 0), cost: rounds.reduce((a, r) => a + r.cost, 0) };
  writeFileSync(path.join(run, 'rebuild.json'), JSON.stringify(result, null, 1));
  if (stopped && (!best.passes || stopped.kind === 'no-guard')) throw stopped;
  return result;
}
