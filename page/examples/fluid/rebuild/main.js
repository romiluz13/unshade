import * as THREE from 'three';
import { hash, screenVertex } from './vendor/blocks.js';

const FLOW_RES = 128;
const PAINT_RES = 1024;
const GLOW_RES = 256;
const RAY_RES = 196;
const SOLVER_ROUNDS = 20;
// Gold and ash stay under full strength: yellow reads far brighter than any other hue and floods the glow.
const BRIGHT_GLAZES = [
  [0.95, 0.14, 0.0],
  [0.68, 0.4, 0.0],
  [0.85, 0.0, 0.3],
  [0.6, 0.48, 0.32],
];
const DEEP_GLAZES = [
  [0.5, 0.0, 0.04],
  [0.02, 0.1, 0.9],
  [0.0, 0.5, 0.34],
  [0.38, 0.0, 0.62],
];
const SWIRL_KEEP = 40;

const stage = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.autoClear = false;
const canvas = renderer.domElement;
stage.append(canvas);

const scene = new THREE.Scene();
const camera = new THREE.Camera();
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
quad.frustumCulled = false;
scene.add(quad);

const head = /* glsl */ `
varying vec2 vUv;
uniform vec2 px;
vec4 peek(sampler2D map, float dx, float dy) { return texture(map, vUv + vec2(dx, dy) * px); }
`;

function program(body, names, extra = {}) {
  const uniforms = { px: { value: new THREE.Vector2() } };
  for (const name of names) uniforms[name] = { value: null };
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: screenVertex,
    fragmentShader: head + body,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    ...extra,
  });
}

const addOn = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };

const spinFinder = program(/* glsl */ `
uniform sampler2D flow;
void main() {
  float across = peek(flow, 1.0, 0.0).y - peek(flow, -1.0, 0.0).y;
  float along = peek(flow, 0.0, 1.0).x - peek(flow, 0.0, -1.0).x;
  gl_FragColor = vec4((across - along) * 0.5);
}`, ['flow']);

const spinKeeper = program(/* glsl */ `
uniform sampler2D flow, spin;
uniform float step_;
void main() {
  vec2 slope = vec2(
    abs(peek(spin, 1.0, 0.0).r) - abs(peek(spin, -1.0, 0.0).r),
    abs(peek(spin, 0.0, 1.0).r) - abs(peek(spin, 0.0, -1.0).r));
  vec2 kick = vec2(slope.y, -slope.x) / max(length(slope), 0.0002);
  vec2 moved = texture(flow, vUv).xy + kick * texture(spin, vUv).r * float(${SWIRL_KEEP}) * step_;
  gl_FragColor = vec4(clamp(moved, -1000.0, 1000.0), 0.0, 1.0);
}`, ['flow', 'spin', 'step_']);

// Pressure lives in red and the outflow it has to cancel in green, so one image feeds the solver.
const outflow = program(/* glsl */ `
uniform sampler2D flow, press;
void main() {
  vec2 here = texture(flow, vUv).xy;
  vec2 lo = vUv - px, hi = vUv + px;
  float west = lo.x < 0.0 ? -here.x : peek(flow, -1.0, 0.0).x;
  float east = hi.x > 1.0 ? -here.x : peek(flow, 1.0, 0.0).x;
  float south = lo.y < 0.0 ? -here.y : peek(flow, 0.0, -1.0).y;
  float north = hi.y > 1.0 ? -here.y : peek(flow, 0.0, 1.0).y;
  gl_FragColor = vec4(texture(press, vUv).r * 0.8, 0.5 * (east - west + north - south), 0.0, 1.0);
}`, ['flow', 'press']);

const relax = program(/* glsl */ `
uniform sampler2D press;
void main() {
  float out_ = texture(press, vUv).g;
  float ring = peek(press, 1.0, 0.0).r + peek(press, -1.0, 0.0).r
             + peek(press, 0.0, 1.0).r + peek(press, 0.0, -1.0).r;
  gl_FragColor = vec4(0.25 * (ring - out_), out_, 0.0, 1.0);
}`, ['press']);

const settle = program(/* glsl */ `
uniform sampler2D flow, press;
void main() {
  vec2 downhill = vec2(
    peek(press, -1.0, 0.0).r - peek(press, 1.0, 0.0).r,
    peek(press, 0.0, -1.0).r - peek(press, 0.0, 1.0).r);
  gl_FragColor = vec4(texture(flow, vUv).xy + downhill, 0.0, 1.0);
}`, ['flow', 'press']);

const carry = program(/* glsl */ `
uniform sampler2D flow, cargo;
uniform float step_, fade;
void main() {
  vec2 origin = vUv - texture(flow, vUv).xy * px * step_;
  gl_FragColor = texture(cargo, origin) / (1.0 + fade * step_);
}`, ['flow', 'cargo', 'step_', 'fade']);

const dab = program(/* glsl */ `
uniform vec2 centre;
uniform vec3 load;
uniform float wide, spread;
void main() {
  vec2 away = vUv - centre;
  away.x *= wide;
  gl_FragColor = vec4(load * exp(-dot(away, away) / spread), 0.0);
}`, ['centre', 'load', 'wide', 'spread'], addOn);

const hotOnly = program(/* glsl */ `
uniform sampler2D paint;
void main() {
  vec3 tone = texture(paint, vUv).rgb;
  float peak = max(tone.r, max(tone.g, tone.b));
  float over = peak - 0.6;
  float bend = clamp(over + 0.42, 0.0, 0.84);
  gl_FragColor = vec4(tone * (max(over, bend * bend / 1.68) / max(peak, 0.0001)), 1.0);
}`, ['paint']);

const softenBody = /* glsl */ `
uniform sampler2D map;
void main() {
  gl_FragColor = 0.25 * (peek(map, -0.75, -0.75) + peek(map, 0.75, -0.75)
                       + peek(map, -0.75, 0.75) + peek(map, 0.75, 0.75));
}`;
const shrink = program(softenBody, ['map']);
const swell = program(softenBody, ['map'], addOn);

const shafts = program(/* glsl */ `
uniform sampler2D paint;
float gap(vec2 at) {
  vec3 tone = texture(paint, at).rgb;
  return 1.0 - clamp(20.0 * max(tone.r, max(tone.g, tone.b)), 0.0, 0.8);
}
void main() {
  vec2 stride = (vUv - vec2(0.45, 0.62)) * (0.3 / 16.0);
  float total = gap(vUv), strength = 1.0;
  for (int i = 1; i <= 16; i++) {
    total += gap(vUv - stride * float(i)) * strength;
    strength *= 0.95;
  }
  gl_FragColor = vec4(total * 0.7);
}`, ['paint']);

const smear = program(/* glsl */ `
uniform sampler2D map;
uniform vec2 way;
void main() {
  vec2 reach = way * px * 1.333;
  gl_FragColor = texture(map, vUv) * 0.294
    + (texture(map, vUv + reach) + texture(map, vUv - reach)) * 0.353;
}`, ['map', 'way']);

const show = program(hash + /* glsl */ `
uniform sampler2D paint, glow, light;
uniform vec2 glowPx;
float thickness(float dx, float dy) { return length(peek(paint, dx, dy).rgb); }
void main() {
  float ex = thickness(1.0, 0.0) - thickness(-1.0, 0.0);
  float ey = thickness(0.0, 1.0) - thickness(0.0, -1.0);
  float lift = length(px);
  float facing = lift / length(vec3(ex, ey, lift));
  float relief = clamp(facing + 0.7, 0.7, 1.0);
  float lit = texture(light, vUv).r;
  vec3 halo = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 side = i < 2 ? vec2(float(i * 2 - 1), 0.0) : vec2(0.0, float(i * 2 - 5));
    halo += texture(glow, vUv + side * glowPx).rgb;
  }
  halo *= 0.2 * lit;
  halo = max(1.055 * pow(max(halo, 0.0), vec3(1.0 / 2.4)) - 0.055, 0.0);
  // Dithered after the curve, which would otherwise magnify the noise in the dark many times over.
  halo += (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(texture(paint, vUv).rgb * relief * lit + halo, 1.0);
}`, ['paint', 'glow', 'light', 'glowPx']);

function image(w, h) {
  return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
}

function pair(w, h) {
  return {
    now: image(w, h), next: image(w, h),
    flip() { [this.now, this.next] = [this.next, this.now]; },
    dispose() { this.now.dispose(); this.next.dispose(); },
  };
}

function draw(material, target, values = {}, texelsOf = target) {
  for (const key in values) material.uniforms[key].value = values[key];
  if (texelsOf) material.uniforms.px.value.set(1 / texelsOf.width, 1 / texelsOf.height);
  quad.material = material;
  renderer.setRenderTarget(target);
  renderer.render(scene, camera);
}

function grid(short, aspect) {
  const long = Math.min(Math.round(short * Math.max(aspect, 1 / aspect)), renderer.capabilities.maxTextureSize);
  return aspect >= 1 ? [long, short] : [short, long];
}

let flow, press, paint, spin, hot, mips, light, lightTmp;
let cssW = 0, cssH = 0, aspect = 1;

function resize() {
  const w = Math.max(1, stage.clientWidth);
  const h = Math.max(1, stage.clientHeight);
  if (w === cssW && h === cssH) return;
  cssW = w;
  cssH = h;
  aspect = w / h;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(w, h, false);

  const kept = { flow, paint };
  if (flow) for (const item of [press, spin, hot, light, lightTmp, ...mips]) item.dispose();
  flow = pair(...grid(FLOW_RES, aspect));
  press = pair(...grid(FLOW_RES, aspect));
  spin = image(...grid(FLOW_RES, aspect));
  paint = pair(...grid(PAINT_RES, aspect));
  hot = image(...grid(GLOW_RES, aspect));
  mips = [];
  let [mw, mh] = grid(GLOW_RES, aspect);
  for (let i = 0; i < 7; i++) {
    mw >>= 1;
    mh >>= 1;
    if (mw < 2 || mh < 2) break;
    mips.push(image(mw, mh));
  }
  light = image(...grid(RAY_RES, aspect));
  lightTmp = image(...grid(RAY_RES, aspect));

  if (kept.flow) {
    for (const [from, to] of [[kept.flow, flow], [kept.paint, paint]]) {
      draw(carry, to.now, { flow: null, cargo: from.now.texture, step_: 0, fade: 0 });
      from.dispose();
    }
  }
}

const pointer = { down: false, moved: false, x: 0, y: 0, dx: 0, dy: 0, deep: false, tint: BRIGHT_GLAZES[0] };
let tintClock = 0;

// Bright and deep take turns so that one stroke lays down veins that stay readable as they curl.
function nextTint() {
  pointer.deep = !pointer.deep;
  const set = pointer.deep ? DEEP_GLAZES : BRIGHT_GLAZES;
  pointer.tint = set[Math.floor(Math.random() * set.length)];
}

function locate(event) {
  const box = canvas.getBoundingClientRect();
  return [(event.clientX - box.left) / box.width, 1 - (event.clientY - box.top) / box.height];
}

canvas.addEventListener('pointerdown', (event) => {
  [pointer.x, pointer.y] = locate(event);
  pointer.down = true;
  pointer.moved = false;
  nextTint();
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener('pointermove', (event) => {
  if (!pointer.down) return;
  const [x, y] = locate(event);
  pointer.dx = (x - pointer.x) * Math.min(aspect, 1);
  pointer.dy = (y - pointer.y) / Math.max(aspect, 1);
  pointer.x = x;
  pointer.y = y;
  pointer.moved = pointer.dx !== 0 || pointer.dy !== 0;
});

for (const type of ['pointerup', 'pointercancel', 'blur']) {
  addEventListener(type, () => { pointer.down = false; });
}

const centre = new THREE.Vector2();
const load = new THREE.Vector3();

function pour() {
  centre.set(pointer.x, pointer.y);
  const shape = { centre, wide: aspect, spread: 0.0025 * Math.max(aspect, 1), load };
  load.set(pointer.dx * 6000, pointer.dy * 6000, 0);
  draw(dab, flow.now, shape);
  load.fromArray(pointer.tint).multiplyScalar(0.15);
  draw(dab, paint.now, shape);
}

function simulate(step) {
  draw(spinFinder, spin, { flow: flow.now.texture });
  draw(spinKeeper, flow.next, { flow: flow.now.texture, spin: spin.texture, step_: step });
  flow.flip();

  draw(outflow, press.next, { flow: flow.now.texture, press: press.now.texture });
  press.flip();
  for (let i = 0; i < SOLVER_ROUNDS; i++) {
    draw(relax, press.next, { press: press.now.texture });
    press.flip();
  }
  draw(settle, flow.next, { flow: flow.now.texture, press: press.now.texture });
  flow.flip();

  // Velocity is stored in flow-grid cells, so both moves use the flow grid's texel size.
  draw(carry, flow.next, { flow: flow.now.texture, cargo: flow.now.texture, step_: step, fade: 0.2 });
  flow.flip();
  draw(carry, paint.next, { flow: flow.now.texture, cargo: paint.now.texture, step_: step, fade: 1 }, flow.now);
  paint.flip();
}

const way = new THREE.Vector2();
const glowPx = new THREE.Vector2();

function present() {
  const colour = paint.now.texture;

  draw(hotOnly, hot, { paint: colour });
  let source = hot;
  for (const level of mips) {
    draw(shrink, level, { map: source.texture }, source);
    source = level;
  }
  for (let i = mips.length - 2; i >= 0; i--) {
    draw(swell, mips[i], { map: mips[i + 1].texture }, mips[i + 1]);
  }

  draw(shafts, light, { paint: colour });
  draw(smear, lightTmp, { map: light.texture, way: way.set(1, 0) });
  draw(smear, light, { map: lightTmp.texture, way: way.set(0, 1) });

  glowPx.set(1 / mips[0].width, 1 / mips[0].height);
  show.uniforms.px.value.set(1 / cssW, 1 / cssH);
  draw(show, null, { paint: colour, glow: mips[0].texture, light: light.texture, glowPx }, null);
}

let before;
function frame(ms) {
  const step = before === undefined ? 1 / 60 : Math.min(Math.max((ms - before) / 1000, 0), 1 / 60);
  before = ms;
  resize();

  tintClock += step * 10;
  if (tintClock >= 1) {
    tintClock %= 1;
    nextTint();
  }
  if (pointer.moved) {
    pointer.moved = false;
    pour();
  }
  simulate(step);
  present();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
