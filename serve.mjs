import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const port = Number(process.env.POLKA_PORT ?? 4173);
const files = new Set(['/index.html', '/style.css', '/app.mjs', '/model.mjs', '/icon.svg']);
const media = { '.html': 'text/html', '.css': 'text/css', '.mjs': 'text/javascript', '.svg': 'image/svg+xml' };

createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  const file = path === '/' ? '/index.html' : path;
  if (!files.has(file)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(new URL('./dist' + file, import.meta.url));
    response.writeHead(200, {
      'Content-Type': media[extname(file)] + '; charset=utf-8',
      'Cache-Control': 'no-store'
    }).end(body);
  } catch {
    response.writeHead(500).end();
  }
}).listen(port, '127.0.0.1', () => console.log(`Полка: http://127.0.0.1:${port}/`));
