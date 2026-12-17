// Téléchargement + lecture des flux RSS, puis normalisation des articles.
import { XMLParser } from 'fast-xml-parser';
import { analyser } from './filtre.js';

export const SOURCES = [
  {
    id: 'itconnect',
    nom: 'IT-Connect',
    urls: ['https://www.it-connect.fr/feed/', 'https://www.it-connect.fr/feed/?paged=2'],
  },
  { id: 'korben', nom: 'Korben', urls: ['https://korben.info/feed'] },
  {
    // CERT-FR (ANSSI) : alertes = failles activement exploitées ; avis = bulletins de sécurité.
    id: 'certfr',
    nom: 'CERT-FR',
    urls: [
      { url: 'https://cert.cyber.gouv.fr/alerte/feed/', type: 'alerte' },
      { url: 'https://cert.cyber.gouv.fr/avis/feed/', type: 'avis' },
    ],
  },
];

// Le flux des alertes CERT-FR contient des alertes de plusieurs années : on ne
// garde que les publications récentes (toutes sources confondues).
const AGE_MAX_JOURS = 45;

const DELAI_MS = 10_000; // une source lente ne bloque pas tout
const TAILLE_MAX = 5 * 1024 * 1024; // 5 Mo : on refuse un flux anormalement gros
const RESUME_MAX = 260;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false, // un titre "2025" reste une chaîne
  trimValues: true,
  processEntities: true,
  htmlEntities: true,
  isArray: (nom, chemin) =>
    ['rss.channel.item', 'rss.channel.item.category', 'rss.channel.item.media:content'].includes(chemin),
});

// ------------------------------------------------------------- utilitaires ---

/** Valeur texte d'un nœud XML (gère <guid isPermaLink="false">…</guid>). */
const texte = (v) => {
  if (v == null) return '';
  if (typeof v === 'object') return String(v['#text'] ?? '');
  return String(v);
};

const ENTITES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…',
  laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”',
  ndash: '–', mdash: '—', eacute: 'é', egrave: 'è', agrave: 'à', ccedil: 'ç',
  euro: '€', copy: '©', reg: '®', trade: '™',
};

export function decoderEntites(s = '') {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (tout, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    }
    return ENTITES[e.toLowerCase()] ?? tout;
  });
}

/** HTML -> texte simple, coupé proprement à `max` caractères. */
export function resumer(html = '', max = RESUME_MAX) {
  let t = String(html)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ');
  t = decoderEntites(t)
    // mention automatique WordPress en fin de description
    .replace(/(L[’']article|The post)\s[\s\S]*?(est apparu en premier sur|appeared first on)[\s\S]*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length <= max) return t;
  let coupe = t.slice(0, max - 1);
  const espace = coupe.lastIndexOf(' ');
  if (espace > max * 0.6) coupe = coupe.slice(0, espace);
  return coupe.replace(/[\s,;:.\-–(]+$/, '') + '…';
}

/** Supprime les paramètres utm_* ; refuse tout ce qui n'est pas http(s). */
export function nettoyerLien(url = '') {
  try {
    const u = new URL(String(url).trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    for (const cle of [...u.searchParams.keys()]) {
      if (cle.toLowerCase().startsWith('utm_')) u.searchParams.delete(cle);
    }
    return u.toString();
  } catch {
    return null;
  }
}

/** Première image https trouvée dans le contenu (puis dans les médias en secours). */
export function premiereImage(item) {
  const html = `${texte(item['content:encoded'])} ${texte(item.description)}`;
  const candidats = [];
  for (const m of html.matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)) candidats.push(m[1]);
  for (const m of item['media:content'] ?? []) candidats.push(m?.['@_url']);
  if (item.enclosure?.['@_type']?.startsWith('image/')) candidats.push(item.enclosure['@_url']);
  for (const c of candidats) {
    if (!c) continue;
    try {
      const u = new URL(decoderEntites(c));
      if (u.protocol === 'https:') return u.toString();
    } catch { /* URL invalide : on passe à la suivante */ }
  }
  return null;
}

export function extraireCVE(...textes) {
  const trouves = textes.join(' ').match(/CVE-\d{4}-\d{4,7}/gi) ?? [];
  return [...new Set(trouves.map((c) => c.toUpperCase()))];
}

// ------------------------------------------------------------- parsing ---

/** Transforme le XML d'un flux en liste d'articles normalisés. */
export function lireFlux(xml, nomSource, type = null) {
  const doc = parser.parse(xml);
  const items = doc?.rss?.channel?.item;
  if (!Array.isArray(items)) throw new Error('Flux RSS 2.0 invalide (pas de <item>)');

  return items
    .map((item) => {
      const lien = nettoyerLien(texte(item.link) || texte(item.guid));
      if (!lien) return null;
      const titre = decoderEntites(texte(item.title)).replace(/\s+/g, ' ').trim();
      const description = texte(item.description);
      const contenu = texte(item['content:encoded']);
      const d = new Date(texte(item.pubDate));
      const categories = [...new Set((item.category ?? []).map((c) => decoderEntites(texte(c)).trim()).filter(Boolean))];
      const resume = resumer(description || contenu);
      const article = {
        titre,
        lien,
        date: Number.isNaN(d.getTime()) ? null : d.toISOString(),
        source: nomSource,
        categories,
        resume,
        image: premiereImage(item),
        cves: extraireCVE(titre, description, contenu),
        ...(type ? { type } : {}),
      };
      return { ...article, ...analyser(article) };
    })
    .filter(Boolean);
}

async function telecharger(url) {
  const rep = await fetch(url, {
    headers: {
      'User-Agent': 'VeilleTechno/1.0 (+lecteur RSS personnel)',
      Accept: 'application/rss+xml, application/xml;q=0.9, */*;q=0.8',
    },
    signal: AbortSignal.timeout(DELAI_MS),
    redirect: 'follow',
  });
  if (!rep.ok) throw new Error(`HTTP ${rep.status}`);
  const xml = await rep.text();
  if (xml.length > TAILLE_MAX) throw new Error('Flux trop volumineux');
  return xml;
}

/** Clé de doublon : lien sans « / » final ni « www. ». */
const cleDoublon = (lien) => lien.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+(\?|#|$)/, '$1').toLowerCase();

/**
 * Récupère toutes les sources en parallèle. Une source en panne n'empêche pas
 * les autres de s'afficher : son erreur est juste signalée dans `sources`.
 */
export async function recupererArticles(sources = SOURCES, { ageMaxJours = AGE_MAX_JOURS, maintenant = Date.now() } = {}) {
  // Une URL peut être une simple chaîne ou { url, type } (type = alerte / avis pour le CERT-FR).
  const taches = sources.flatMap((s) => s.urls.map((u) => ({ s, ...(typeof u === 'string' ? { url: u } : u) })));
  const resultats = await Promise.allSettled(taches.map(({ s, url, type }) => telecharger(url).then((xml) => lireFlux(xml, s.nom, type))));
  const limite = maintenant - ageMaxJours * 24 * 3600 * 1000;

  const etat = new Map(sources.map((s) => [s.id, { id: s.id, nom: s.nom, ok: false, nb: 0, erreurs: [] }]));
  const vus = new Set();
  const articles = [];

  resultats.forEach((r, i) => {
    const { s, url } = taches[i];
    const e = etat.get(s.id);
    if (r.status === 'rejected') {
      const msg = r.reason?.name === 'TimeoutError' ? 'délai dépassé' : r.reason?.message || 'erreur';
      e.erreurs.push(`${url} : ${msg}`);
      return;
    }
    e.ok = true;
    for (const a of r.value) {
      if (a.date && Date.parse(a.date) < limite) continue; // trop ancien
      const cle = cleDoublon(a.lien);
      if (vus.has(cle)) continue; // doublon page 1 / page 2
      vus.add(cle);
      articles.push(a);
      e.nb++;
    }
  });

  articles.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  return { genereLe: new Date().toISOString(), sources: [...etat.values()], articles };
}

/**
 * Pour chaque source en panne, reprend ses articles de la génération précédente
 * (ré-analysés avec le filtre actuel). Évite qu'une panne passagère vide la veille.
 * @param {{sources: object[], articles: object[]}} actuel  résultat de recupererArticles()
 * @param {{articles?: object[]}|null} precedent             ancien articles.json (ou null)
 */
export function fusionnerAvecPrecedent(actuel, precedent) {
  const enPanne = actuel.sources.filter((s) => !s.ok);
  if (!enPanne.length || !Array.isArray(precedent?.articles)) return actuel;

  const vus = new Set(actuel.articles.map((a) => cleDoublon(a.lien)));
  const articles = [...actuel.articles];
  const sources = actuel.sources.map((s) => ({ ...s }));
  for (const s of sources.filter((x) => !x.ok)) {
    const anciens = precedent.articles.filter((a) => a.source === s.nom && typeof a.lien === 'string' && nettoyerLien(a.lien));
    for (const a of anciens) {
      if (vus.has(cleDoublon(a.lien))) continue;
      vus.add(cleDoublon(a.lien));
      articles.push({ ...a, ...analyser(a) });
    }
    s.nbRepris = anciens.length; // articles repris de la version précédente
  }
  articles.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  return { ...actuel, sources, articles };
}

// ------------------------------------------------------------- CERT-FR ---

/**
 * Adresse JSON d'une publication CERT-FR, ou null si le lien n'a pas la forme attendue.
 * On RECONSTRUIT l'adresse à partir de la seule référence (CERTFR-AAAA-AVI-NNNN) au lieu
 * de réutiliser le lien du flux : le script ne peut ainsi jamais être amené à
 * contacter un autre serveur (protection contre la SSRF).
 */
export function urlJsonCERTFR(lien) {
  const m = /^https:\/\/(?:www\.)?cert\.(?:cyber|ssi)\.gouv\.fr\/(avis|alerte)\/(CERTFR-\d{4}-(?:AVI|ALE)-\d{1,5})\/?$/i.exec(lien ?? '');
  return m ? `https://cert.cyber.gouv.fr/${m[1].toLowerCase()}/${m[2].toUpperCase()}/json/` : null;
}

/**
 * Le flux RSS du CERT-FR ne contient pas les numéros CVE : on les lit dans la
 * version JSON de chaque publication. Les publications déjà connues reprennent les
 * CVE de la génération précédente : seules les nouvelles sont téléchargées.
 */
export async function completerCVECERTFR(articles, precedent, { fetcher = globalThis.fetch, max = 40 } = {}) {
  const connus = new Map((precedent?.articles ?? []).filter((a) => a.source === 'CERT-FR' && Array.isArray(a.cves) && a.cvesCertfr).map((a) => [a.lien, a.cves]));
  const etat = { repris: 0, telecharges: 0, erreurs: 0 };
  const aTelecharger = [];
  const resultat = articles.map((a) => {
    if (a.source !== 'CERT-FR') return a;
    if (connus.has(a.lien)) {
      etat.repris++;
      return { ...a, cves: [...new Set([...a.cves, ...connus.get(a.lien)])], cvesCertfr: true };
    }
    const url = urlJsonCERTFR(a.lien);
    if (url) aTelecharger.push({ a, url });
    return a;
  });

  const file = aTelecharger.slice(0, max);
  const complets = new Map();
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (file.length) {
      const { a, url } = file.shift();
      try {
        const rep = await fetcher(url, { headers: { 'User-Agent': 'VeilleTechno/1.0 (+lecteur RSS personnel)' }, signal: AbortSignal.timeout(DELAI_MS) });
        if (!rep.ok) throw new Error(`HTTP ${rep.status}`);
        const json = await rep.json();
        complets.set(a.lien, extraireCVE(...(json?.cves ?? []).map((c) => String(c?.name ?? ''))));
        etat.telecharges++;
      } catch {
        etat.erreurs++; // on réessaiera à la prochaine génération
      }
    }
  }));

  return {
    articles: resultat.map((a) => (complets.has(a.lien) ? { ...a, cves: [...new Set([...a.cves, ...complets.get(a.lien)])], cvesCertfr: true } : a)),
    etat,
  };
}
