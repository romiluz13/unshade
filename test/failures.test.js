import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { openBrowser } from '../src/browser.js';
import { record } from '../src/record.js';
import { temp } from './helpers/temp.js';

// A small server of bad pages.
const html = (body) => ({ body: `<!doctype html><title>x</title><body>${body}` });
const PAGES = {
  '/refused': { status: 403, body: 'no' },
  '/wall': { status: 503, body: '<title>Just a moment...</title>' },
  '/robot': html('<h1>Verify you are human</h1><iframe src="about:blank" title="captcha"></iframe>'),
  '/login': html('<form><input type="email"><input type="password"><button>Sign in</button></form>'),
  '/gone': { status: 404, body: 'gone' },
  '/flood': html(`<canvas width="900" height="600"></canvas><script>
    const gl = document.querySelector('canvas').getContext('webgl2');
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, '#version 300 es\\nvoid main(){gl_Position=vec4(0.,0.,0.,1.);gl_PointSize=9.;}'], [gl.FRAGMENT_SHADER, '#version 300 es\\nprecision highp float;uniform float u[64];out vec4 c;void main(){c=vec4(u[3]);}']]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x); }
    gl.linkProgram(p); gl.useProgram(p); const at = gl.getUniformLocation(p, 'u');
    const go = () => { for (let i = 0; i < 4000; i++) { gl.uniform1fv(at, Float32Array.from({ length: 64 }, Math.random)); gl.drawArrays(gl.POINTS, 0, 1); } requestAnimationFrame(go); }; go();
  </script>`),
};
let server, url;
before(async () => {
  server = createServer((q, a) => {
    if (q.url === '/silent') return;
    const p = PAGES[q.url] ?? PAGES['/gone'];
    a.writeHead(p.status ?? 200, { 'content-type': 'text/html' }).end(p.body);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections(); server.close(); });
const out = () => temp('fail');
const fails = (where, kind, code, options) => assert.rejects(record(url + where, out(), options), (e) => { assert.deepEqual([e.kind, e.code], [kind, code], `${where}: ${e.message}`); assert.ok(e.next); return true; });

test('pages that refuse, want a login or a proof of being human are named as such', async () => {
  await Promise.all([fails('/refused', 'blocked', 12), fails('/wall', 'blocked', 12), fails('/gone', 'did-not-load', 11)]);
  await Promise.all([fails('/login', 'blocked', 12), fails('/robot', 'blocked', 12)]);
});

test('a page that never answers ends in time', async () => {
  const began = Date.now();
  await fails('/silent', 'timed-out', 13, { limits: { load: 2000 } });
  assert.ok(Date.now() - began < 20000);
});

// A page that is only a little too much is recorded in part: see partly.html in record-frames.test.js.
test('a page that floods the recorder ends with that reason, never in a hang', async () => {
  const began = Date.now();
  await assert.rejects(record(`${url}/flood`, out(), { limits: { trace: 5e6 } }), (e) => e.kind === 'timed-out' && /more than this tool can record/.test(e.message));
  // GitHub's Mac runner has needed 102 s.
  assert.ok(Date.now() - began < 180000, `${Date.now() - began} ms`);
});

test('without Chrome the first line says so', async () => {
  const kept = process.env.CHROME_PATH;
  process.env.CHROME_PATH = '/nowhere/chrome';
  try { await assert.rejects(openBrowser(), { kind: 'no-chrome', code: 10 }); } finally { if (kept) process.env.CHROME_PATH = kept; else delete process.env.CHROME_PATH; }
  assert.equal(existsSync('/nowhere'), false);
});
