// A small recording written by hand, with a page that tries its luck in every name it controls.
const value = (name, causes, more) => ({ name, type: 'float', causes, min: 0, max: 1, how: 'back and forth', over: [0, 1, 0, 1, 0, 1, 0], draws: 1, ...more });
export const recording = () => ({
  address: 'https://their-studio.example/', title: '<script>alert(1)</script> Kites', clock: 'virtual',
  starts: { rest: 9000, rest2: 9000, mouse: 9000, scroll: 9000 }, view: { width: 1280, height: 800 }, pressed: null, down: 0, screens: 1, notSeen: [],
  canvases: [['c1', 'webgl2', 181, 0], ['c2', '2d', 40, 900], ['c3', '2d', 0, 0]].map(([id, kind, drawn, top]) => ({ id, kind, drawn, top, left: 0, width: 1280, height: 640 })),
  target: { id: 'c1', kind: 'webgl2', drawn: 181, shown: { x: 0, y: 0, width: 1280, height: 640 } },
  engine: { name: 'three.js', version: '170', toneMapping: 4, exposure: 1 }, uncompared: [], alike: ['scroll'], draws: { rest: 4, mouse: 4, scroll: 4 }, frames: 181,
  programs: [
    { id: 1, language: 'glsl', label: 'ShaderMaterial', vertex: 'shaders/1.vert', fragment: 'shaders/1.frag', when: 'always', drawsPerFrame: 12, vertices: 2400, shapes: ['TRIANGLES'], state: 'no-blend', attributes: [], pictures: ['uMap'],
      values: [value('uTime', ['time'], { min: 4, max: 7, how: 'steady', perSecond: 1 }), value('uPull', ['mouse'], { max: 0.4 }), value('uAt', ['mouse'], { min: [0, 0], max: [3, 1] })], constants: { uSize: 2, uTint: [0.1, 0.2, 0.3], uBones: Array(64).fill(0), modelMatrix: Array(16).fill(1), uWay: [1, 0], 'uLamps 0 .place': [3e-16, 2, 0] }, perObject: [{ name: 'uWay', type: 'vec2', draws: 2, examples: [[1, 0], [0, 1]] }] },
    { id: 2, language: 'glsl', label: '<img src=x onerror=alert(2)>', vertex: 'shaders/2.vert', fragment: 'shaders/2.frag', when: 'only in the visit with the mouse', drawsPerFrame: 1, vertices: 3, shapes: ['TRIANGLES'], state: 'blend', attributes: [], pictures: [], values: [], constants: {}, perObject: [] },
  ],
  steps: [{ program: 1, to: 'picture 1', size: [640, 320], draws: 12, state: 'no-blend' }, { program: 2, to: 'screen', size: [1280, 640], draws: 1, state: 'blend' }],
  camera: { type: 'PerspectiveCamera', fov: 35, position: [0, 0, 9], rotation: [0, 0, 0], near: 0.1, far: 50 },
  objects: Array.from({ length: 12 }, (_, i) => ({ scene: 0, key: `three:s0/Mesh#${i}`, type: 'Mesh', name: '</script><b>kite', visible: true, position: [i, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], geometry: { type: 'BufferGeometry', vertices: 2400, settings: {}, attributes: ['position'] }, materials: [{ type: 'ShaderMaterial' }] })),
  objectCount: 12, moving: [{ name: 'Mesh 0.position.y', causes: ['time'], min: 0, max: 1, how: 'there and back', over: [0, 1, 0, 1, 0, 1, 0] }], movingCount: 1, movingBy: { time: 1 },
  textures: [{ what: 'img 1024x512', count: 3 }], trouble: [],
  film: { rest: ['film/rest-01.jpg'], mouse: ['film/mouse-01.jpg'], quick: ['film/quick-01.jpg'], scroll: ['film/scroll-01.jpg'], sheet: 'film/sheet.jpg', quickSheet: 'film/sheet-quick.jpg', scrollSheet: 'film/sheet-scroll.jpg' },
  assets: [{ kind: 'picture', bytes: 500_000, sha256: 'a'.repeat(64) }, { kind: 'data', bytes: 1_250_000, sha256: 'b'.repeat(64) }, { kind: 'data', bytes: 250_000, sha256: 'c'.repeat(64) }],
  addresses: ['https://their-studio.example/'], blocked: [], errors: [], dragged: false,
});
