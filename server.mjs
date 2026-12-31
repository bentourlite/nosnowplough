// Optional static server, no dependencies: node server.mjs [port]
import http from 'node:http'; import { readFile } from 'node:fs/promises'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.dirname(fileURLToPath(import.meta.url)), port = +(process.argv[2] || process.env.PORT || 8080);
const type = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
http.createServer(async (q, r) => {
  let p; try { p = decodeURIComponent(new URL(q.url, 'http://x').pathname); } catch { r.writeHead(400).end(); return; }
  if (p === '/') p = '/index.html';
  // serve only the app itself
  if (!/^\/(index\.html|style\.css|js\/[\w-]+\.js|data\/[\w-]+\.js)$/.test(p)) { r.writeHead(404).end('Not found'); return; }
  try { const b = await readFile(path.join(root, p)); r.writeHead(200, { 'content-type': type[path.extname(p)] + '; charset=utf-8', 'cache-control': 'no-cache' }).end(b); }
  catch { r.writeHead(404).end('Not found'); }
}).listen(port, () => console.log(`Valmorel snow report on http://localhost:${port}`));
