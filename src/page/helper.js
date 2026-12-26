// Runs in the page before its own scripts: opens shadow roots so canvases can be found, and picks, frames and hides them.
(function () {
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (o) { return attach.call(this, { ...o, mode: 'open' }); };
  // Loading work that is not a download. The driver holds the page's clock while any of it is under way.
  let working = 0;
  const follow = (owner, names) => {
    for (const name of names) {
      const original = owner?.[name];
      if (typeof original !== 'function') continue;
      owner[name] = function (...args) {
        const result = original.apply(this, args);
        if (result && typeof result.then === 'function') { working++; const over = () => { working--; }; result.then(over, over); }
        return result;
      };
    }
  };
  follow(window, ['createImageBitmap']);
  follow(HTMLImageElement.prototype, ['decode']);
  follow(Response.prototype, ['arrayBuffer', 'blob', 'json', 'text']);
  follow(Blob.prototype, ['arrayBuffer', 'text']);
  follow(WebAssembly, ['instantiate', 'instantiateStreaming', 'compile', 'compileStreaming']);
  follow(window.BaseAudioContext?.prototype, ['decodeAudioData']);
  follow(FontFace.prototype, ['load']);
  follow(window.GPU?.prototype, ['requestAdapter']);
  follow(window.GPUAdapter?.prototype, ['requestDevice']);
  follow(window.GPUDevice?.prototype, ['createRenderPipelineAsync', 'createComputePipelineAsync']);
  const toBlob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (done, ...rest) { working++; return toBlob.call(this, (b) => { working--; done(b); }, ...rest); };
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  const loading = new WeakSet();
  Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(v) {
    if (v && !loading.has(this)) {
      loading.add(this);
      working++;
      const over = () => { if (loading.delete(this)) working--; };
      this.addEventListener('load', over, { once: true });
      this.addEventListener('error', over, { once: true });
      if (this.loading === 'lazy') over();
    }
    src.set.call(this, v);
  } });
  // "Is this shader ready yet?" is answered only once it is.
  for (const P of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!P) continue;
    const ask = P.prototype.getProgramParameter;
    P.prototype.getProgramParameter = function (p, what) { if (what !== 0x91b1) return ask.call(this, p, what); ask.call(this, p, this.LINK_STATUS); return true; };
  }
  const list = () => window.__mcgl.ctxs.filter((c) => c._canvas instanceof HTMLCanvasElement && c._canvas.isConnected);
  const box = (el) => {
    const r = el.getBoundingClientRect();
    const x = Math.max(0, r.left), y = Math.max(0, r.top);
    return { x, y, width: Math.max(0, Math.min(innerWidth, r.right) - x), height: Math.max(0, Math.min(innerHeight, r.bottom) - y) };
  };
  // ---------- the one button that may be pressed ----------
  const NEVER = /cookie|consent|gdpr|privacy|\bterms\b|\bsign[\s_-]*(in|up|on)\b|\blog[\s_-]*(in|on)\b|password|account|register|subscribe|payment|checkout|purchase|credit card|\bpay\b|\bbuy\b|captcha|not a robot|\baccept\b|\bagree\b/i;
  const TIED = /\bby (click|enter|continu|press|start|explor|proceed)/i;
  const plain = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  const above = (el) => el.parentElement ?? el.getRootNode().host ?? null;
  const all = function* (root) { for (const el of root.querySelectorAll('*')) { yield el; if (el.shadowRoot) yield* all(el.shadowRoot); } };
  const holds = (outer, inner) => { for (let el = inner; el; el = above(el)) if (el === outer) return true; return false; };
  const onTop = (el, x, y) => {
    let hit = document.elementFromPoint(x, y);
    while (hit?.shadowRoot?.elementFromPoint(x, y) && hit.shadowRoot.elementFromPoint(x, y) !== hit) hit = hit.shadowRoot.elementFromPoint(x, y);
    return !!hit && holds(el, hit);
  };
  function forbidden(el) {
    if (el.form) return true;
    let below = el;
    for (let at = el; at; below = at, at = above(at)) {
      if (at.tagName === 'FORM') return true;
      if (at === document.documentElement) continue;
      if (at === document.body) {
        // At page level only words right next to it that tie the press to something count.
        const words = (n) => (n && !n.querySelector('button,a,input') ? n.innerText : ''); // a sibling with its own button speaks for that one
        const near = [words(below.previousElementSibling), words(below.nextElementSibling), ...[...at.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent)];
        if (near.some((t) => TIED.test(t ?? ''))) return true;
        continue;
      }
      if (NEVER.test(['id', 'class', 'aria-label', 'title', 'href'].map((a) => at.getAttribute(a) ?? '').join(' '))) return true;
      const text = at.innerText ?? '';
      if (text.length < 1500 && NEVER.test(text)) return true;
    }
    return false;
  }
  function button(words) {
    let hits = [];
    for (const el of all(document)) {
      const input = el.tagName === 'INPUT' && /^(button|submit)$/.test(el.type);
      if (!input && (el.textContent?.length ?? 0) > 200) continue;
      const text = plain(input ? el.value : el.innerText);
      if (!words.includes(text)) continue;
      if (!el.matches('button,a,[role=button],input') && getComputedStyle(el).cursor !== 'pointer') continue;
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (r.width < 8 || r.height < 8 || el.disabled || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || !onTop(el, x, y)) continue;
      hits.push({ el, text, x, y });
    }
    // A button and the words inside it are one button.
    hits = hits.filter((h) => !hits.some((o) => o !== h && holds(o.el, h.el)));
    hits = hits.filter((h) => !forbidden(h.el));
    return hits.length === 1 ? { text: hits[0].text, x: hits[0].x, y: hits[0].y } : null;
  }
  // From the press on, the page may not take us to another site.
  let gone = false;
  function stay() {
    const away = (url) => { try { const u = new URL(url, location.href); return /^https?:/.test(u.protocol) && u.origin !== location.origin; } catch { return false; } };
    window.navigation?.addEventListener('navigate', (e) => { if (away(e.destination.url)) { e.preventDefault(); gone = true; } });
    window.open = (url) => { if (url && away(url)) gone = true; return null; };
    addEventListener('click', (e) => { const a = e.composedPath().find((n) => n instanceof HTMLAnchorElement && n.href); if (a && away(a.href)) { e.preventDefault(); gone = true; } }, true);
  }

  // While we film, no page goes anywhere. That it wanted to is told. An address change that the page handles itself is no leaving.
  let left = false;
  const own = new WeakSet(), take = window.NavigateEvent?.prototype.intercept;
  if (take) NavigateEvent.prototype.intercept = function (...a) { const taken = take.apply(this, a); own.add(this); return taken; };
  function hold() {
    window.__unshadeHeld = true;
    window.navigation?.addEventListener('navigate', (e) => { if (e.cancelable && !e.destination.sameDocument && !own.has(e)) { e.preventDefault(); left = true; } });
  }

  // ---------- what else is there ----------
  // Nearly every page has small SVG signs, so only one of some size counts.
  function seen(smallest) {
    const out = { video: 0, css3d: 0, svg: 0, silentCanvas: 0, worker: 0 };
    for (const c of window.__mcgl.ctxs) if (c.type === 'worker') out.worker++;
    for (const el of all(document)) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (el.tagName === 'VIDEO') out.video++;
      else if (el.tagName === 'svg' && !el.ownerSVGElement && r.width * r.height >= smallest) out.svg++;
      else if (el.tagName === 'CANVAS') {
        const own = window.__mcgl.ctxs.filter((c) => c._canvas === el);
        if (!own.some((c) => c.drawn || c.type === 'worker')) out.silentCanvas++;
      }
      const s = getComputedStyle(el);
      if (s.transformStyle === 'preserve-3d' || s.transform.startsWith('matrix3d')) out.css3d++;
    }
    return out;
  }

  // A page that keeps strangers out. Asked only when nothing 3D was found or the answer was an error.
  const HUMAN = /just a moment|checking your browser|verify (that )?you('| a)re (a )?human|are you (a )?(human|robot)|not a robot|captcha|attention required/i;
  function wall() {
    const words = [document.title, ...[...document.querySelectorAll('h1,h2')].slice(0, 5).map((h) => h.innerText)].join(' ');
    const frames = [...document.querySelectorAll('iframe')].map((f) => `${f.title} ${f.src}`).join(' ');
    if (HUMAN.test(words) || /captcha|challenges\.cloudflare/i.test(frames)) return 'human';
    return [...document.querySelectorAll('input[type=password]')].some((i) => i.checkVisibility()) ? 'login' : null;
  }

  // In a frame where no script may run, a parser reads what stands in noscript. The clock would never get its turn there.
  let locked;
  function isLocked() {
    if (locked === undefined) {
      const probe = document.createElement('div');
      try { probe.innerHTML = '<noscript><b></b></noscript>'; } catch { /* the page allows no markup from text, so its scripts run */ }
      locked = !!probe.querySelector('b');
    }
    return locked;
  }

  const style = '*{visibility:hidden!important}canvas[data-unshade],iframe[data-unshade]{visibility:visible!important}';
  window.__unshade = {
    working: () => working,
    locked: isLocked,
    button, stay, hold, wouldLeave: () => left, left: () => gone, seen, wall,
    canvases: () => list().map((c) => {
      const r = c._canvas.getBoundingClientRect();
      return { id: c.id, kind: c.type, drawn: c.drawn || 0, seen: box(c._canvas), top: Math.round(r.top + scrollY), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height), pixels: [c._canvas.width, c._canvas.height] };
    }),
    only(id) {
      document.querySelectorAll('style[data-unshade]').forEach((s) => s.remove());
      for (const c of list()) c._canvas.toggleAttribute('data-unshade', c.id === id);
      const c = list().find((x) => x.id === id);
      if (!c) return null;
      const roots = [document];
      for (let root = c._canvas.getRootNode(); root.host; root = root.host.getRootNode()) roots.push(root);
      for (const root of roots) {
        const s = document.createElement('style');
        s.dataset.unshade = '';
        s.textContent = style;
        (root.head || root).append(s);
      }
      return box(c._canvas);
    },
  };
})()
