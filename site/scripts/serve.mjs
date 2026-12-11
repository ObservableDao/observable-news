// Local static server for the built site that applies public/_headers, so the
// Content-Security-Policy and other headers are tested as they will be served.
// Usage: node scripts/serve.mjs [dist] [port]
import http from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, resolve, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.xml': 'application/atom+xml; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain', '.wasm': 'application/wasm', '.pf_meta': 'application/octet-stream', '.pf_fragment': 'application/octet-stream', '.pf_index': 'application/octet-stream', '.pf_filter': 'application/octet-stream' };

export function parseHeaders(txt) {
  const rules = []; let cur = null;
  for (const line of txt.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) { cur = { pattern: line.trim(), headers: {} }; rules.push(cur); continue; }
    const i = line.indexOf(':'); if (cur && i > 0) cur.headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return rules;
}
const matches = (p, path) => p.endsWith('*') ? path.startsWith(p.slice(0, -1)) : p === path;

export function serve(dir = 'dist', port = 4321) {
  const root = resolve(dir);
  const rules = existsSync(join(root, '_headers')) ? parseHeaders(readFileSync(join(root, '_headers'), 'utf8')) : [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://local');
    let p = decodeURIComponent(url.pathname);
    let file = normalize(join(root, p));
    if (!file.startsWith(root)) { res.writeHead(400); return res.end(); }
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    let status = 200;
    if (!existsSync(file)) {
      if (!p.endsWith('/') && !extname(p) && existsSync(join(root, p, 'index.html'))) { res.writeHead(308, { Location: p + '/' + url.search }); return res.end(); }
      file = join(root, '404.html'); status = 404;
    }
    const h = { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' };
    for (const r of rules) if (matches(r.pattern, p)) Object.assign(h, r.headers);
    delete h['Strict-Transport-Security']; delete h['Content-Security-Policy-Report-Only'];
    if (h['Content-Security-Policy']) h['Content-Security-Policy'] = h['Content-Security-Policy'].replace('; upgrade-insecure-requests', ''); // plain http locally
    res.writeHead(status, h);
    res.end(readFileSync(file));
  });
  return new Promise(r => server.listen(port, '127.0.0.1', () => r(server)));
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const [dir = 'dist', port = '4321'] = process.argv.slice(2);
  await serve(dir, +port);
  console.log(`Observable preview: http://127.0.0.1:${port}/  (Ctrl+C to stop)`);
}
