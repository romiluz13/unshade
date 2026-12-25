import { createServer } from 'node:http';
import { createReadStream, realpathSync, statSync } from 'node:fs';
import path from 'node:path';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', ...Object.fromEntries(['.md', '.glsl', '.vert', '.frag', '.wgsl'].map((x) => [x, 'text/plain; charset=utf-8'])) };

function find(root, asked) {
  const top = realpathSync(root);
  const file = realpathSync(path.join(top, asked));
  if (file !== top && !file.startsWith(top + path.sep)) return null;
  return statSync(file).isDirectory() ? path.join(file, 'index.html') : file;
}

// Serves one folder, on this computer only.
export async function serve(root, { mounts = {}, headers = () => ({}), before = () => '' } = {}) {
  const server = createServer((req, res) => {
    try {
      const asked = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const mount = Object.keys(mounts).find((m) => asked.startsWith(m));
      const file = mount ? find(mounts[mount], asked.slice(mount.length)) : find(root, asked);
      const { size } = statSync(file), first = before(asked, file);
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'content-length': size + Buffer.byteLength(first), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers(asked, file) });
      res.write(first);
      createReadStream(file).pipe(res);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); return new Promise((ok) => server.close(ok)); } };
}
