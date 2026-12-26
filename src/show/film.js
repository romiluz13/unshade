const $ = (s) => document.querySelector(s);
const picture = $('#film img'), play = $('#play');
let reel, at = 0, timer = null;

const draw = () => { picture.src = `recording/${reel.files[at]}`; };
const step = (by) => { at = (at + by + reel.files.length) % reel.files.length; draw(); };
const stop = () => { clearInterval(timer); timer = null; play.textContent = 'Play'; };
const start = () => { clearInterval(timer); timer = setInterval(() => step(1), reel.ms); play.textContent = 'Pause'; };
function choose(input) {
  reel = { files: input.dataset.files.split(' '), ms: Number(input.dataset.ms) };
  for (const f of reel.files) new Image().src = `recording/${f}`;
  at = 0;
  draw();
  if (timer) start();
}

play.addEventListener('click', () => (timer ? stop() : start()));
$('#back').addEventListener('click', () => { stop(); step(-1); });
$('#next').addEventListener('click', () => { stop(); step(1); });
for (const input of document.querySelectorAll('input[name=reel]')) input.addEventListener('change', () => choose(input));
$('#big')?.addEventListener('click', () => $('#rebuild .screen').requestFullscreen());

// A browser loads no script modules from a file, so the rebuild needs the small server that the command starts.
if (location.protocol === 'file:' && $('#alone')) {
  $('#alone').hidden = false;
  $('#alone code').textContent = `npx unshade open "${decodeURIComponent(new URL('.', location).pathname).replace(/\/$/, '')}"`;
  $('#rebuild .screen').hidden = $('#big').hidden = true;
}

const openPart = () => { const part = /^#f\d+$/.test(location.hash) && $(`${location.hash} details`); if (part) part.open = true; };
addEventListener('hashchange', openPart);
document.addEventListener('click', (e) => { if (e.target.closest('a.part')) setTimeout(openPart); });
openPart();
choose($('input[name=reel]:checked'));
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) start();
