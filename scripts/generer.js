// Génère le site statique : public/data/articles.json + public/rss*.xml
// Lancé par GitHub Actions toutes les 30 min, ou en local avec `npm run generer`.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recupererArticles, fusionnerAvecPrecedent } from '../lib/flux.js';
import { construireRSS, FLUX_RSS } from '../lib/rss.js';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

// Adresse publique du site (pour les liens des flux RSS).
// Sur GitHub Actions : https://<propriétaire>.github.io/<dépôt>/
function adresseSite() {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/?$/, '/');
  const depot = process.env.GITHUB_REPOSITORY; // ex. "Kiritomgl/veille-techno"
  if (depot) {
    const [proprio, nom] = depot.split('/');
    return `https://${proprio.toLowerCase()}.github.io/${nom}/`;
  }
  return 'http://localhost:3000/';
}

/** Version précédente : fichier local s'il existe, sinon celle en ligne. */
async function lirePrecedent(site) {
  try {
    return JSON.parse(await readFile(path.join(PUBLIC, 'data', 'articles.json'), 'utf8'));
  } catch { /* pas de fichier local */ }
  try {
    const rep = await fetch(`${site}data/articles.json`, { signal: AbortSignal.timeout(10_000) });
    if (rep.ok) return await rep.json();
  } catch { /* premier déploiement ou site injoignable */ }
  return null;
}

const site = adresseSite();
const actuel = await recupererArticles();

for (const s of actuel.sources) {
  console.log(`${s.ok ? '✔' : '✖'} ${s.nom} : ${s.nb} articles${s.erreurs.length ? ` (erreurs : ${s.erreurs.join(' | ')})` : ''}`);
}
if (actuel.sources.every((s) => !s.ok)) {
  // Le workflow échoue : rien n'est publié, l'ancienne version reste en ligne.
  console.error('Toutes les sources sont en panne : génération annulée.');
  process.exit(1);
}

const donnees = actuel.sources.some((s) => !s.ok) ? fusionnerAvecPrecedent(actuel, await lirePrecedent(site)) : actuel;
for (const s of donnees.sources) if (s.nbRepris) console.log(`↺ ${s.nom} : ${s.nbRepris} articles repris de la version précédente`);

await mkdir(path.join(PUBLIC, 'data'), { recursive: true });
await writeFile(path.join(PUBLIC, 'data', 'articles.json'), JSON.stringify(donnees));
for (const f of FLUX_RSS) {
  const liste = donnees.articles.filter(f.garder);
  await writeFile(path.join(PUBLIC, f.fichier), construireRSS(liste, { siteUrl: site, selfUrl: site + f.fichier, titre: f.titre }));
  console.log(`  ${f.fichier.padEnd(18)} ${liste.length} articles`);
}
const gardes = donnees.articles.filter((a) => !a.masque);
console.log(`Généré pour ${site} : ${donnees.articles.length} articles, ${gardes.length} gardés, ${gardes.filter((a) => a.aPatcher).length} à patcher.`);
