// Serveur local pour tester le site statique de public/ (comme GitHub Pages).
// Lancement : npm run dev   (génère les données puis sert http://localhost:3000)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.PORT) || 3000;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json',
  '.json': 'application/json; charset=utf-8', '.xml': 'application/rss+xml; charset=utf-8',
};

http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  try {
    // Protection contre le « path traversal » (../../etc/passwd)
    const fichier = path.resolve(PUBLIC, '.' + decodeURIComponent(pathname.endsWith('/') ? pathname + 'index.html' : pathname));
    if (!fichier.startsWith(PUBLIC + path.sep)) throw Object.assign(new Error('interdit'), { code: 'ENOENT' });
    const contenu = await readFile(fichier);
    res.setHeader('Content-Type', TYPES[path.extname(fichier)] ?? 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(contenu);
  } catch (err) {
    res.statusCode = err.code === 'ENOENT' || err.code === 'EISDIR' ? 404 : 500;
    if (res.statusCode === 500) console.error(err);
    res.end(res.statusCode === 404 ? 'Introuvable' : 'Erreur');
  }
}).listen(PORT, () => console.log(`Veille en local : http://localhost:${PORT}`));
