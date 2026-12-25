import * as THREE from 'three';
import { hash } from './vendor/blocks.js';

const COLS = 500;
const ROWS = 400;
const COUNT = COLS * ROWS;

const RING_GAP = 0.3;
const BEAD_GAP = 0.19;
const DOT = 0.12;

const REACH = 3;
const SOURCE_DEPTH = 1;
const GRAVITY = 0.00098;

const view = document.documentElement;
const renderer = new THREE.WebGLRenderer();
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(view.clientWidth, view.clientHeight);
renderer.setClearColor(0x000000, 1);
document.body.append(renderer.domElement);
const canvas = renderer.domElement;

const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
sheet.frustumCulled = false;

function restingPlaces() {
  const data = new Float32Array(COUNT * 4);
  let n = 0;
  for (let ring = 1; n < COUNT; ring++) {
    const radius = ring * RING_GAP;
    const beads = Math.floor((Math.PI * 2 * radius) / BEAD_GAP);
    for (let b = 0; b < beads && n < COUNT; b++, n++) {
      const a = (b / beads) * Math.PI * 2 + ring * 2.39996;
      data.set([Math.cos(a) * radius, 0, Math.sin(a) * radius, 1], n * 4);
    }
  }
  const tex = new THREE.DataTexture(data, COLS, ROWS, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  return tex;
}

const stateTarget = () => new THREE.WebGLRenderTarget(COLS, ROWS, {
  count: 2,
  type: THREE.FloatType,
  minFilter: THREE.NearestFilter,
  magFilter: THREE.NearestFilter,
  depthBuffer: false,
});
let now = stateTarget();
let next = stateTarget();

const passMaterial = (body, uniforms) => new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3,
  uniforms,
  depthTest: false,
  depthWrite: false,
  blending: THREE.NoBlending,
  vertexShader: /* glsl */ `
    void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    layout(location = 0) out highp vec4 placeOut;
    layout(location = 1) out highp vec4 speedOut;
    ${body}
  `,
});

const settle = passMaterial(/* glsl */ `
  uniform sampler2D rest;
  void main() {
    placeOut = texelFetch(rest, ivec2(gl_FragCoord.xy), 0);
    speedOut = vec4(0.0);
  }
`, { rest: { value: restingPlaces() } });

const drift = passMaterial(/* glsl */ `
  uniform sampler2D places;
  uniform sampler2D speeds;
  uniform float weight;
  void main() {
    ivec2 me = ivec2(gl_FragCoord.xy);
    vec3 at = texelFetch(places, me, 0).xyz;
    vec3 going = texelFetch(speeds, me, 0).xyz;
    going.y -= weight;
    at += going;
    going *= 0.99;
    if (at.y < 0.0) {
      at.y = 0.0;
      going *= vec3(0.9, -0.8, 0.9);
    }
    placeOut = vec4(at, 1.0);
    speedOut = vec4(going, 0.0);
  }
`, { places: { value: null }, speeds: { value: null }, weight: { value: GRAVITY } });

const splash = passMaterial(/* glsl */ `
  uniform sampler2D places;
  uniform sampler2D speeds;
  uniform vec3 source;
  uniform float reach;
  ${hash}
  void main() {
    ivec2 me = ivec2(gl_FragCoord.xy);
    vec4 at = texelFetch(places, me, 0);
    vec3 going = texelFetch(speeds, me, 0).xyz;
    vec3 away = at.xyz - source;
    float far = length(away);
    float closeness = clamp(1.0 - far / reach, 0.0, 1.0);
    float kick = closeness * reach * mix(0.005, 0.02, hash12(gl_FragCoord.xy));
    going += normalize(away) * kick;
    placeOut = at;
    speedOut = vec4(going, 0.0);
  }
`, { places: { value: null }, speeds: { value: null }, source: { value: new THREE.Vector3() }, reach: { value: REACH } });

function advance(material) {
  if (material.uniforms.places) {
    material.uniforms.places.value = now.textures[0];
    material.uniforms.speeds.value = now.textures[1];
  }
  sheet.material = material;
  renderer.setRenderTarget(next);
  renderer.render(sheet, flat);
  renderer.setRenderTarget(null);
  [now, next] = [next, now];
}
advance(settle);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, view.clientWidth / view.clientHeight, 0.1, 1000);

const floor = new THREE.PolarGridHelper(57, 28, 24, 160, 0x34346a, 0x34346a);
scene.add(floor);

const quad = new THREE.PlaneGeometry(1, 1);
const swarm = new THREE.InstancedBufferGeometry();
swarm.index = quad.index;
swarm.setAttribute('position', quad.getAttribute('position'));
swarm.setAttribute('uv', quad.getAttribute('uv'));
const glow = new Float32Array(COUNT * 2);
for (let i = 0; i < glow.length; i++) glow[i] = Math.random();
swarm.setAttribute('glow', new THREE.InstancedBufferAttribute(glow, 2));
swarm.instanceCount = COUNT;

const plankton = new THREE.ShaderMaterial({
  transparent: true,
  uniforms: { places: { value: null }, size: { value: DOT } },
  vertexShader: /* glsl */ `
    uniform sampler2D places;
    uniform float size;
    attribute vec2 glow;
    varying vec2 vFace;
    varying vec2 vGlow;
    void main() {
      int wide = textureSize(places, 0).x;
      vec3 home = texelFetch(places, ivec2(gl_InstanceID % wide, gl_InstanceID / wide), 0).xyz;
      vec4 seen = viewMatrix * vec4(home, 1.0);
      seen.xy += position.xy * size;
      vFace = uv;
      vGlow = glow;
      gl_Position = projectionMatrix * seen;
    }
  `,
  fragmentShader: /* glsl */ `
    varying vec2 vFace;
    varying vec2 vGlow;
    const vec3 ULTRAVIOLET = vec3(0.22, 0.0, 1.0);
    const vec3 LAGOON = vec3(0.0, 1.0, 0.16);
    void main() {
      float r = length(vFace - 0.5) * 2.0;
      // The soft edge has to end close to the quad's side, or the disc is cut flat there.
      float cover = clamp(0.25 + (1.0 - r) / fwidth(r), 0.0, 1.0);
      if (cover <= 0.0) discard;
      vec2 lit = vFace * vGlow;
      gl_FragColor = vec4(ULTRAVIOLET * lit.x + LAGOON * lit.y, cover);
    }
  `,
});
const dots = new THREE.Mesh(swarm, plankton);
dots.frustumCulled = false;
scene.add(dots);

const buffer = renderer.getDrawingBufferSize(new THREE.Vector2());
const hidden = new THREE.WebGLRenderTarget(buffer.x, buffer.y, { type: THREE.HalfFloatType });
const present = new THREE.ShaderMaterial({
  depthTest: false,
  depthWrite: false,
  uniforms: { picture: { value: hidden.texture } },
  vertexShader: /* glsl */ `
    varying vec2 vAt;
    void main() { vAt = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D picture;
    varying vec2 vAt;
    void main() {
      gl_FragColor = vec4(texture2D(picture, vAt).rgb, 1.0);
      #include <colorspace_fragment>
    }
  `,
});

const START_PITCH = 0.82;
const START_DISTANCE = 10;
// Dragging swings the viewer about a point this far beyond what they look at, so a drag
// travels out to a wide view instead of turning on the spot among the nearest dots.
const SWING_DEPTH = 12;
const turned = { around: 0, lift: 0 };
const swing = new THREE.Euler(0, 0, 0, 'YXZ');
const pivot = new THREE.Vector3(0, 0, 3.48);

// Puts the centre of the rings in the upper right whatever the window shape.
const framePivot = () => { pivot.x = -2.54 * camera.aspect; };
framePivot();

function placeCamera() {
  const distance = START_DISTANCE + 36.3 * (Math.exp(0.000513 * Math.max(scrollY, 0)) - 1);
  camera.position
    .set(0, distance * Math.sin(START_PITCH), distance * Math.cos(START_PITCH) + SWING_DEPTH)
    .applyEuler(swing.set(-turned.lift, turned.around, 0));
  camera.position.z -= SWING_DEPTH;
  camera.position.add(pivot);
  camera.rotation.set(-(START_PITCH + turned.lift), turned.around, 0, 'YXZ');
  camera.updateMatrixWorld();
}

const ray = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let held = null;

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  held = { x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(type, () => { held = null; });
}

canvas.addEventListener('pointermove', (e) => {
  if (held) {
    const turn = (Math.PI * 2) / canvas.clientHeight;
    turned.around -= (e.clientX - held.x) * turn;
    turned.lift = THREE.MathUtils.clamp(
      turned.lift + (e.clientY - held.y) * turn,
      -Math.PI / 2 - START_PITCH,
      Math.PI / 2 - START_PITCH,
    );
    held = { x: e.clientX, y: e.clientY };
  }
  placeCamera();

  const box = canvas.getBoundingClientRect();
  pointer.set(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2);
  ray.setFromCamera(pointer, camera);
  const { origin, direction } = ray.ray;
  if (origin.y <= 0 || direction.y >= 0) return;
  const t = -origin.y / direction.y;
  splash.uniforms.source.value.copy(origin).addScaledVector(direction, t).setY(-SOURCE_DEPTH);
  advance(splash);
});

addEventListener('resize', () => {
  renderer.setSize(view.clientWidth, view.clientHeight);
  renderer.getDrawingBufferSize(buffer);
  hidden.setSize(buffer.x, buffer.y);
  camera.aspect = view.clientWidth / view.clientHeight;
  camera.updateProjectionMatrix();
  framePivot();
});

renderer.setAnimationLoop(() => {
  advance(drift);
  placeCamera();
  plankton.uniforms.places.value = now.textures[0];
  renderer.setRenderTarget(hidden);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  sheet.material = present;
  renderer.render(sheet, flat);
});
