// WebGPU tracer, runs after gl-hooks.js and adds to the same trace.
// Commands are collected while they are encoded and read when they are submitted, because a buffer written after a pass
// was encoded still reaches that pass. Uniform values are named from the layout the WGSL itself declares.
(function () {
  const w = self;
  const G = w.__mcgl;
  if (!G || !w.GPUDevice) return;

  // ---------- WGSL: which bytes of a uniform buffer are which value ----------
  const up = (to, n) => Math.ceil(n / to) * to;
  const bare = (code) => {
    let out = '', deep = 0;
    for (let i = 0; i < code.length; i++) {
      const two = code.slice(i, i + 2);
      if (two === '/*') { deep++; i++; }
      else if (deep && two === '*/') { deep--; i++; out += ' '; }
      else if (deep) continue;
      else if (two === '//') { while (i < code.length && code[i] !== '\n') i++; out += '\n'; }
      else out += code[i];
    }
    return out;
  };
  const split = (text) => {
    const out = [];
    let deep = 0, now = '';
    for (const c of text) {
      if (c === '<' || c === '(') deep++;
      if (c === '>' || c === ')') deep--;
      if (c === ',' && !deep) { out.push(now); now = ''; } else now += c;
    }
    return [...out, now].map((s) => s.trim()).filter(Boolean);
  };
  const member = (text) => {
    const marks = {};
    const rest = text.replace(/@(\w+)\s*(?:\(([^)]*)\))?/g, (_, k, v) => { marks[k] = v ?? true; return ''; });
    const m = /^\s*(\w+)\s*:\s*([\s\S]+?)\s*$/.exec(rest);
    return m && { name: m[1], type: m[2], marks };
  };
  const SHORT = { f: 'f32', i: 'i32', u: 'u32' };

  function read(code) {
    const text = bare(code);
    const structs = {}, names = {}, numbers = {};
    for (const [, name, body] of text.matchAll(/\bstruct\s+(\w+)\s*\{([^}]*)\}/g)) structs[name] = split(body).map(member).filter(Boolean);
    for (const [, name, type] of text.matchAll(/\balias\s+(\w+)\s*=\s*([^;]+);/g)) names[name] = type.trim();
    for (const [, name, n] of text.matchAll(/\bconst\s+(\w+)\s*(?::\s*\w+\s*)?=\s*(\d+)[iu]?\s*;/g)) numbers[name] = +n;

    // -> { size, align, parts: [{ path, type, kind, at: [byte offsets] }], flat: true for plain numbers, vectors, matrices and arrays of them }
    function layout(type) {
      type = type.replace(/\s+/g, '');
      if (names[type]) return layout(names[type]);
      const one = (size, align, kind, at) => ({ size, align, flat: true, parts: [{ path: '', type, kind, at }] });
      if (/^(f32|i32|u32)$/.test(type)) return one(4, 4, type, [0]);
      let m = /^vec([234])(?:<(f32|i32|u32)>|([fiu]))$/.exec(type);
      if (m) { const n = +m[1]; return one(n * 4, n === 2 ? 8 : 16, m[2] || SHORT[m[3]], Array.from({ length: n }, (_, i) => i * 4)); }
      m = /^mat([234])x([234])(?:<f32>|f)$/.exec(type);
      if (m) {
        const cols = +m[1], rows = +m[2], align = rows === 2 ? 8 : 16, stride = up(align, rows * 4);
        return one(cols * stride, align, 'f32', Array.from({ length: cols * rows }, (_, i) => Math.floor(i / rows) * stride + (i % rows) * 4));
      }
      m = /^array<(.+)>$/.exec(type);
      if (m) {
        const [of, count] = split(m[1]);
        const n = numbers[count] ?? +String(count).replace(/[iu]$/, '');
        const item = layout(of);
        if (!(n > 0)) throw new Error('unsized');
        const stride = up(item.align, item.size);
        if (item.flat) return one(n * stride, item.align, item.parts[0].kind, Array.from({ length: Math.min(n, 64) }, (_, i) => item.parts[0].at.map((a) => i * stride + a)).flat().slice(0, 64));
        const parts = [];
        for (let i = 0; i < Math.min(n, 4); i++) for (const p of item.parts) parts.push({ ...p, path: `[${i}]${p.path}`, at: p.at.map((a) => i * stride + a) });
        return { size: n * stride, align: item.align, parts };
      }
      if (!structs[type]) throw new Error('unknown type');
      let end = 0, align = 1;
      const parts = [];
      for (const f of structs[type]) {
        const inner = layout(f.type);
        const a = +f.marks.align || inner.align;
        const at = up(a, end);
        end = at + (+f.marks.size || inner.size);
        align = Math.max(align, a);
        for (const p of inner.parts) parts.push({ ...p, path: `.${f.name}${p.path}`, at: p.at.map((x) => at + x) });
      }
      return { size: up(align, end), align, parts };
    }

    const uniforms = [], pictures = [];
    for (const [, marks, space, name, type] of text.matchAll(/((?:@\w+\s*\([^)]*\)\s*)+)var\s*(<[^>]*>)?\s*(\w+)\s*:\s*([^;=]+);/g)) {
      const group = /@group\s*\(\s*(\d+)/.exec(marks), binding = /@binding\s*\(\s*(\d+)/.exec(marks);
      if (/^texture_/.test(type.trim())) pictures.push({ name, type: type.trim() });
      if (!group || !binding || !/uniform/.test(space || '')) continue;
      let parts;
      try { parts = layout(type).parts.map((p) => ({ ...p, name: name + p.path })); }
      catch { parts = [{ name: `group${group[1]}.binding${binding[1]}.raw`, type: 'raw f32 words', kind: 'f32', at: Array.from({ length: 16 }, (_, i) => i * 4) }]; }
      uniforms.push({ key: `${group[1]}.${binding[1]}`, group: +group[1], binding: +binding[1], parts });
    }

    const attributes = [];
    const entry = /@vertex\s+fn\s+\w+\s*\(/.exec(text);
    if (entry) {
      let deep = 1, i = entry.index + entry[0].length;
      const from = i;
      for (; i < text.length && deep; i++) deep += text[i] === '(' ? 1 : text[i] === ')' ? -1 : 0;
      for (const p of split(text.slice(from, i - 1)).map(member).filter(Boolean)) {
        for (const a of structs[p.type] ?? [p]) if (a.marks.location !== undefined) attributes.push({ name: a.name, type: a.type });
      }
    }
    return { uniforms, pictures, attributes };
  }

  // ---------- objects ----------
  const meta = new WeakMap();
  const of = (o, make) => { let m = o && meta.get(o); if (!m && o && make) meta.set(o, (m = make())); return m; };
  const note = (where, e) => { if (G.errors.length < 50) G.errors.push(`${where}: ${(e && e.message) || e}`); };
  const hook = (C, name, around) => {
    const original = C?.prototype?.[name];
    if (typeof original !== 'function') return;
    C.prototype[name] = function (...args) {
      let after;
      try { after = around.call(this, args); } catch (e) { note(name, e); }
      const result = original.apply(this, args);
      if (typeof after === 'function') try { after.call(this, result); } catch (e) { note(name, e); }
      return result;
    };
  };
  const programs = G.gpu.programs;
  let made = 0, textures = 0;

  const TOPOLOGY = { 'point-list': 'POINTS', 'line-list': 'LINES', 'line-strip': 'LINE_STRIP', 'triangle-list': 'TRIANGLES', 'triangle-strip': 'TRIANGLE_STRIP' };
  const factor = (f) => String(f).toUpperCase().replace(/-/g, '_');
  function stateOf(d) {
    const blend = d.fragment?.targets?.[0]?.blend?.color;
    const depth = d.depthStencil;
    return (blend ? `blend ${factor(blend.srcFactor ?? 'one')},${factor(blend.dstFactor ?? 'zero')}` : 'no-blend') +
      (depth?.depthCompare && depth.depthCompare !== 'always' ? ' depth' : '') +
      (d.primitive?.cullMode && d.primitive.cullMode !== 'none' ? ' cull' : '') +
      (depth && !depth.depthWriteEnabled ? ' no-depth-write' : '');
  }
  function describe(d, kind) {
    const stages = kind === 'compute' ? [d.compute] : [d.vertex, d.fragment].filter(Boolean);
    const codes = [...new Set(stages.map((s) => of(s.module)?.code ?? ''))];
    const seen = codes.map(read);
    const merged = (key) => [...new Map(seen.flatMap((s) => s[key]).map((x) => [x.key ?? x.name, x])).values()];
    const label = d.label || of(stages[0].module)?.label || '';
    return {
      id: `${G.prefix}w${++made}`, language: 'wgsl', kind, label, code: codes.join('\n'), entry: stages.map((s) => s.entryPoint ?? '').join(' '),
      bindings: merged('uniforms'), pictures: merged('pictures'), attributes: seen[0].attributes,
      mode: kind === 'draw' ? TOPOLOGY[d.primitive?.topology ?? 'triangle-list'] : null, state: kind === 'draw' ? stateOf(d) : null,
      ctx: null, draws: 0, maxCount: 0, maxInst: 0, snaps: [], unread: codes.some((c) => /\bvar\s*<\s*storage\b/.test(c)),
    };
  }
  function program(pipeline, p) {
    // Engines often make the same program several times; drawing it the same way, it is one program.
    p.variant = p.kind === 'draw' ? `${p.mode} ${p.state}` : '';
    const twin = programs.find((o) => o.kind === p.kind && o.code === p.code && o.entry === p.entry && o.variant === p.variant);
    if (!twin) programs.push(p);
    meta.set(pipeline, twin ?? p);
  }

  hook(GPUDevice, 'createShaderModule', ([d]) => (m) => meta.set(m, { code: String(d.code), label: d.label }));
  for (const [name, kind] of [['createRenderPipeline', 'draw'], ['createComputePipeline', 'compute']]) {
    hook(GPUDevice, name, ([d]) => (pl) => program(pl, describe(d, kind)));
    // Read at the call: the page may empty or reuse its description before the program arrives.
    hook(GPUDevice, `${name}Async`, ([d]) => { const p = describe(d, kind); return (promise) => { promise.then((pl) => program(pl, p), () => {}); }; });
  }
  hook(GPUDevice, 'createBindGroupLayout', ([d]) => (layout) => meta.set(layout, { dynamic: [...d.entries].filter((e) => e.buffer?.hasDynamicOffset).map((e) => e.binding) }));
  hook(GPUDevice, 'createBindGroup', ([d]) => (group) => {
    const entries = {};
    for (const e of d.entries) {
      const buffer = e.resource?.buffer ?? e.resource;
      if (meta.get(buffer)?.data) entries[e.binding] = { buffer, offset: e.resource.offset ?? 0 };
    }
    meta.set(group, { entries, dynamic: [...(of(d.layout)?.dynamic ?? [])].sort((a, b) => a - b) });
  });

  // A shadow copy of every small uniform buffer that the page alone writes. A copy between buffers is not seen, so after one its values are unknown.
  hook(GPUDevice, 'createBuffer', ([d]) => (buffer) => {
    if (d.usage & 0x40 && !(d.usage & 0x80) && d.size <= 65536) meta.set(buffer, { data: new Uint8Array(d.size), known: false, mapped: [] });
  });
  const copied = (buffer) => { const b = meta.get(buffer); if (b?.data) b.lost = true; };
  hook(GPUCommandEncoder, 'copyBufferToBuffer', ([, a, b]) => copied(a instanceof GPUBuffer ? a : b));
  hook(GPUCommandEncoder, 'clearBuffer', ([b]) => copied(b));
  hook(GPUCommandEncoder, 'copyTextureToBuffer', ([, d]) => copied(d.buffer));
  hook(GPUBuffer, 'getMappedRange', function ([offset = 0]) { return (range) => meta.get(this)?.mapped.push({ offset, range }); });
  hook(GPUBuffer, 'unmap', function () {
    const b = meta.get(this);
    for (const { offset, range } of b?.mapped.splice(0) ?? []) { if (range.byteLength) { b.data.set(new Uint8Array(range), offset); b.known = true; } }
  });
  hook(GPUQueue, 'writeBuffer', ([buffer, offset, data, from = 0, size]) => {
    const b = meta.get(buffer);
    if (!b?.data) return;
    const view = ArrayBuffer.isView(data);
    const each = view ? data.BYTES_PER_ELEMENT ?? 1 : 1;
    const all = view ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
    const bytes = all.subarray(from * each, size === undefined ? all.length : (from + size) * each);
    if (offset + bytes.length <= b.data.length) { b.data.set(bytes, offset); b.known = true; }
  });

  // ---------- where a pass draws ----------
  hook(GPUCanvasContext, 'configure', function ([d]) {
    const c = G.ctxInfo(this);
    if (!c) return;
    meta.set(this, { canvas: c.id });
    const card = of(d.device, () => ({ canvas: c.id }));
    if (card.canvas !== c.id) card.many = true;
  });
  hook(GPUCanvasContext, 'getCurrentTexture', function () {
    const c = G.ctxInfo(this);
    if (!c) return;
    c.drawn = (c.drawn || 0) + 1;
    return (texture) => meta.set(texture, { screen: c.id });
  });
  const target = (texture) => of(texture, () => ({ fb: `${G.prefix}g${++textures}`, texture }));
  hook(GPUTexture, 'createView', function () { return (view) => meta.set(view, target(this)); });

  // ---------- commands ----------
  hook(GPUDevice, 'createCommandEncoder', function () { return (encoder) => meta.set(encoder, { list: [], device: this }); });
  hook(GPUCommandEncoder, 'beginRenderPass', function ([d]) {
    const colour = [...(d.colorAttachments ?? [])].find(Boolean);
    const view = colour ? colour.resolveTarget ?? colour.view : d.depthStencilAttachment?.view;
    const to = view instanceof GPUTexture ? target(view) : meta.get(view);
    return (pass) => meta.set(pass, { encoder: meta.get(this), to, groups: {} });
  });
  hook(GPUCommandEncoder, 'beginComputePass', function () { return (pass) => meta.set(pass, { encoder: meta.get(this), groups: {} }); });
  hook(GPUDevice, 'createRenderBundleEncoder', () => (encoder) => meta.set(encoder, { list: [], groups: {} }));
  hook(GPURenderBundleEncoder, 'finish', function () { return (bundle) => meta.set(bundle, meta.get(this)?.list ?? []); });

  const add = (pass, command) => (pass.encoder ? pass.encoder.list.push({ ...command, device: pass.encoder.device, to: pass.to, vp: pass.vp }) : pass.list.push(command));
  for (const C of [w.GPURenderPassEncoder, w.GPUComputePassEncoder, w.GPURenderBundleEncoder]) {
    hook(C, 'setPipeline', function ([pipeline]) { const s = meta.get(this); if (s) s.pipeline = pipeline; });
    hook(C, 'setBindGroup', function ([index, group, offsets, start, length]) {
      const s = meta.get(this);
      if (s) s.groups = { ...s.groups, [index]: { group, offsets: offsets ? Array.from(offsets).slice(start ?? 0, start === undefined ? undefined : start + length) : [] } };
    });
    for (const [name, indirect] of [['draw'], ['drawIndexed'], ['drawIndirect', true], ['drawIndexedIndirect', true]]) {
      hook(C, name, function ([count, instances = 1]) {
        const s = meta.get(this);
        if (s) add(s, { pipeline: s.pipeline, groups: s.groups, n: indirect ? 0 : count, i: indirect ? 0 : instances });
      });
    }
  }
  for (const [name, indirect] of [['dispatchWorkgroups'], ['dispatchWorkgroupsIndirect', true]]) {
    hook(GPUComputePassEncoder, name, function ([x, y = 1, z = 1]) {
      const s = meta.get(this);
      if (s) add(s, { pipeline: s.pipeline, groups: s.groups, compute: indirect ? 'workgroups chosen by the card' : `${+x}x${+y}x${+z} workgroups` });
    });
  }
  hook(GPURenderPassEncoder, 'setViewport', function ([x, y, width, height]) { const s = meta.get(this); if (s) s.vp = `${x},${y},${width},${height}`; });
  hook(GPURenderPassEncoder, 'executeBundles', function ([bundles]) {
    const s = meta.get(this);
    if (!s) return;
    for (const b of bundles) for (const command of meta.get(b) ?? []) add(s, command);
    s.pipeline = null;
    s.groups = {};
  });
  hook(GPUCommandEncoder, 'finish', function () { return (buffer) => meta.set(buffer, meta.get(this)?.list ?? []); });
  hook(GPUQueue, 'submit', ([buffers]) => { for (const b of buffers) for (const command of meta.get(b) ?? []) run(command); });

  // ---------- one draw or dispatch ----------
  const round = (v) => (Number.isInteger(v) ? v : +v.toPrecision(6));
  function values(p, groups) {
    const out = {};
    for (const b of p.bindings) {
      const set = groups[b.group], group = meta.get(set?.group), entry = group?.entries[b.binding];
      const buffer = meta.get(entry?.buffer);
      if (!buffer?.known || buffer.lost) { p.unread = true; continue; }
      const moved = group.dynamic.indexOf(b.binding);
      const base = entry.offset + (moved < 0 ? 0 : set.offsets[moved] ?? 0);
      const view = new DataView(buffer.data.buffer);
      for (const part of b.parts) {
        const get = part.kind === 'i32' ? 'getInt32' : part.kind === 'u32' ? 'getUint32' : 'getFloat32';
        if (part.at.every((a) => base + a + 4 <= buffer.data.length)) out[part.name] = part.at.map((a) => round(view[get](base + a, true)));
      }
    }
    return out;
  }
  // A program that draws several canvases is told once for each, because its counts and values are different there.
  function onCanvas(p, canvas) {
    if ((p.ctx ??= canvas) === canvas) return p;
    p.others ??= new Map();
    if (!p.others.has(canvas)) {
      const other = { ...p, id: `${G.prefix}w${++made}`, ctx: canvas, draws: 0, maxCount: 0, maxInst: 0, snaps: [] };
      programs.push(other);
      p.others.set(canvas, other);
    }
    return p.others.get(canvas);
  }
  // On a card that serves many canvases, hidden work is taken for that of the canvas drawn next in the same frame. The report says so.
  let waiting = [];
  const settle = (canvas) => { for (const job of waiting.splice(0)) tell(job, canvas ?? job.first); };
  const end = G.end;
  G.end = () => { settle(); end(); };
  function run(command) {
    const base = meta.get(command.pipeline), card = meta.get(command.device), screen = command.to?.screen;
    if (!base || !(screen ?? card?.canvas)) return;
    const f = G.frame();
    if (!f.dropped) f.rn = window.__mcClock?.thrown?.() ?? 0;
    // Read now: the page may write other values before the canvas is known.
    const job = { command, base, f, card, first: card?.canvas, now: f.dropped || f.d.length + waiting.length >= G.maxDraws ? {} : values(base, command.groups) };
    if (waiting.length && waiting[0].f !== f) settle();
    if (screen) settle(screen);
    else if (card.many) { card.assumed = true; waiting.push(job); return; }
    tell(job, screen ?? card.canvas);
  }
  function tell({ command, base, f, card, now }, canvas) {
    const p = onCanvas(base, canvas);
    p.assumed ||= !!card?.assumed;
    p.unread ||= base.unread;
    p.draws++;
    p.state ??= `compute, ${command.compute}`;
    p.maxCount = Math.max(p.maxCount, command.n || 0);
    p.maxInst = Math.max(p.maxInst, command.i || 0);
    if (f.dropped) return;
    const ord = (f.pc[p.id] = (f.pc[p.id] || 0) + 1) - 1;
    if (f.d.length >= G.maxDraws) { f.more++; return; }
    const texture = command.to?.texture;
    f.d.push({
      c: canvas, p: p.id, m: p.mode ?? undefined, n: command.n, i: command.i > 1 ? command.i : undefined,
      fb: command.compute ? 'compute' : command.to?.screen ? 0 : command.to?.fb ?? 0,
      st: command.compute ? `compute, ${command.compute}` : p.state,
      vp: command.compute ? undefined : command.vp ?? (texture ? `0,0,${texture.width},${texture.height}` : undefined),
    });
    const last = (p.snaps[ord] ??= {});
    let delta = null;
    for (const [name, v] of Object.entries(now)) {
      const before = last[name];
      if (!before || before.length !== v.length || v.some((x, i) => x !== before[i])) (delta ??= {})[name] = last[name] = v;
    }
    if (delta) f.u[`${p.id}#${ord}`] = delta;
  }
})()
