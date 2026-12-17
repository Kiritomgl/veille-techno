// Enrichissement des CVE avec trois sources officielles :
//  - KEV  (CISA)  : catalogue des failles RÉELLEMENT exploitées par des attaquants
//  - EPSS (FIRST) : probabilité (0 à 1) qu'une faille soit exploitée dans les 30 jours
//  - CVSS (programme CVE) : gravité de 0 à 10
// Tout est « au mieux » : si une source est en panne, on garde les données
// de la génération précédente et la veille est publiée quand même.

export const KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
export const EPSS_URL = 'https://api.first.org/data/v1/epss';
export const CVE_API = 'https://cveawg.mitre.org/api/cve/';

const DELAI_MS = 15_000;
const CVSS_VALIDITE_MS = 7 * 24 * 3600 * 1000; // le CVSS change rarement : redemandé tous les 7 jours
const EPSS_VALIDITE_MS = 24 * 3600 * 1000; // l'EPSS est recalculé une fois par jour par FIRST
const CVSS_MAX_PAR_GENERATION = 120; // limite polie envers l'API CVE (le reste à la génération suivante)
const PARALLELE = 4;
const SEUIL_CRITIQUE = 9.0; // CVSS ≥ 9 => « À patcher »

const RE_CVE = /^CVE-\d{4}-\d{4,7}$/;
const UA = { 'User-Agent': 'VeilleTechno/1.0 (+lecteur RSS personnel)' };

/** KEV : JSON de la CISA -> Map CVE -> infos utiles. */
export function indexerKEV(json) {
  const index = new Map();
  for (const v of json?.vulnerabilities ?? []) {
    if (!RE_CVE.test(v?.cveID ?? '')) continue;
    index.set(v.cveID, {
      kevAjout: String(v.dateAdded ?? ''),
      kevRancon: v.knownRansomwareCampaignUse === 'Known', // utilisée par des rançongiciels
      kevProduit: [v.vendorProject, v.product].filter(Boolean).join(' '),
    });
  }
  return index;
}

/** EPSS : réponse de l'API FIRST -> Map CVE -> { epss, percentile } (nombres entre 0 et 1). */
export function lireEPSS(json) {
  const index = new Map();
  for (const d of json?.data ?? []) {
    const epss = Number(d?.epss);
    const percentile = Number(d?.percentile);
    if (RE_CVE.test(d?.cve ?? '') && Number.isFinite(epss)) index.set(d.cve, { epss, percentile: Number.isFinite(percentile) ? percentile : null });
  }
  return index;
}

/**
 * CVSS depuis une fiche CVE (format CVE JSON 5) : d'abord l'éditeur (CNA),
 * sinon l'enrichissement de la CISA (ADP « Vulnrichment »). Préférence pour
 * la version 3.1, la plus utilisée, puis 4.0 et 3.0.
 */
export function extraireCVSS(fiche) {
  const c = fiche?.containers ?? {};
  const sources = [{ nom: 'éditeur', metrics: c.cna?.metrics }, ...(c.adp ?? []).map((a) => ({ nom: a?.providerMetadata?.shortName ?? 'ADP', metrics: a?.metrics }))];
  for (const cle of ['cvssV3_1', 'cvssV4_0', 'cvssV3_0']) {
    for (const s of sources) {
      for (const m of s.metrics ?? []) {
        const v = m?.[cle];
        const score = Number(v?.baseScore);
        if (v && Number.isFinite(score) && score >= 0 && score <= 10) {
          return { cvss: score, severite: String(v.baseSeverity ?? '').toUpperCase(), cvssVersion: cle.slice(5).replace('_', '.'), cvssSource: s.nom };
        }
      }
    }
  }
  return null;
}

async function telechargerJSON(url, fetcher) {
  const rep = await fetcher(url, { headers: { ...UA, Accept: 'application/json' }, signal: AbortSignal.timeout(DELAI_MS) });
  if (!rep.ok) throw Object.assign(new Error(`HTTP ${rep.status}`), { status: rep.status });
  return rep.json();
}

/** Exécute `travail` sur chaque élément, `n` à la fois. */
async function enParallele(elements, n, travail) {
  const file = [...elements];
  await Promise.all(Array.from({ length: n }, async () => {
    while (file.length) await travail(file.shift());
  }));
}

/**
 * Enrichit une liste de CVE.
 * @param {string[]} ids                 CVE à enrichir
 * @param {Record<string, object>} avant infos de la génération précédente (cache)
 * @param {{prioritaires?: Set<string>}} options  CVE à rafraîchir en premier (ex. articles de presse)
 * @returns {Promise<{infos: Record<string, object>, etat: object}>}
 */
export async function enrichirCVE(ids, avant = {}, { fetcher = globalThis.fetch, maintenant = Date.now(), prioritaires = new Set() } = {}) {
  const liste = [...new Set(ids)].filter((id) => RE_CVE.test(id));
  const infos = Object.fromEntries(liste.map((id) => [id, { ...(avant?.[id] ?? {}) }]));
  const etat = { kev: 'non demandé', epss: 'non demandé', cvss: 0, cvssErreurs: 0 };
  if (!liste.length) return { infos, etat };

  // 1. KEV : un seul fichier pour tout le catalogue.
  try {
    const kev = indexerKEV(await telechargerJSON(KEV_URL, fetcher));
    for (const id of liste) {
      const k = kev.get(id);
      Object.assign(infos[id], { kev: Boolean(k), kevAjout: k?.kevAjout ?? null, kevRancon: k?.kevRancon ?? false, kevProduit: k?.kevProduit ?? null });
    }
    etat.kev = `ok (${kev.size} failles au catalogue)`;
  } catch (e) {
    etat.kev = `erreur (${e.message}) : données précédentes conservées`;
  }

  // 2. EPSS : par paquets de 100 CVE, seulement si absent ou vieux de plus d'un jour.
  const recent = (date, validite) => date && maintenant - Date.parse(date) < validite;
  try {
    const epssARafraichir = liste.filter((id) => !recent(infos[id].epssLe, EPSS_VALIDITE_MS));
    for (let i = 0; i < epssARafraichir.length; i += 100) {
      const paquet = epssARafraichir.slice(i, i + 100);
      const epss = lireEPSS(await telechargerJSON(`${EPSS_URL}?cve=${paquet.join(',')}`, fetcher));
      for (const id of paquet) {
        const e = epss.get(id);
        Object.assign(infos[id], { epss: e?.epss ?? null, epssPercentile: e?.percentile ?? null, epssLe: new Date(maintenant).toISOString() });
      }
    }
    etat.epss = `ok (${epssARafraichir.length} mises à jour)`;
  } catch (e) {
    etat.epss = `erreur (${e.message}) : données précédentes conservées`;
  }

  // 3. CVSS : une requête par CVE, seulement si absent ou vieux de plus de 7 jours.
  //    Ordre : jamais demandées d'abord, puis les prioritaires, puis les plus anciennes.
  const aRafraichir = liste
    .filter((id) => !recent(infos[id].cvssLe, CVSS_VALIDITE_MS))
    .sort((x, y) => (Boolean(infos[x].cvssLe) - Boolean(infos[y].cvssLe))
      || (prioritaires.has(y) - prioritaires.has(x))
      || String(infos[x].cvssLe ?? '').localeCompare(String(infos[y].cvssLe ?? '')))
    .slice(0, CVSS_MAX_PAR_GENERATION);
  await enParallele(aRafraichir, PARALLELE, async (id) => {
    try {
      const cvss = extraireCVSS(await telechargerJSON(CVE_API + encodeURIComponent(id), fetcher));
      Object.assign(infos[id], cvss ?? { cvss: null, severite: null }, { introuvable: false });
      etat.cvss++;
    } catch (e) {
      if (e.status === 404) Object.assign(infos[id], { cvss: null, severite: null, introuvable: true }); // CVE pas (encore) publiée
      else { etat.cvssErreurs++; return; } // panne passagère : on réessaiera à la prochaine génération
    }
    infos[id].cvssLe = new Date(maintenant).toISOString();
  });

  return { infos, etat };
}

/**
 * Applique l'enrichissement aux articles :
 *  - une CVE au catalogue KEV rend un article cyber « À patcher », de même qu'un CVSS ≥ 9
 *    (sauf pour les avis CERT-FR, qui listent souvent des dizaines de CVE) ;
 *  - un avis CERT-FR hors parc reste affiché si une de ses CVE est activement exploitée (KEV).
 */
export function appliquerEnrichissement(articles, infos) {
  return articles.map((a) => {
    const details = (a.cves ?? []).map((id) => infos?.[id]).filter(Boolean);
    const kev = details.some((d) => d.kev);
    // Un avis CERT-FR liste souvent des dizaines de CVE (ex. noyau Linux) : il y en a presque
    // toujours une ≥ 9. Pour les avis, seul le KEV compte (ou le texte, déjà vu par le filtre).
    const critique = a.type !== 'avis' && details.some((d) => typeof d.cvss === 'number' && d.cvss >= SEUIL_CRITIQUE);
    const r = { ...a, kev };
    if (kev && r.masque && r.type === 'avis') Object.assign(r, { masque: false, raison: null });
    if (!r.masque && r.themes?.includes('cyber') && (kev || critique)) r.aPatcher = true;
    return r;
  });
}

/** Tri par urgence : KEV d'abord, puis CVSS, puis EPSS (même ordre que dans la page). */
export function trierCVE(ids, infos) {
  const v = (id, cle) => (typeof infos?.[id]?.[cle] === 'number' ? infos[id][cle] : -1);
  return [...ids].sort((x, y) => (Boolean(infos?.[y]?.kev) - Boolean(infos?.[x]?.kev)) || (v(y, 'cvss') - v(x, 'cvss')) || (v(y, 'epss') - v(x, 'epss')));
}

/**
 * Ne garde, pour la page, que les infos des CVE affichées : les 3 plus urgentes de
 * chaque article + celle au plus fort EPSS. (Un avis noyau Linux liste des centaines
 * de CVE : tout envoyer au téléphone ferait un fichier énorme.)
 */
export function infosPourLaPage(articles, infos) {
  const garder = new Set();
  for (const a of articles) {
    const triees = trierCVE(a.cves ?? [], infos);
    triees.slice(0, 3).forEach((id) => garder.add(id));
    const epssMax = [...(a.cves ?? [])].sort((x, y) => (infos?.[y]?.epss ?? -1) - (infos?.[x]?.epss ?? -1))[0];
    if (epssMax) garder.add(epssMax);
  }
  const champs = ['cvss', 'severite', 'epss', 'kev', 'kevAjout', 'kevRancon'];
  return Object.fromEntries([...garder].filter((id) => infos?.[id]).map((id) => [id, Object.fromEntries(champs.map((c) => [c, infos[id][c] ?? null]))]));
}
