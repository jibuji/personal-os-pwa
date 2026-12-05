import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('.');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

export function createStaticServer({ root = ROOT, basePath = '' } = {}) {
  const prefix = basePath.replace(/\/+$/, '');
  return http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    let pathname = decodeURIComponent(url.pathname);
    if (prefix) {
      if (pathname === prefix) pathname = '/';
      else if (pathname.startsWith(`${prefix}/`)) pathname = pathname.slice(prefix.length);
      else {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
    }
    if (pathname === '/' || pathname === '') pathname = '/index.html';
    const filePath = path.resolve(root, `.${pathname}`);
    if (!filePath.startsWith(root) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('serve.mjs')) {
  const port = Number(process.env.PORT || 4173);
  const basePath = process.env.BASE_PATH || '';
  const server = createStaticServer({ basePath });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Personal OS server running at http://127.0.0.1:${port}${basePath}/`);
  });
}
