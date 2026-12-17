// Logique pure de la page (aucun accès au DOM) : testable avec `node --test`.

export const THEMES = [
  { id: 'tout', label: 'Tout' },
  { id: 'patch', label: 'À patcher', alerte: true },
  { id: 'kev', label: 'Exploitées', alerte: true },
  { id: 'cyber', label: 'Cyber' },
  { id: 'admin', label: 'Admin sys & réseau' },
  { id: 'materiel', label: 'Matériel' },
];
export const LABELS = { cyber: 'Cyber', admin: 'Admin sys & réseau', materiel: 'Matériel' };
export const SEMAINE = 7 * 24 * 3600 * 1000;

export const normaliser = (s = '') => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** N'accepte que des URL http(s) (défense en profondeur : le générateur filtre déjà). */
export function urlSure(u, httpsSeulement = false) {
  try {
    const url = new URL(u);
    if (url.protocol === 'https:' || (!httpsSeulement && url.protocol === 'http:')) return url.href;
  } catch { /* invalide */ }
  return null;
}

/** Nettoie les données reçues : on ne fait confiance à aucun champ. */
export function preparerDonnees(donnees) {
  if (!donnees || !Array.isArray(donnees.articles)) throw new Error(donnees?.erreur || 'format inattendu');
  const texte = (v) => (typeof v === 'string' ? v : '');
  const liste = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  return {
    sources: Array.isArray(donnees.sources) ? donnees.sources : [],
    genereLe: Date.parse(donnees.genereLe) || null,
    cves: donnees.cves && typeof donnees.cves === 'object' ? donnees.cves : {},
    articles: donnees.articles.map((a) => {
      const art = {
        ...a,
        titre: texte(a.titre),
        resume: texte(a.resume),
        source: texte(a.source),
        lien: texte(a.lien),
        date: texte(a.date),
        themes: liste(a.themes),
        cves: liste(a.cves),
        categories: liste(a.categories),
      };
      art._texte = normaliser([art.titre, art.resume, art.source, ...art.categories, ...art.cves].join(' '));
      return art;
    }),
  };
}

export function filtrer(articles, f, estLu) {
  const q = normaliser(f.recherche.trim());
  return articles.filter((a) => {
    if (Boolean(a.masque) !== f.masques) return false;
    if (f.theme === 'patch' && !a.aPatcher) return false;
    if (f.theme === 'kev' && !a.kev) return false;
    if (!['tout', 'patch', 'kev'].includes(f.theme) && !a.themes.includes(f.theme)) return false;
    if (f.sources.size && !f.sources.has(a.source)) return false;
    if (f.nonLus && estLu(a)) return false;
    if (q && !a._texte.includes(q)) return false;
    return true;
  });
}

export function compter(articles) {
  const v = articles.filter((a) => !a.masque);
  return {
    tout: v.length,
    patch: v.filter((a) => a.aPatcher).length,
    kev: v.filter((a) => a.kev).length,
    cyber: v.filter((a) => a.themes.includes('cyber')).length,
    admin: v.filter((a) => a.themes.includes('admin')).length,
    materiel: v.filter((a) => a.themes.includes('materiel')).length,
    masques: articles.length - v.length,
  };
}

/** Les 3 failles « À patcher » non lues de la semaine (articles déjà triés du plus récent). */
export function incidents(articles, estLu, maintenant = Date.now()) {
  const limite = maintenant - SEMAINE;
  return articles
    .filter((a) => a.aPatcher && !a.masque && !estLu(a) && a.date && Date.parse(a.date) >= limite);
}

/** CVE d'un article avec leurs infos, de la plus urgente à la moins urgente. */
export function cvesTriees(a, infos) {
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return a.cves
    .filter((id) => /^CVE-\d{4}-\d{4,7}$/.test(id))
    .map((id) => {
      const i = infos[id] ?? {};
      const cvss = num(i.cvss);
      return {
        id,
        cvss: cvss != null && cvss >= 0 && cvss <= 10 ? cvss : null,
        severite: typeof i.severite === 'string' ? i.severite : '',
        epss: num(i.epss),
        kev: i.kev === true,
        kevRancon: i.kevRancon === true,
        kevAjout: typeof i.kevAjout === 'string' ? i.kevAjout : '',
      };
    })
    .sort((x, y) => (y.kev - x.kev) || ((y.cvss ?? -1) - (x.cvss ?? -1)) || ((y.epss ?? 0) - (x.epss ?? 0)));
}

export function classeSeverite(cvss) {
  if (cvss == null) return 'sev-inconnue';
  if (cvss >= 9) return 'sev-critique';
  if (cvss >= 7) return 'sev-haute';
  if (cvss >= 4) return 'sev-moyenne';
  return 'sev-basse';
}

const fmtHeure = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
const fmtCourt = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Paris' });
const fmtJour = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
export const heure = (d) => fmtHeure.format(d);
export const jourCourt = (d) => fmtCourt.format(d).replace('/', '.');

/** Le CERT-FR ne donne que le jour (minuit UTC) : pas de fausse heure. */
export const aUneHeure = (date) => Boolean(date) && !date.endsWith('T00:00:00.000Z');

const cleJour = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(d); // AAAA-MM-JJ

export function libelleJour(d, maintenant = new Date()) {
  const ecart = Math.round((Date.parse(cleJour(maintenant)) - Date.parse(cleJour(d))) / 86400000);
  if (ecart === 0) return "Aujourd'hui";
  if (ecart === 1) return 'Hier';
  return fmtJour.format(d);
}

/** Regroupe une liste triée par jour : [{ jour, date, articles }] */
export function grouperParJour(liste, maintenant = new Date()) {
  const groupes = [];
  for (const a of liste) {
    const d = a.date ? new Date(a.date) : null;
    const jour = d ? libelleJour(d, maintenant) : 'Date inconnue';
    const dernier = groupes.at(-1);
    if (dernier?.jour === jour) dernier.articles.push(a);
    else groupes.push({ jour, date: d, articles: [a] });
  }
  return groupes;
}

export function depuis(t, maintenant = Date.now()) {
  const min = Math.max(0, Math.round((maintenant - t) / 60000));
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `il y a ${h} h` : `le ${jourCourt(new Date(t))}`;
}

export const pluriel = (n, mot, motPluriel = `${mot}s`) => `${n} ${n > 1 ? motPluriel : mot}`;
