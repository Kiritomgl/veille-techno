// Affiche en console ce que le filtre garde et masque, sur les vrais flux.
// Lancement : npm run apercu
import { recupererArticles } from '../lib/flux.js';

const { sources, articles } = await recupererArticles();

console.log('\n=== SOURCES ===');
for (const s of sources) {
  console.log(`${s.ok ? '✔' : '✖'} ${s.nom} : ${s.nb} articles${s.erreurs.length ? `  (erreurs : ${s.erreurs.join(' | ')})` : ''}`);
}

const gardes = articles.filter((a) => !a.masque);
const masques = articles.filter((a) => a.masque);
const court = (s, n = 90) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

console.log(`\n=== GARDÉS (${gardes.length}) ===`);
for (const a of gardes) {
  const tags = [a.aPatcher ? 'PATCH' : '', ...a.themes].filter(Boolean).join(',');
  console.log(`[${a.source.padEnd(10)}] ${court(a.titre)}\n     -> ${tags} · mots : ${Object.values(a.mots).flat().slice(0, 5).join(', ')}${a.cves.length ? ` · ${a.cves.join(' ')}` : ''}`);
}

console.log(`\n=== MASQUÉS (${masques.length}) ===`);
for (const a of masques) {
  console.log(`[${a.source.padEnd(10)}] ${court(a.titre)}\n     -> ${a.raison}${Object.keys(a.mots).length ? ` · mots : ${Object.values(a.mots).flat().slice(0, 5).join(', ')}` : ''} · catégories : ${a.categories.join(', ')}`);
}

const parRaison = Object.groupBy(masques, (a) => a.raison);
console.log('\n=== RÉSUMÉ ===');
console.log(`Total ${articles.length} · gardés ${gardes.length} · masqués ${masques.length} · à patcher ${gardes.filter((a) => a.aPatcher).length}`);
for (const [r, l] of Object.entries(parRaison)) console.log(`  - ${r} : ${l.length}`);
