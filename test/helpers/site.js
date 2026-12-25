import { createServer } from 'node:http';
import path from 'node:path';
import { serve } from '../../src/serve.js';

export const site = () => serve(path.resolve('test/pages'), { mounts: { '/three/': path.resolve('node_modules/three') } });

// Answers every request after a real pause, as a far-away server would.
export async function slowServer(ms) {
  const server = createServer((req, res) => setTimeout(() => res.writeHead(200, { 'access-control-allow-origin': '*' }).end('ok'), ms));
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); return new Promise((ok) => server.close(ok)); } };
}

// The same pages, where some addresses are answered in another way.
export async function between(pages, special) {
  const server = createServer(async (req, res) => {
    if (await special(req, res)) return;
    const a = await fetch(pages.url + req.url);
    res.writeHead(a.status, { 'content-type': a.headers.get('content-type') ?? 'text/plain' }).end(Buffer.from(await a.arrayBuffer()));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}
