for (const picture of document.querySelectorAll('img[data-films]')) {
  const films = picture.dataset.films.split(' '), button = picture.closest('figure').querySelector('.play');
  let at = Math.max(0, films.indexOf(picture.getAttribute('src'))), timer = null;
  const stop = () => { clearInterval(timer); timer = null; button.textContent = 'Play the film'; };
  const play = () => {
    for (const f of films) new Image().src = f;
    timer = setInterval(() => { at = (at + 1) % films.length; picture.src = films[at]; }, Number(picture.dataset.ms));
    button.textContent = 'Pause the film';
  };
  // The frames are large, so a film is fetched and started only when it comes near the screen.
  let waiting = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  button.removeAttribute('aria-pressed');
  button.addEventListener('click', () => { waiting = false; if (timer) stop(); else play(); });
  new IntersectionObserver((reports) => { if (waiting && reports.at(-1).isIntersecting) { waiting = false; play(); } }, { rootMargin: '200px 0px' }).observe(picture);
}

// An effect that needs a drag shows nothing by itself. The page drags it whenever the visitor does not.
for (const frame of document.querySelectorAll('iframe[data-drag]')) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) break;
  // The visitor's finger or mouse stops the page's drag, and a while after they let go it starts again: the colour fades.
  let seen = false, resume = 0, near = false, canvas = null, held = false;
  new IntersectionObserver((reports) => { seen = reports.at(-1).isIntersecting; }, { threshold: 0.3 }).observe(frame);
  const start = () => {
    const found = frame.contentDocument?.querySelector('canvas');
    if (!found || found === canvas) return;
    canvas = found;
    // Only a real pointer can be captured.
    canvas.setPointerCapture = (id) => { try { Element.prototype.setPointerCapture.call(canvas, id); } catch {} };
    // The effect follows one pointer only, so the page lets go while the visitor's is over it.
    canvas.addEventListener('pointermove', (e) => { if (e.isTrusted) near = true; }, true);
    canvas.addEventListener('pointerleave', (e) => { if (e.isTrusted) near = false; });
    frame.contentWindow.addEventListener('pointerdown', (e) => {
      if (!e.isTrusted) return;
      // A press that opens a menu (right button, or Control on a Mac) may never be released.
      resume = e.button || e.ctrlKey ? performance.now() + 4000 : Infinity;
      if (held) send('pointerup', e.clientX, e.clientY);
      held = false;
    }, true);
    frame.contentWindow.addEventListener('pointerup', (e) => { if (e.isTrusted) resume = performance.now() + 4000; }, true);
    // A swipe that scrolls the page starts on the canvas, and then the browser takes it away. That was no drag.
    frame.contentWindow.addEventListener('pointercancel', (e) => { if (e.isTrusted) { resume = 0; near = held = false; } }, true);
  };
  const send = (type, x, y) => canvas.dispatchEvent(new frame.contentWindow.PointerEvent(type, { bubbles: true, pointerId: 99, clientX: x, clientY: y }));
  frame.addEventListener('load', start);
  start();
  const drag = (ms) => {
    requestAnimationFrame(drag);
    if (ms < resume || !canvas || !(seen || held)) return;
    const { left, top, width, height } = canvas.getBoundingClientRect(), t = ms / 1000, x = left + width * (0.5 + 0.34 * Math.sin(t * 1.1)), y = top + height * (0.5 + 0.3 * Math.sin(t * 1.7 + 1)), stroke = t % 2.4 < 1.6 && seen && !near;
    if (stroke !== held) send(stroke ? 'pointerdown' : 'pointerup', x, y); else if (held) send('pointermove', x, y);
    held = stroke;
  };
  requestAnimationFrame(drag);
}

// A number in the explanation opens the list it stands in.
const openPart = () => { const part = /^#[\w-]+$/.test(location.hash) && document.querySelector(location.hash); const list = part && part.closest('details'); if (list) { list.open = true; part.scrollIntoView({ block: 'center' }); } };
addEventListener('hashchange', openPart);
for (const a of document.querySelectorAll('a.part')) a.addEventListener('click', () => setTimeout(openPart));
openPart();

const command = document.querySelector('#command'), said = document.querySelector('#copied');
document.querySelector('#copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(command.textContent);
    said.textContent = 'Copied. Put your address in place of the example.';
  } catch {
    getSelection().selectAllChildren(command);
    said.textContent = 'Your browser did not allow copying. The command is selected.';
  }
});
