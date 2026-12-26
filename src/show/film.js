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

// The rebuild is loaded only from the small server that the command starts. It keeps the rebuild inside its own files,
// and a browser loads no script modules from a file anyway.
const frame = $('#rebuild iframe');
if (frame && location.protocol !== 'file:') frame.src = frame.dataset.src;
else if (frame) {
  const folder = decodeURIComponent(new URL('.', location).pathname).replace(/\/$/, ''), code = $('#alone code');
  // Quoted for a shell. A name with control characters, or a Windows path, is left for the reader to fill in.
  code.textContent = `${code.dataset.command} open ${/[\0-\x1f\x7f-\x9f]|^\/[A-Z]:/i.test(folder) ? 'FOLDER' : `'${folder.replaceAll("'", "'\\''")}'`}`;
  $('#alone').hidden = false;
  $('#rebuild .screen').hidden = $('#big').hidden = true;
}

const openPart = () => { const part = /^#f\d+$/.test(location.hash) && $(`${location.hash} details`); if (part) part.open = true; };
addEventListener('hashchange', openPart);
document.addEventListener('click', (e) => { if (e.target.closest('a.part')) setTimeout(openPart); });
openPart();
choose($('input[name=reel]:checked'));
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) start();
