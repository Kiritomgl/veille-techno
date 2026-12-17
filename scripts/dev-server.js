// Serveur local qui imite Vercel : fichiers statiques de public/ + fonctions api/*.js
// Lancement : npm run dev   puis ouvrir http://localhost:3000
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(RACINE, 'public');
const PORT = Number(process.env.PORT) || 3000;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json',
};
const API = { '/api/articles': '../api/articles.js', '/api/rss': '../api/rss.js' };
const config = JSON.parse(await readFile(path.join(RACINE, 'vercel.json'), 'utf8'));

http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  for (const { key, value } of config.headers[0].headers) res.setHeader(key, value);
  try {
    if (API[pathname]) {
      const { default: handler } = await import(API[pathname]);
      return await handler(req, res);
    }
    // Protection contre le « path traversal » (../../etc/passwd)
    const fichier = path.resolve(PUBLIC, '.' + decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
    if (!fichier.startsWith(PUBLIC + path.sep)) throw Object.assign(new Error('interdit'), { code: 'ENOENT' });
    const contenu = await readFile(fichier);
    res.setHeader('Content-Type', TYPES[path.extname(fichier)] ?? 'application/octet-stream');
    res.end(contenu);
  } catch (err) {
    res.statusCode = err.code === 'ENOENT' || err.code === 'EISDIR' ? 404 : 500;
    if (res.statusCode === 500) console.error(err);
    res.end(res.statusCode === 404 ? 'Introuvable' : 'Erreur');
  }
}).listen(PORT, () => console.log(`Veille en local : http://localhost:${PORT}`));
