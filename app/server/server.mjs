import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const port = 4173;
const host = '127.0.0.1';

const definitions = {
  '/R.html': ['variants/R.html', 'text/html; charset=utf-8', true],
  '/L.html': ['variants/L.html', 'text/html; charset=utf-8', true],
  '/D.html': ['variants/D.html', 'text/html; charset=utf-8', true],
  '/J.html': ['variants/J.html', 'text/html; charset=utf-8', true],
  '/assets/product.css': ['app/assets/product.css', 'text/css; charset=utf-8', true],
  '/assets/product.js': ['app/assets/product.js', 'text/javascript; charset=utf-8', true],
  '/assets/hero-front.jpg': ['app/assets/hero-front.jpg', 'image/jpeg', false],
  '/assets/side.jpg': ['app/assets/side.jpg', 'image/jpeg', false],
  '/assets/back.jpg': ['app/assets/back.jpg', 'image/jpeg', false],
  '/assets/compartments.jpg': ['app/assets/compartments.jpg', 'image/jpeg', false]
};

export async function loadResources() {
  const resources = new Map();
  for (const [url, [relativePath, contentType, compressible]] of Object.entries(definitions)) {
    const body = await fs.readFile(path.join(root, relativePath));
    let gzip = null;
    if (compressible) {
      const gzipName = relativePath.replace(/[\\/]/g, '__') + '.gz';
      gzip = await fs.readFile(path.join(root, 'app/build/gzip', gzipName));
    }
    resources.set(url, { body, gzip, contentType });
  }
  return resources;
}

export async function createServer(onRequest = () => {}) {
  const resources = await loadResources();
  return http.createServer((request, response) => {
    const pathname = new URL(request.url, `http://${host}:${port}`).pathname;
    const resource = resources.get(pathname);
    onRequest({
      at: new Date().toISOString(),
      method: request.method,
      path: pathname,
      acceptEncoding: request.headers['accept-encoding'] || null,
      status: resource ? 200 : 404
    });
    const headers = {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    };
    if (!resource) {
      response.writeHead(404, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('Not found');
      return;
    }
    const useGzip = resource.gzip && /(?:^|,)\s*gzip\s*(?:,|$)/i.test(request.headers['accept-encoding'] || '');
    response.writeHead(200, {
      ...headers,
      'Content-Type': resource.contentType,
      'Content-Length': useGzip ? resource.gzip.length : resource.body.length,
      ...(useGzip ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {})
    });
    response.end(useGzip ? resource.gzip : resource.body);
  });
}

export async function startServer(onRequest = () => {}) {
  const server = await createServer(onRequest);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await startServer();
    console.log(`SXO Lab HTTP/1.1 server listening at http://${host}:${port}`);
  } catch (error) {
    console.error(error.code === 'EADDRINUSE'
      ? `Porta ${port} já está ocupada; o servidor não foi iniciado.`
      : error);
    process.exitCode = 1;
  }
}
