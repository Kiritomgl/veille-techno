import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Politique de sécurité du contenu : seul ce site peut fournir scripts, styles et données.
// Les images des articles viennent d'autres sites (https uniquement).
const CSP = [
  "default-src 'self'",
  "img-src 'self' https: data: blob:",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');

// En mode dev, Vite injecte des scripts en ligne (rechargement à chaud) : la CSP
// n'est donc ajoutée qu'à la compilation, pour la version publiée.
const ajouterCSP = {
  name: 'ajouter-csp',
  apply: 'build',
  transformIndexHtml: (html) =>
    html.replace('<meta charset="utf-8">', `<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="${CSP}">`),
};

export default defineConfig({
  root: 'web',
  publicDir: '../public', // icônes, manifest, theme.js, data/*.json et rss*.xml (générés) recopiés tels quels
  base: './', // chemins relatifs : le site est servi sous /veille-techno/ sur GitHub Pages
  plugins: [react(), ajouterCSP],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 1200, // la scène 3D (three.js) est un morceau à part, chargé après la liste
  },
});
