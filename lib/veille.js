// Chaîne complète de construction de la veille :
//   flux RSS -> reprise des sources en panne -> CVE du CERT-FR -> enrichissement KEV/EPSS/CVSS
import { recupererArticles, fusionnerAvecPrecedent, completerCVECERTFR } from './flux.js';
import { enrichirCVE, appliquerEnrichissement, infosPourLaPage } from './cve.js';

/**
 * @param {object|null} precedent  génération précédente { articles, cves } (cache), ou null
 * @returns données pour la page (cves réduites) + `cacheCVE` (infos complètes, pour la génération suivante)
 * @param {{log?: (msg: string) => void}} options
 */
export async function construireVeille(precedent = null, { log = () => {} } = {}) {
  const actuel = await recupererArticles();
  for (const s of actuel.sources) {
    log(`${s.ok ? '✔' : '✖'} ${s.nom} : ${s.nb} articles${s.erreurs.length ? ` (erreurs : ${s.erreurs.join(' | ')})` : ''}`);
  }
  if (actuel.sources.every((s) => !s.ok)) return { ...actuel, cves: {}, cacheCVE: {} };

  const fusion = fusionnerAvecPrecedent(actuel, precedent);
  for (const s of fusion.sources) if (s.nbRepris) log(`↺ ${s.nom} : ${s.nbRepris} articles repris de la version précédente`);

  const certfr = await completerCVECERTFR(fusion.articles, precedent);
  log(`CERT-FR : CVE de ${certfr.etat.telecharges} publications téléchargées, ${certfr.etat.repris} reprises${certfr.etat.erreurs ? `, ${certfr.etat.erreurs} erreurs` : ''}`);

  const ids = certfr.articles.flatMap((a) => a.cves);
  // Priorité aux CVE citées par la presse et les alertes (les avis en listent des centaines).
  const prioritaires = new Set(certfr.articles.filter((a) => a.type !== 'avis').flatMap((a) => a.cves));
  const { infos, etat } = await enrichirCVE(ids, precedent?.cves, { prioritaires });
  log(`CVE : ${Object.keys(infos).length} à enrichir · KEV ${etat.kev} · EPSS ${etat.epss} · CVSS ${etat.cvss} mis à jour${etat.cvssErreurs ? `, ${etat.cvssErreurs} erreurs` : ''}`);

  const articles = appliquerEnrichissement(certfr.articles, infos);
  return { ...fusion, articles, cves: infosPourLaPage(articles, infos), cacheCVE: infos };
}
