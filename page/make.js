// npm run page: writes the product page to out/, ready to be served by any web server, and the results in the README and docs/results.md.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url)), here = path.join(root, 'page');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const read = (f) => JSON.parse(readFileSync(path.join(here, f), 'utf8'));
const CODE = 'https://github.com/romiluz13/unshade', HOME = 'https://romiluz13.github.io/unshade/';
const ABOUT = 'Give it the address of a 3D website. Get how the effect is made, with the measurements behind it, and a small working rebuild with new content.';
const WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

export const strict = (s) => s.outcome === 'same' && s.finished && s.differentDesign && !s.copies;
export const counts = (results) => ({ of: results.sites.length, same: results.sites.filter((s) => s.outcome === 'same').length, strict: results.sites.filter(strict).length });

// Copies the modules a rebuild really imports, from the same places the tool gave them to it.
function vendor(rebuild, to) {
  const three = path.join(root, 'node_modules/three'), seen = new Set();
  const take = (from, as) => {
    if (seen.has(as)) return;
    seen.add(as);
    mkdirSync(path.dirname(path.join(to, as)), { recursive: true });
    cpSync(from, path.join(to, as));
    follow(readFileSync(from, 'utf8'), path.dirname(from), path.dirname(as));
  };
  const follow = (code, dir, as) => {
    for (const [, name] of code.matchAll(/(?:from|import)\s*['"]([^'"]+)['"]/g)) {
      if (name === 'three') { take(path.join(three, 'build/three.module.js'), 'three.module.js'); take(path.join(three, 'build/three.core.js'), 'three.core.js'); }
      else if (name.startsWith('three/addons/')) take(path.join(three, 'examples/jsm', name.slice(13)), path.join('addons', name.slice(13)));
      else if (name.endsWith('vendor/blocks.js')) take(path.join(root, 'starter/blocks.js'), 'blocks.js');
      else if (name.startsWith('.') && dir) take(path.join(dir, name), path.join(as, name));
    }
  };
  for (const f of readdirSync(rebuild).filter((x) => x.endsWith('.js'))) follow(readFileSync(path.join(rebuild, f), 'utf8'));
}

const word = (s) => {
  const said = { same: 'Same effect.', none: 'No rebuild.', missed: 'Counted as a miss.' }[s.outcome] ?? 'Not the same effect.';
  return s.why ? `${said} ${s.why}` : said;
};
const votes = (s) => (s.votes ? `${s.votes[0]} of ${s.votes[1]}` : 'None, nothing to judge');

function result(s) {
  if (!s.outcome) return '<td>Not tested yet</td><td></td>';
  return `<td${s.outcome === 'same' ? '' : ' class="red"'}>${esc(word(s))}</td><td data-label="Judges who said same">${votes(s)}</td>`;
}

// The film and the rebuild, and apart from them what the pictures show in words: the first pair opens the page.
function example(key, first) {
  const e = read(`examples/${key}/example.json`), at = `examples/${key}`;
  // The still before the film plays is the frame with the most in it, which is the largest file.
  const size = (f) => statSync(path.join(here, at, f)).size, still = e.film.reduce((a, b) => (size(b) > size(a) ? b : a));
  const part = (id) => `<a class="part" href="#${key}-${id}" aria-label="Fact ${id.slice(1)}">${id.slice(1)}</a>`;
  const shown = `<h2 id="${key}">${esc(e.title)}</h2>
<div class="stage">
<figure class="film"><p class="which">The original, on film</p><div class="screen"><img src="${at}/${still}" data-films="${e.film.map((f) => `${at}/${f}`).join(' ')}" data-ms="${e.ms}" width="1280" height="800"${first ? '' : ' loading="lazy"'} alt="${esc(e.original.alt)}"></div>
<figcaption><a href="${esc(e.original.url)}">${esc(e.original.name)}</a> by ${esc(e.original.by)}, ${esc(e.original.licence)} licence. <button type="button" class="play" aria-pressed="false">Play the film</button></figcaption></figure>
<figure class="rebuild"><p class="which">The rebuild, running</p><div class="screen"><iframe src="${at}/rebuild/index.html" title="The rebuild, running" scrolling="no"${e.drag ? ' data-drag' : ''}${first ? '' : ' loading="lazy"'}></iframe></div>
<figcaption>${esc(e.rebuild)}</figcaption></figure>
</div>`;
  const told = `<ul class="told">${e.effect.map((l) => `<li>${esc(l.says)} <span class="parts">${l.facts.map(part).join(' ')}</span></li>`).join('')}</ul>
<p class="aside">Written by Claude from the measurements below, numbered as in the full report. We chose this example. ${esc(e.judged)}</p>
<details class="measured"><summary>The ${e.facts.length} measurements it rests on</summary><ol class="facts">${e.facts.map((f) => `<li id="${key}-${f.id}"><span class="part">${f.id.slice(1)}</span><span>${esc(f.says)}</span></li>`).join('')}</ol></details>`;
  return { shown, told };
}

const CHOICE = 'We listed the ten sites, and the effect to rebuild on each, before the tool was built. One was swapped before any result: we had practised on stripe.com, so spline.design took its place.';
const headline = (results) => {
  const c = counts(results);
  return results.tested ? `On ${WORDS[c.strict]} of the ${WORDS[c.of]} sites we picked before testing, the rebuild has the same effect in a different design. On ${WORDS[c.same]} it has the same effect. Claude agents were the judges.` : 'The test on ten real sites has not been run yet.';
};

const right = (pair) => (pair ? `${pair[0]} of ${pair[1]}` : 'Not made');
const truthText = (t) => `${t.says.join('\n\n')}

| Demo | Facts that are right | Sentences that are right |
|---|---|---|
${t.demos.map((d) => `| [${d.name}](${d.url}) | ${right(d.facts)} | ${right(d.sentences)} |`).join('\n')}

What was wrong:

${t.misses.map((m) => `- ${m}`).join('\n')}

${t.after}`;

const table = (results) => `| Site | Effect | Result | Judges who said same |
|---|---|---|---|
${results.sites.map((s) => `| [${s.name}](${s.url}) | ${s.effect} | ${word(s)} | ${votes(s)} |`).join('\n')}`;

// All results, in docs/results.md between its two markers.
export function full(results) {
  const c = counts(results), { tested } = results;
  if (!tested) return `${headline(results)} ${CHOICE}`;
  return `${headline(results)} ${CHOICE}

Each site was run once and nothing was changed by hand. The judges were Claude agents who had not built the tool and were not told which side was the original. Three of them judged each rebuild on each question. The rebuilds and the judges both ran on Claude Sonnet. Counted are ${c.strict} rebuilds that most judges called the same effect and a different design, that passed every check, and whose original film shows the effect we had listed. Without the question about the design it is ${c.same} of ${c.of}.

${table(results)}

Our own Claude instructions loaded in every run, so your rate may differ. Tested on ${tested.date} with version ${tested.version}, on ${tested.system}.${(results.notes ?? []).map((n) => `\n\n${n}`).join('')}${results.truth ? `\n\n### Is the report true?\n\n${truthText(results.truth)}` : ''}`;
}
// The part of it that stands in the README: the count, every site with its miss, and the limits.
export const short = (results) => `${headline(results)} Three of them judged each rebuild from film stills, without knowing which side was the original.

| Site and effect | Judges who said same, and why it counts or not |
|---|---|
${results.sites.map((s) => `| [${s.name}](${s.url})<br>${s.effect} | ${votes(s)}. ${word(s)} |`).join('\n')}

${results.limits}

**Is the report true?** ${results.truth.says.join(' ')}

How we tested, what was wrong and what we changed since: [docs/results.md](docs/results.md).`;

export const PLACES = { 'README.md': short, 'docs/results.md': full };
const BLOCK = /(<!-- results:start -->\n)[^]*?(\n<!-- results:end -->)/;
export const withResults = (text, told) => text.replace(BLOCK, (_, a, b) => a + told + b);

const truthSection = (t) => `<section aria-labelledby="true"><h2 id="true">Is the report true?</h2>
${t.says.map((p) => `<p>${esc(p)}</p>`).join('\n')}
<div class="wide" tabindex="0" role="region" aria-label="Right statements per demo"><table class="truth"><thead><tr><th scope="col">Demo</th><th scope="col">Facts that are right</th><th scope="col">Sentences that are right</th></tr></thead>
<tbody>${t.demos.map((d) => `<tr><th scope="row"><a href="${esc(d.url)}">${esc(d.name)}</a></th><td data-label="Facts that are right">${right(d.facts)}</td><td data-label="Sentences that are right">${right(d.sentences)}</td></tr>`).join('\n')}</tbody></table></div>
<p>What was wrong:</p>
<ul>${t.misses.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>
<p>${esc(t.after)}</p></section>`;

export function html(results) {
  const { name, command, tested, sites } = results, c = counts(results);
  const rate = headline(results), kept = `In our test, ${c.strict} of ${c.of} rebuilds kept the effect with a new design`;
  const [lead, ...others] = results.examples.map((k, i) => ({ key: k, ...example(k, i === 0) }));
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(name)}: see how a 3D website is made</title>
<meta name="description" content="${ABOUT}">
<link rel="canonical" href="${HOME}">
<meta property="og:title" content="${esc(name)}: see how a 3D website is made"><meta property="og:description" content="${ABOUT}"><meta property="og:type" content="website"><meta property="og:url" content="${HOME}">
<meta property="og:image" content="${HOME}share.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Unshade. Left, the original: coloured smoke on black. Right, the rebuild: the same swirls as molten glaze beside a paper notebook."><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="data:,"><link rel="stylesheet" href="page.css"><script src="page.js" defer></script></head>
<body><main>
<header class="top"><p class="name"><span>${esc(name)}</span> <a href="${CODE}">Code on GitHub</a></p>
<h1>See how a 3D website is made. Get the effect, rebuilt with new content.</h1>
<p class="what">Give it an address. It watches the page draw, explains the effect from what it measured, and has Claude Code build a small page that does the same thing with another subject.</p>
<div class="try"><p id="run"><strong>Run this on your own computer, in a terminal.</strong> The address is only an example, someone else&#39;s demo: swap in a site whose 3D is drawn on a canvas.</p>
<div class="command"><code id="command">${esc(command)}</code><button type="button" id="copy">Copy</button></div>
<p id="copied" role="status"></p></div>
${lead ? `<section class="example demo" aria-labelledby="${lead.key}">${lead.shown}</section>` : ''}</header>

<section class="proof" aria-label="How it was tested and what you need">
${tested ? `<p class="odds"><strong>${kept}.</strong> We picked the ${WORDS[c.of]} sites before testing. The judges were Claude agents looking at film stills. <a href="#rate">See all ${WORDS[c.of]}</a></p>` : ''}
<div><p>${esc(results.took)} You need Node 22.12 or newer and Google Chrome, and Claude Code for the rebuild. <a href="${CODE}#install">How to install</a>. To measure and film only, <code>npx unshade look ADDRESS</code> needs no Claude.</p>
<p>To learn the technique, Claude Code reads the page&#39;s shader code, with comments and long names removed, and stills of the film. It is told to copy no line, and a check compares its code with theirs.</p>
<p>Only have a post or a video, not the address? <a class="whole" href="https://3dfomo.pages.dev">3D-FOMO</a> is a wall of such posts, with the tools their authors named and the recipes they shared.</p></div></section>

${lead ? `<section class="example" aria-labelledby="${lead.key}-how"><h2 id="${lead.key}-how">How the original does it</h2>\n${lead.told}</section>` : ''}

${others.map((o) => `<section class="example" aria-labelledby="${o.key}">${o.shown}\n${o.told}</section>`).join('\n')}

<section aria-labelledby="rate"><h2 id="rate">${tested ? kept : 'Ten sites, picked before testing'}</h2>
<p>${rate} ${CHOICE}</p>
${tested ? `<p>Each site was run once and nothing was changed by hand. The judges were Claude agents who had not built the tool and were not told which side was the original. Three of them judged each rebuild on each question. The rebuilds and the judges both ran on Claude Sonnet. Counted are ${c.strict} rebuilds that most judges called the same effect and a different design, that passed every check, and whose original film shows the effect we had listed. Without the question about the design it is ${c.same} of ${c.of}.</p>` : ''}
<div class="wide" tabindex="0" role="region" aria-label="Results per site"><table><thead><tr><th scope="col">The rebuild</th><th scope="col">Site</th><th scope="col">Effect</th><th scope="col">Result</th><th scope="col">Judges who said same</th></tr></thead>
<tbody>${sites.map((s) => `<tr><td class="still">${s.still ? `<img src="${esc(s.still)}" width="640" height="400" loading="lazy" alt="${esc(s.alt)}">` : ''}</td><th scope="row"><a href="${esc(s.url)}">${esc(s.name)}</a></th><td>${esc(s.effect)}</td>${result(s)}</tr>`).join('\n')}</tbody></table></div>
${tested ? `<p>Our own Claude instructions loaded in every run, so your rate may differ. Tested on ${esc(tested.date)} with version ${esc(tested.version)}, on ${esc(tested.system)}.</p>` : ''}
${(results.notes ?? []).map((n) => `<p>${esc(n)}</p>`).join('\n')}</section>

${results.truth ? truthSection(results.truth) : ''}

<section class="unseen" aria-labelledby="limits"><h2 id="limits">What it cannot do</h2><ul>
<li>It cannot get past logins or checks for humans, and does not try.</li>
<li>It measures canvases drawn with WebGL and WebGPU, and only films a flat (2D) one. Not covered: 3D made with CSS, SVG, video, a canvas drawn in a worker, and a frame from another site. When it finds no canvas it can read, it names which of these it met. Small ones, such as an SVG icon, are left out.</li>
<li>It watches a few seconds. An effect that comes later, or after more than one click, is not in the report.</li>
<li>It explains what the page told the graphics card, not the page's own scripts.</li>
<li>It tells you which values were different in the visit with the mouse. It cannot prove that the mouse was the reason.</li>
<li>It compares the rebuild's code and files with the original's. It cannot judge whether two designs look too much alike, and it is not legal advice.</li>
</ul></section>

<section aria-labelledby="start"><h2 id="start">What you need</h2>
<p>Node 22.12 or newer and Google Chrome. The rebuild runs in Claude Code on your own plan.${results.cost ? ` ${esc(results.cost)}` : ''} Without Claude Code you still get the measurements, the film and a brief that any coding agent can follow.</p>
<p>Coding agents can use it too: <a href="${CODE}/blob/main/skills/unshade/SKILL.md">its skill</a> takes an agent through recording, rebuilding and checking.</p>
<p>It is free and open source under the MIT licence. <a href="${CODE}">Read the code</a> or <a href="${CODE}/issues">tell us what broke</a>.</p></section>
</main></body></html>
`;
}

export function make(out = path.join(root, 'out')) {
  const results = read('results.json');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const f of ['page.css', 'page.js', 'share.jpg']) cpSync(path.join(here, f), path.join(out, f));
  cpSync(path.join(root, 'src/show/fonts'), path.join(out, 'fonts'), { recursive: true });
  cpSync(path.join(here, 'stills'), path.join(out, 'stills'), { recursive: true });
  for (const key of results.examples) {
    const from = path.join(here, 'examples', key), to = path.join(out, 'examples', key);
    for (const part of ['film', 'rebuild']) if (existsSync(path.join(from, part))) cpSync(path.join(from, part), path.join(to, part), { recursive: true });
    vendor(path.join(from, 'rebuild'), path.join(to, 'rebuild/vendor'));
  }
  writeFileSync(path.join(out, 'index.html'), html(results));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [place, write] of Object.entries(PLACES)) {
    const file = path.join(root, place);
    writeFileSync(file, withResults(readFileSync(file, 'utf8'), write(read('results.json'))));
  }
  console.log(`Written to ${path.relative('', make())}`);
}
