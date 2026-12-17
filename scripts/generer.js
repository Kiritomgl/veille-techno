// Génère le site statique : public/data/articles.json + public/rss*.xml
// Lancé par GitHub Actions toutes les 30 min, ou en local avec `npm run generer`.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { construireVeille } from '../lib/veille.js';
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

/** Lit un fichier de la version précédente : en local s'il existe, sinon en ligne. */
async function lireFichierPrecedent(site, nom) {
  try {
    return JSON.parse(await readFile(path.join(PUBLIC, 'data', nom), 'utf8'));
  } catch { /* pas de fichier local */ }
  try {
    const rep = await fetch(`${site}data/${nom}`, { signal: AbortSignal.timeout(15_000) });
    if (rep.ok) return await rep.json();
  } catch { /* premier déploiement ou site injoignable */ }
  return null;
}

/** Version précédente : articles (secours si une source tombe) + cache des CVE. */
async function lirePrecedent(site) {
  const [articles, cves] = await Promise.all([lireFichierPrecedent(site, 'articles.json'), lireFichierPrecedent(site, 'cves.json')]);
  return articles || cves ? { articles: articles?.articles ?? [], cves: cves ?? {} } : null;
}

const site = adresseSite();
// La version précédente sert de cache (CVE du CERT-FR, CVSS) et de secours si une source tombe.
const donnees = await construireVeille(await lirePrecedent(site), { log: console.log });

if (donnees.sources.every((s) => !s.ok)) {
  // Le workflow échoue : rien n'est publié, l'ancienne version reste en ligne.
  console.error('Toutes les sources sont en panne : génération annulée.');
  process.exit(1);
}


await mkdir(path.join(PUBLIC, 'data'), { recursive: true });
const { cacheCVE, ...pourLaPage } = donnees;
await writeFile(path.join(PUBLIC, 'data', 'articles.json'), JSON.stringify(pourLaPage));
// Cache complet des CVE : relu par la génération suivante, jamais chargé par la page.
await writeFile(path.join(PUBLIC, 'data', 'cves.json'), JSON.stringify(cacheCVE));
for (const f of FLUX_RSS) {
  const liste = donnees.articles.filter(f.garder);
  await writeFile(path.join(PUBLIC, f.fichier), construireRSS(liste, { siteUrl: site, selfUrl: site + f.fichier, titre: f.titre }));
  console.log(`  ${f.fichier.padEnd(18)} ${liste.length} articles`);
}
const gardes = donnees.articles.filter((a) => !a.masque);
console.log(`Généré pour ${site} : ${donnees.articles.length} articles, ${gardes.length} gardés, ${gardes.filter((a) => a.aPatcher).length} à patcher, ${gardes.filter((a) => a.kev).length} avec une faille exploitée (KEV).`);
