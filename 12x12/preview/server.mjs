import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';

const root = fileURLToPath(new URL('..', import.meta.url));
const publicRoot = resolve(root, 'preview/public');
const port = Number(process.env.PREVIEW_PORT || 4191);
const backendPort = Number(process.env.PREVIEW_BACKEND_PORT || port + 1);
const tempDatabase = process.env.PREVIEW_DB_PATH ? null : await mkdtemp(join(tmpdir(), '12x12-polytech-preview-'));
const database = tempDatabase ? join(tempDatabase, 'accounts.sqlite') : resolve(process.env.PREVIEW_DB_PATH);
const auth = new Map([
  ['login', '/login'],
  ['sign-up', '/register'],
  ['forgot-password', '/login'],
  ['password-recovery', '/login'],
]);
const types = {
  '.css': 'text/css', '.gif': 'image/gif', '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.js': 'text/javascript', '.json': 'application/json', '.mp4': 'video/mp4',
  '.otf': 'font/otf', '.pdf': 'application/pdf', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.webm': 'video/webm',
  '.webp': 'image/webp', '.woff': 'font/woff', '.woff2': 'font/woff2',
};

const backend = spawn(process.execPath, ['scripts/serve.mjs', '--host', '127.0.0.1', '--port', String(backendPort)], {
  cwd: root,
  env: { NODE_ENV: 'development', APEX_DB_PATH: database },
  stdio: 'inherit',
});

function forward(req, res) {
  const upstream = request({
    hostname: '127.0.0.1',
    port: backendPort,
    method: req.method,
    path: req.url,
    headers: req.headers,
  }, response => {
    res.writeHead(response.statusCode, response.headers);
    response.pipe(res);
  });
  upstream.on('error', () => {
    if (res.headersSent) return res.destroy();
    res.writeHead(502).end('The local 12x12 backend is unavailable.');
  });
  res.on('close', () => upstream.destroy());
  req.pipe(upstream);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    const pathname = decodeURIComponent(url.pathname);
    const locale = /^\/(en|fr|zh)(?=\/|$)/.test(pathname);
    const file = /^\/(assets|upload|uploads|preview-report)\//.test(pathname);
    if (!locale && !file) return forward(req, res);
    if (!['GET', 'HEAD'].includes(req.method) && locale) {
      return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    }
    if (!['GET', 'HEAD'].includes(req.method)) return forward(req, res);
    if (/^\/(en|fr|zh)\/careers\/?$/.test(pathname)) {
      return res.writeHead(302, { Location: '/en/' }).end();
    }
    const redirect = locale && auth.get(pathname.replace(/\/$/, '').split('/').at(-1));
    if (redirect) return res.writeHead(302, { Location: redirect + url.search }).end();
    const name = locale || pathname === '/preview-report/' ? pathname.replace(/\/?$/, '/index.html') : pathname;
    let path = resolve(publicRoot, '.' + name);
    if (!path.startsWith(publicRoot + sep)) return res.writeHead(404).end();
    let entry = await stat(path).catch(() => null);
    if (!entry?.isFile() && pathname.startsWith('/assets/') && extname(path) === '.png') {
      path += '.webp';
      entry = await stat(path).catch(() => null);
    }
    if (!entry?.isFile()) {
      if (file) return forward(req, res);
      return res.writeHead(404).end('This reference route was unavailable.');
    }
    res.writeHead(200, {
      'Content-Type': types[extname(path).toLowerCase()] || 'application/octet-stream',
      'Content-Length': entry.size,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') return res.end();
    await pipeline(createReadStream(path), res);
  } catch {
    if (res.headersSent) return res.destroy();
    res.writeHead(400).end('Invalid request.');
  }
});

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  server.close();
  backend.kill();
}
backend.on('exit', async code => {
  server.close();
  if (tempDatabase) await rm(tempDatabase, { recursive: true, force: true });
  if (code) process.exitCode = code;
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, stop);
server.listen(port, '127.0.0.1', () => console.log('Polytech preview at http://127.0.0.1:' + port + '/en/'));
