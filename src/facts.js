const n = (v, digits = 3) => (!Number.isFinite(v) ? 'unknown' : Math.abs(v) < 1e-9 ? '0' : Number.isInteger(v) ? v.toLocaleString('en-US') : String(+v.toPrecision(digits)));
// Two ends of a range, with as many digits as it takes to tell them apart.
const range = (a, b) => { let d = 3; while (d < 7 && n(a, d) === n(b, d)) d++; return [n(a, d + (d > 3)), n(b, d + (d > 3))]; };
const named = (name) => name.replace(/ (\d+) (?=\.)/g, '[$1]').replace(/ (\d+)$/, '[$1]');
const parts = (v) => (Array.isArray(v) ? `(${v.map((x) => n(x)).join(', ')})` : n(v));
const many = (count, one, more = `${one}s`) => `${n(count)} ${count === 1 ? one : more}`;
const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
const megabytes = (bytes) => `${bytes < 50_000 ? 'under 0.1' : (bytes / 1e6).toFixed(1)} MB`;
const CANVAS = { webgl: 'a WebGL canvas', webgl2: 'a WebGL 2 canvas', webgpu: 'a WebGPU canvas', '2d': 'a flat (2D) canvas', bitmaprenderer: 'a canvas filled from elsewhere' };
export const MATRICES = /^(?:\w+\.)?(modelMatrix|viewMatrix|modelViewMatrix|projectionMatrix|normalMatrix|cameraPosition|cameraViewMatrix|cameraProjectionMatrix|isOrthographic)$/;
const TONES = { 1: 'linear', 2: 'Reinhard', 3: 'Cineon', 4: 'ACES Filmic', 6: 'AgX', 7: 'Neutral' };
const WITH = { mouse: 'with the mouse', scroll: 'while scrolling' };
const first = (s) => s[0].toUpperCase() + s.slice(1);

export const work = (p) => p.drawsPerFrame * Math.max(1, p.vertices ?? 1) * Math.max(1, p.instances ?? 1);
export const spread = (v) => { const a = [v.min].flat(), b = [v.max].flat(); return Math.max(...a.map((x, i) => Math.abs(b[i] - x))); };

// A name that long is not a name. It could be a message to whoever reads this.
export const shortNames = (text) => text.replace(/\w{33,}/g, 'a_long_name');

// The part of the recording a fact points at: "programs/0/values/1".
export const proofOf = (recording, at) => at.split('/').reduce((v, k) => v?.[k], recording);

function moves(v) {
  const flat = [v.min].flat().length === 1;
  const cause = v.causes.includes('not separated') ? ' What changes it could not be separated.' : (() => {
    const who = v.causes.filter((c) => c !== 'time').map((c) => WITH[c]);
    if (!who.length) return '';
    return v.only ? ` It was used only ${list(v.only.map((c) => WITH[c]))}.` : ` It is different ${list(who)}${v.causes.includes('time') ? ', and it also moves by itself' : ''}.`;
  })();
  const part = v.of > v.draws ? ` That is so in ${n(v.draws)} of the ${n(v.of)} draws that were followed.` : '';
  if (v.how === 'steady' && v.perSecond !== undefined && flat && v.causes.includes('time')) return `${v.perSecond > 0 ? 'rises' : 'falls'} steadily, by ${n(Math.abs(v.perSecond))} each second.${part}${cause}`;
  const [low, high] = flat ? range(v.min, v.max) : [];
  return `${flat ? `moves between ${low} and ${high}` : `holds ${v.min.length} numbers, which move by up to ${n(spread(v))}`}.${part}${cause}`;
}

// Turns a recording into facts a person can read. Each one points at the place in the recording it was read from.
export function factsOf(r) {
  const facts = [];
  const add = (group, says, ...proof) => facts.push({ id: `f${facts.length + 1}`, group, says: shortNames(says), proof });

  let group = 'What you are looking at';
  const { shown } = r.target;
  add(group, `The effect is drawn on ${CANVAS[r.target.kind] ?? 'a canvas'}, shown ${n(Math.round(shown.width))} by ${n(Math.round(shown.height))} pixels large.`, 'target');
  if (r.down) add(group, `It is further down the page. It was filmed after scrolling down ${n(r.down)} pixels.`, 'down');
  if (r.pressed) add(group, r.pressed.left ? 'A start button was pressed, but it left the site, so the press was undone.' : 'A start button was pressed once to get in.', 'pressed');
  add(group, r.engine.name ? `It is made with ${r.engine.name}${r.engine.version ? `, release ${r.engine.version}` : ''}.` : `This tool recognised no 3D library on this canvas. It misses many, so the page may still use one.${r.engine.nearby ? ` ${r.engine.nearby} is on this page, but it was not seen drawing this canvas.` : ''}`, 'engine');
  // One without a size, or beside the window, cannot be filmed, so --canvas is not offered for it.
  const canBeShown = (c) => c.width > 0 && c.height > 0 && c.left < r.view.width && c.left + c.width > 0 && c.top + c.height > 0;
  const others = r.canvases.map((c, i) => [c, i]).filter(([c]) => c.drawn && c.id !== r.target.id && canBeShown(c));
  if (others.length) add(group, others.length === 1 ? `One more canvas on the page drew something. This report leaves it out. Use --canvas ${others[0][1] + 1} to study it.` : `${n(others.length)} more canvases on the page drew something. This report leaves them out. Use --canvas with ${list(others.map(([, i]) => String(i + 1))).replace(/ and (?=\d+$)/, ' or ')} to study one.`, ...others.map(([, i]) => `canvases/${i}`));
  if (/^(Orthographic|Perspective)Camera$/.test(r.camera?.type)) add(group, /Ortho/.test(r.camera.type) ? 'A flat camera looks at the scene, without perspective.' : `A perspective camera looks at the scene${r.camera.fov ? `, with a view ${n(r.camera.fov)} degrees high` : ''}.`, 'camera');

  group = 'How one frame is made';
  const measured = !['2d', 'bitmaprenderer'].includes(r.target.kind);
  const nothing = measured && !r.frames && !r.programs.length && !r.steps.length;
  if (nothing) add(group, 'No shader program was seen drawing on this canvas while it was recorded. The effect may wait for something this tool did not do, such as a click or a key.', 'frames');
  if (r.steps.length) {
    const sum = (list) => list.reduce((a, s) => a + s.draws, 0), drawn = r.steps.filter((s) => s.to !== 'compute'), worked = sum(r.steps) - sum(drawn);
    const when = r.steps.findLastIndex((s) => s.to === 'compute') < r.steps.indexOf(drawn[0]) ? 'Before' : 'Besides';
    const draws = sum(drawn), hidden = drawn.filter((s) => s.to !== 'screen'), before = sum(hidden), missing = r.stepsMissing ?? 0;
    const buffers = many(new Set(hidden.map((s) => s.to)).size, 'hidden buffer');
    const way = missing ? `Where ${n(missing)} of them go was not recorded.`
      : !before ? `${draws === 1 ? 'It goes' : 'All go'} straight to the screen.`
      : before === draws ? `${draws === 1 ? 'It goes' : 'All go'} into ${buffers}, not straight to the screen.`
      : `${n(before)} of them ${before === 1 ? 'goes' : 'go'} into ${buffers}, ${n(draws - before)} ${draws - before === 1 ? 'goes' : 'go'} to the screen.`;
    const each = r.evenFrames === false ? 'One frame, from the middle of the film,' : 'Each frame';
    const sums = `${many(worked, 'calculation')} ${worked === 1 ? 'runs' : 'run'} on the graphics card.`;
    add(group, draws + missing ? `${each} takes ${many(draws + missing, 'draw')}. ${way}${worked ? ` ${when} that, ${sums}` : ''}` : `${each} runs ${many(worked, 'calculation')} on the graphics card and draws nothing.`, 'steps');
  }
  if (r.programs.length) {
    const drawing = r.programs.filter((p) => p.kind !== 'compute').length, rest = r.programs.length - drawing;
    const only = (when) => r.programs.filter((p) => p.when === when).length;
    const extra = ['only in the visit with the mouse', 'only in the visit with scrolling', 'only in the visits with the mouse and with scrolling', 'in some of the visits only'].filter(only).map((w) => `${n(only(w))} of them ran ${w}.`);
    add(group, [drawing ? `It is drawn by ${many(drawing, 'shader program')}.${rest ? ` ${n(rest)} more only ${rest === 1 ? 'calculates' : 'calculate'}.` : ''}` : `${many(rest, 'shader program')} ${rest === 1 ? 'calculates' : 'calculate'}.`, ...extra].join(' '), 'programs');
  }
  const busiest = r.programs.map((p, i) => [p, i]).sort((a, b) => work(b[0]) - work(a[0]));
  for (const [p, i] of busiest.slice(0, 8)) {
    const images = p.pictureCount ?? p.pictures.length, reads = images ? ` and reads ${many(images, 'image')}` : '';
    const ran = p.when === 'always' ? '' : ` It ran ${p.when}.`;
    const times = `${many(p.drawsPerFrame, 'time')}${Number.isInteger(p.drawsPerFrame) ? '' : ' on average'}`;
    add(group, p.kind === 'compute'
      ? `Program ${p.id} draws nothing itself. It calculates ${times} for each frame.${ran}`
      : `Program ${p.id} draws ${times} for each frame${!p.vertices ? '' : `, ${p.vertices === 3 && String(p.shapes) === 'TRIANGLES' ? 'one triangle' : `up to ${many(p.vertices, 'point')}`} at a time`}${p.instances > 1 ? `, repeated up to ${n(p.instances)} times` : ''}${reads ? `,${reads}` : ''}.${p.vertices ? '' : ' How many points it draws was not recorded.'}${ran}`, `programs/${i}`);
  }
  if (TONES[r.engine.toneMapping]) add(group, `The renderer is set to ${TONES[r.engine.toneMapping]} tone mapping, at exposure ${n(r.engine.exposure)}.`, 'engine');

  group = 'Settings';
  for (const [p, i] of busiest.slice(0, 12)) {
    const kept = Object.entries(p.constants).filter(([name, v]) => !MATRICES.test(name) && [v].flat().length <= 4 && !p.perObject.some((o) => o.name === name)), more = kept.length - 8;
    if (kept.length) add(group, `Settings seen in program ${p.id}: ${kept.slice(0, 8).map(([name, v]) => `${named(name)} ${parts(v)}`).join('; ')}${more > 0 ? `, and ${n(more)} more` : ''}.`, `programs/${i}/constants`);
    p.perObject.forEach((o, k) => {
      const seen = [...new Set(o.examples.map(parts))];
      if (k < 3 && !MATRICES.test(o.name) && [o.examples[0]].flat().length <= 4 && seen.length > 1) add(group, `${named(o.name)} in program ${p.id} is different from draw to draw: ${seen.slice(0, 3).join(', then ')}${seen.length > 3 || o.draws > o.examples.length ? ', and so on' : ''}.`, `programs/${i}/perObject/${k}`);
    });
  }

  group = 'What moves, and when';
  const values = r.programs.flatMap((p, i) => p.values.map((v, k) => ({ p, v, at: `programs/${i}/values/${k}` }))).filter(({ v }) => !MATRICES.test(v.name));
  for (const cause of ['time', 'mouse', 'scroll', 'not separated']) {
    const inShaders = values.filter(({ v }) => v.causes.includes(cause)), inScene = r.movingBy?.[cause] ?? 0;
    const what = [inShaders.length && many(inShaders.length, 'shader value'), inScene && `${r.followed ? 'at least ' : ''}${many(inScene, 'number')} in the scene`].filter(Boolean);
    const one = inShaders.length + inScene === 1;
    if (what.length) add(group, cause === 'not separated' ? `${list(what)} ${one ? 'changes' : 'change'}, but what changes ${one ? 'it' : 'them'} could not be separated.` : cause === 'time' ? `By itself, ${list(what)} ${one ? 'changes' : 'change'}.` : `${first(WITH[cause])}, ${list(what)} ${one ? 'is' : 'are'} different.`, ...(inShaders.length ? inShaders.slice(0, 6).map((x) => x.at) : ['moving']));
    const matrix = !what.length && r.programs.some((p) => p.values.some((v) => MATRICES.test(v.name) && v.causes.includes(cause)));
    if (matrix && cause === 'time') add(group, 'A matrix that places things, or the view, moves by itself.', 'programs');
    if (!WITH[cause] || r.lost?.length || nothing || !measured) continue;
    if (r.alike?.includes(cause)) add(group, `No value that this tool follows was clearly different ${WITH[cause]}. The film may still show a change.`, 'alike');
    else if (matrix) add(group, `A matrix that places things, or the view, is different ${WITH[cause]}.`, 'programs');
    const before = r.draws?.rest, after = r.draws?.[cause];
    if (after === undefined || before === after) continue;
    add(group, after ? `${cause === 'mouse' ? 'With the mouse' : 'While scrolling'} it draws up to ${many(after, 'time')} for each frame, without it ${before > 1 ? 'up to ' : ''}${many(before, 'time')}.` : `While the ${cause === 'mouse' ? 'mouse was used' : 'page scrolled'}, nothing was drawn on this canvas.`, `draws/${cause}`);
  }
  const alike = new Map();
  for (const x of values) { const key = `${x.v.name} ${moves(x.v)}`; alike.set(key, [...(alike.get(key) ?? []), x]); }
  const told = [...alike.values()].sort((a, b) => b[0].v.causes.length - a[0].v.causes.length || spread(b[0].v) - spread(a[0].v));
  for (const same of told.slice(0, 20)) add(group, `${named(same[0].v.name)} in program${same.length > 1 ? 's' : ''} ${list(same.map((x) => x.p.id))} ${moves(same[0].v)}`, ...same.map((x) => x.at));

  group = 'What it is built from';
  const kinds = new Map();
  r.objects.forEach((o, i) => { const key = `${o.geometry.type}|${o.geometry.vertices}|${o.geometry.instances}`; kinds.set(key, [...(kinds.get(key) ?? []), i]); });
  const heavy = (same) => { const g = r.objects[same[0]].geometry; return same.length * (g.vertices ?? 0) * Math.max(1, g.instances ?? 1); };
  if (r.objectCount > r.objects.length || kinds.size > 6) add(group, `The scene holds ${many(r.objectCount, 'object')} with a shape.${kinds.size > 6 ? ' The six kinds with the most points follow.' : ''}`, 'objectCount');
  for (const same of [...kinds.values()].sort((a, b) => heavy(b) - heavy(a)).slice(0, 6)) {
    const g = r.objects[same[0]].geometry;
    const least = r.objectCount > r.objects.length ? 'At least ' : '';
    if (g.vertices) add(group, `${same.length > 1 ? `${least}${n(same.length)} objects share one kind of shape, with ${n(g.vertices)} points each` : `${least ? 'At least one' : 'One'} object has a shape of ${n(g.vertices)} points`}${g.instances > 1 ? `, repeated ${n(g.instances)} times` : ''}.`, ...same.slice(0, 6).map((i) => `objects/${i}`));
  }
  const loaded = Map.groupBy(r.assets, (a) => a.kind);
  const word = { picture: ['image file'], data: ['other file'], 'video or sound': ['video or sound file'] };
  if (loaded.size) add(group, `The page loaded ${list([...loaded].map(([kind, a]) => `${many(a.length, ...(word[kind] ?? ['file']))} (${megabytes(a.reduce((x, y) => x + y.bytes, 0))})`))}.${loaded.has('data') ? ' Other files can be sounds, models or answers from other services, and need not belong to the effect.' : ''}`, 'assets');

  const unseen = [
    'The recorder sits inside the page. "Measured" means what the page told the graphics card. A page that sets out to fool it could.',
    'Pictures, models and sounds were not kept, only a fingerprint and a size of each.',
    'The page\'s own scripts were not explained. What they work out shows only in the values they send to the shaders.',
    `The recording covers ${n(3)} seconds per visit. What happens later is not in it. ${r.dragged ? 'The mouse button was held down in the middle of the mouse visit, but not let go, so "the mouse" can mean moving it or pressing it, and what a click does is not in it.' : `${r.pressed ? 'Besides the start button nothing' : 'Nothing'} was clicked, so what a click does is not in it either.`}`,
  ];
  if (r.clock !== 'real' && r.target.kind !== '2d') unseen.push('Four visits are compared: two untouched, one with the mouse and one scrolling. What is different, more or only there "with the mouse" was so in that visit, and the same goes for scrolling. That can be the mouse\'s doing, or chance on a page that makes random numbers of its own.');
  if (r.target.kind !== '2d') unseen.push('Shapes, the contents of pictures and cut-outs are not compared between the visits. A change there shows in the film, but not in this report.', 'A value belongs to a shader program, not to one thing. If a program draws one thing after another, its value can change while every thing keeps its own.');
  const kindsUnseen = {
    'worker canvas': (c) => `${many(c, 'canvas is', 'canvases are')} drawn in a worker, where the recorder cannot look.`,
    'frame from another site': (c) => `${many(c, 'frame comes', 'frames come')} from another site and could not be read.`,
    'canvas that never drew': (c) => `${many(c, 'canvas', 'canvases')} never drew anything.`,
    'too much to record': () => 'The page draws more than this tool can record, so some of it is missing.',
  };
  for (const { what, count } of r.notSeen ?? []) if (kindsUnseen[what]) unseen.push(kindsUnseen[what](count));
  for (const visit of r.lost ?? []) unseen.push(visit === 'rest2' ? 'The second untouched visit failed, so what makes things move could not be separated.' : `The ${visit === 'mouse' ? 'mouse' : 'scrolling'} visit failed, so nothing is known about what ${visit === 'mouse' ? 'the mouse' : 'scrolling'} does.`);
  if (r.screens > 1) unseen.push(`We looked ${n(r.screens)} screens down the page and no further.`);
  if (r.target.kind === '2d') unseen.push('It is a flat (2D) canvas. What is drawn on it was filmed, but not measured.');
  if (r.unmeasured?.includes('uniform blocks')) unseen.push('Some values reach the shaders in blocks (uniform buffers), which this tool does not read. What moves in them, and why, is missing.');
  if (r.unmeasured?.includes('card buffers')) unseen.push('Some values reach the shaders in buffers that this tool could not read, such as storage buffers and buffers filled by a copy. What moves in them, and why, is missing.');
  if (r.unmeasured?.includes('shared card')) unseen.push('Several canvases share one connection to the graphics card. Which of them its hidden work is for cannot be seen, so it was counted for the canvas that was drawn next. Draws, calculations and values of this canvas can be missing here, or be those of another.');
  if (r.unmeasured?.includes('many draws')) unseen.push('A program drew more than 200 times in a frame. Then only the values of the first 200 draws of a program were followed.');
  if (r.unmeasured?.includes('long lists')) unseen.push('Some values are long lists. Only the first 64 numbers of each were measured.');
  if (r.unmeasured?.includes('lists that change')) unseen.push('A list that changes its length was not followed.');
  if (r.target.kind === 'bitmaprenderer') unseen.push('This canvas gets finished pictures from elsewhere. They were filmed, but not measured.');
  if (r.programs.length > 8) unseen.push(`How often each draws is told only for the 8 busiest of its ${n(r.programs.length)} programs. The rest is in recording.json.`);
  if (r.programs.length > 12) unseen.push(`Settings are told only for the 12 busiest of its ${n(r.programs.length)} programs. The rest is in recording.json.`);
  if (told.length > 20) unseen.push(`Only 20 of ${n(told.length)} lines about moving values are told. The rest is in recording.json.`);
  for (const { program, name } of (r.notNumbers ?? []).slice(0, 10)) unseen.push(`${shortNames(named(name))} in program ${n(program)} was at times infinite or not a number, so what it does is not told.`);
  if (r.followed) unseen.push(`Only the first ${n(r.followed.first)} of ${n(r.followed.of)} objects were followed, so more may move than is told here.`);
  if (r.clock === 'real') unseen.push('The page did not draw on a clock we control, so it was recorded in real time and causes could not be separated.');
  for (const visit of r.uncompared) unseen.push(`The ${visit} visit started at another moment than the untouched one, so it is not told whether moving values were different in it.`);
  if (r.unfollowed?.length) unseen.push(`Program${r.unfollowed.length > 1 ? 's' : ''} ${list(r.unfollowed.map(String))} ${r.unfollowed.length > 1 ? 'draw' : 'draws'} a changing number of things. Values that differ from thing to thing could not be followed there, so whether they move is not told.`);
  for (const visit of r.apart ?? []) unseen.push(`The visit with ${visit === 'mouse' ? 'the mouse' : 'scrolling'} could be compared only in part with the untouched one, because the canvas did not draw at the same moments in both.`);
  for (const visit of r.unsure ?? []) unseen.push(`${visit === 'mouse' ? 'With the mouse' : 'While scrolling'} the page also used other random numbers. For some values that move by themselves it is therefore not told that they were different then.`);
  for (const visit of r.leaves ?? []) unseen.push(`${{ rest: 'The page wanted to go on to another one, or to load again, by itself.', mouse: 'In the visit with the mouse the page wanted to go on to another one, or to load again.', scroll: 'In the visit with scrolling the page wanted to go on to another one, or to load again.' }[visit]} It was kept from leaving, so what comes after is not in this report.`);
  if (r.scriptsLeftOut) unseen.push(`${many(r.scriptsLeftOut, 'script')} of the page could not be kept, so the copy check cannot compare with ${r.scriptsLeftOut === 1 ? 'it' : 'them'}.`);
  if (r.trouble?.length) unseen.push('The recorder met errors on this page, so something may be missing.');
  return { facts, unseen };
}
