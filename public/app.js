// Veille techno – front sans framework.
// SÉCURITÉ : tout ce qui vient des flux est inséré avec textContent / attributs
// validés. Jamais d'innerHTML.
'use strict';

const CLES = { lus: 'veille.lus', visite: 'veille.derniereVisite' };
const THEMES = [
  { id: 'tout', label: 'Tout' },
  { id: 'patch', label: '⚠ À patcher', rouge: true },
  { id: 'kev', label: '🔥 Exploitées', rouge: true },
  { id: 'cyber', label: 'Cyber' },
  { id: 'admin', label: 'Admin sys & réseau' },
  { id: 'materiel', label: 'Matériel utile' },
];
const LABELS = { cyber: 'Cyber', admin: 'Admin sys & réseau', materiel: 'Matériel utile' };
const SEMAINE = 7 * 24 * 3600 * 1000;
const DUREE_LUS = 90 * 24 * 3600 * 1000; // on oublie les « lus » de plus de 90 jours

const $ = (id) => document.getElementById(id);
const etat = {
  articles: [],
  sources: [],
  theme: 'tout',
  sourcesActives: new Set(), // vide = toutes
  recherche: '',
  nonLus: false,
  masques: false,
  cves: {}, // infos par CVE : CVSS, KEV, EPSS (calculées par GitHub Actions)
};

// ------------------------------------------------------------ stockage ---
function lireJSON(cle, defaut) {
  try { return JSON.parse(localStorage.getItem(cle)) ?? defaut; } catch { return defaut; }
}
const lus = new Map(Object.entries(lireJSON(CLES.lus, {})));
function sauverLus() {
  const limite = Date.now() - DUREE_LUS;
  for (const [lien, t] of lus) if (t < limite) lus.delete(lien);
  try { localStorage.setItem(CLES.lus, JSON.stringify(Object.fromEntries(lus))); } catch { /* stockage plein ou privé */ }
}
const estLu = (a) => lus.has(a.lien);
function marquerLu(liens) {
  const t = Date.now();
  for (const l of liens) lus.set(l, t);
  sauverLus();
}

// Date de la visite précédente : lue une seule fois au démarrage.
const visitePrecedente = Number(localStorage.getItem(CLES.visite)) || null;
const estNouveau = (a) => visitePrecedente && a.date && Date.parse(a.date) > visitePrecedente;

// ------------------------------------------------------------ utilitaires ---
const normaliser = (s = '') => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** N'accepte que des URL http(s) (défense en profondeur, le serveur filtre déjà). */
function urlSure(u, httpsSeulement = false) {
  try {
    const url = new URL(u);
    if (url.protocol === 'https:' || (!httpsSeulement && url.protocol === 'http:')) return url.href;
  } catch { /* invalide */ }
  return null;
}

/** Crée un élément : el('p', {className:'x'}, 'texte', autreElement) */
function el(tag, props = {}, ...enfants) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'className' || k === 'textContent' || k === 'hidden') n[k] = v;
    else n.setAttribute(k, v);
  }
  for (const e of enfants) if (e != null) n.append(e); // append(string) = nœud texte, donc sûr
  return n;
}

const fmtHeure = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' });
const fmtJour = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtCourt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });

function depuis(t) {
  const min = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `il y a ${h} h` : `le ${fmtCourt.format(new Date(t))}`;
}

function libelleJour(d) {
  const debut = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ecart = Math.round((debut(new Date()) - debut(d)) / 86400000);
  if (ecart === 0) return "Aujourd'hui";
  if (ecart === 1) return 'Hier';
  return fmtJour.format(d);
}

// ------------------------------------------------------------ filtrage ---
function articlesFiltres() {
  const q = normaliser(etat.recherche.trim());
  return etat.articles.filter((a) => {
    if (a.masque !== etat.masques) return false;
    if (etat.theme === 'patch' && !a.aPatcher) return false;
    if (etat.theme === 'kev' && !a.kev) return false;
    if (!['tout', 'patch', 'kev'].includes(etat.theme) && !a.themes.includes(etat.theme)) return false;
    if (etat.sourcesActives.size && !etat.sourcesActives.has(a.source)) return false;
    if (etat.nonLus && estLu(a)) return false;
    if (q && !a._texte.includes(q)) return false;
    return true;
  });
}

// ------------------------------------------------------------ rendu ---
function puce(label, actif, onClick, { rouge = false, nb = null } = {}) {
  const b = el('button', { type: 'button', className: `puce${rouge ? ' rouge' : ''}`, 'aria-pressed': String(actif) }, label);
  if (nb != null) b.append(el('span', { className: 'nb' }, String(nb)));
  b.addEventListener('click', onClick);
  return b;
}

function rendreFiltres() {
  const visibles = etat.articles.filter((a) => !a.masque);
  const compte = {
    tout: visibles.length,
    patch: visibles.filter((a) => a.aPatcher).length,
    kev: visibles.filter((a) => a.kev).length,
    cyber: visibles.filter((a) => a.themes.includes('cyber')).length,
    admin: visibles.filter((a) => a.themes.includes('admin')).length,
    materiel: visibles.filter((a) => a.themes.includes('materiel')).length,
  };
  $('filtres-themes').replaceChildren(
    ...THEMES.map((t) =>
      puce(t.label, etat.theme === t.id, () => { etat.theme = t.id; rendre(); }, { rouge: t.rouge, nb: compte[t.id] }),
    ),
  );

  const masques = etat.articles.length - visibles.length;
  $('filtres-sources').replaceChildren(
    ...etat.sources.map((s) =>
      puce(s.nom, etat.sourcesActives.has(s.nom), () => {
        etat.sourcesActives.has(s.nom) ? etat.sourcesActives.delete(s.nom) : etat.sourcesActives.add(s.nom);
        rendre();
      }),
    ),
    el('span', { className: 'separateur', 'aria-hidden': 'true' }),
    puce('Non lus', etat.nonLus, () => { etat.nonLus = !etat.nonLus; rendre(); }),
    puce('Articles masqués', etat.masques, () => { etat.masques = !etat.masques; rendre(); }, { nb: masques }),
  );
}

function rendrePatch() {
  const limite = Date.now() - SEMAINE;
  const failles = etat.articles
    .filter((a) => a.aPatcher && !a.masque && !estLu(a) && a.date && Date.parse(a.date) >= limite)
    .slice(0, 3); // déjà triés du plus récent au plus ancien
  $('patch').hidden = failles.length === 0;
  $('patch-liste').replaceChildren(
    ...failles.map((a) => {
      const lien = el('a', { href: urlSure(a.lien), target: '_blank', rel: 'noopener noreferrer' }, a.titre);
      lien.append(el('small', {}, [a.source, a.cves.slice(0, 3).join(', ')].filter(Boolean).join(' · ')));
      lien.addEventListener('click', () => { marquerLu([a.lien]); setTimeout(rendre, 300); });
      return el('li', {}, lien);
    }),
  );
}

function carte(a) {
  const lu = estLu(a);
  const lien = urlSure(a.lien);
  const titre = el('a', { href: lien, target: '_blank', rel: 'noopener noreferrer' }, a.titre);
  titre.addEventListener('click', () => {
    marquerLu([a.lien]);
    // petit délai pour que l'ouverture de l'onglet passe avant le re-rendu
    setTimeout(rendre, 300);
  });

  const d = a.date ? new Date(a.date) : null;
  const meta = el('div', { className: 'meta' },
    el('span', {}, a.source),
    // Le CERT-FR ne donne que le jour (minuit UTC) : on n'affiche pas une fausse heure.
    d && !a.date.endsWith('T00:00:00.000Z') ? el('time', { datetime: a.date }, fmtHeure.format(d)) : null,
    estNouveau(a) && !lu ? el('span', { className: 'nouveau' }, '● Nouveau') : null,
  );

  const tags = el('div', { className: 'tags' });
  if (a.aPatcher) tags.append(el('span', { className: 'tag apatcher' }, 'À patcher'));
  if (a.type === 'alerte') tags.append(el('span', { className: 'tag certfr-alerte' }, 'Alerte CERT-FR'));
  if (a.type === 'avis') tags.append(el('span', { className: 'tag certfr' }, 'Avis CERT-FR'));

  const cves = cvesTriees(a);
  const kev = cves.filter((c) => c.kev);
  if (a.kev === true || kev.length) {
    const rancon = kev.some((c) => c.kevRancon);
    tags.append(el('span', { className: 'tag kev', title: 'Au catalogue KEV de la CISA : faille réellement exploitée par des attaquants' },
      `🔥 Exploitée (KEV)${rancon ? ' · rançongiciels' : ''}`));
  }
  const epssMax = Math.max(0, ...cves.map((c) => c.epss ?? 0));
  if (epssMax >= 0.1) {
    tags.append(el('span', { className: 'tag epss', title: "EPSS : probabilité d'exploitation dans les 30 jours" }, `EPSS ${Math.round(epssMax * 100)} %`));
  }
  for (const t of a.themes) tags.append(el('span', { className: `tag ${t}` }, LABELS[t] ?? t));
  for (const c of cves.slice(0, 3)) {
    tags.append(el('a', {
      className: `tag cve ${classeSeverite(c.cvss)}`,
      href: `https://www.cve.org/CVERecord?id=${encodeURIComponent(c.id)}`,
      target: '_blank', rel: 'noopener noreferrer',
      title: [c.cvss != null ? `CVSS ${c.cvss}${c.severite ? ` (${c.severite})` : ''}` : 'CVSS inconnu',
        c.epss != null ? `EPSS ${(c.epss * 100).toFixed(1)} %` : '', c.kev ? `KEV depuis le ${c.kevAjout}` : ''].filter(Boolean).join(' · '),
    }, c.cvss != null ? `${c.id} · ${c.cvss.toFixed(1)}` : c.id));
  }
  if (cves.length > 3) tags.append(el('span', { className: 'tag plus' }, `+${cves.length - 3} CVE`));

  const corps = el('div', { className: 'corps' },
    meta,
    el('h3', { className: 'titre' }, titre),
    a.resume ? el('p', { className: 'resume' }, a.resume) : null,
    tags.childElementCount ? tags : null,
    a.masque ? el('p', { className: 'raison' }, `Masqué : ${a.raison}${motsTrouves(a)}`) : null,
  );

  const image = a.image && urlSure(a.image, true);
  const vignette = image
    ? el('img', { className: 'vignette', src: image, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' })
    : null;
  vignette?.addEventListener('error', () => vignette.remove());

  return el('article', { className: `carte${lu ? ' lu' : ''}${a.aPatcher ? ' patcher' : ''}` }, vignette, corps);
}

/** CVE d'un article avec leurs infos, de la plus urgente à la moins urgente. */
function cvesTriees(a) {
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return a.cves
    .filter((id) => /^CVE-\d{4}-\d{4,7}$/.test(id))
    .map((id) => {
      const i = etat.cves[id] ?? {};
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

function classeSeverite(cvss) {
  if (cvss == null) return 'sev-inconnue';
  if (cvss >= 9) return 'sev-critique';
  if (cvss >= 7) return 'sev-haute';
  if (cvss >= 4) return 'sev-moyenne';
  return 'sev-basse';
}

function motsTrouves(a) {
  const mots = Object.values(a.mots ?? {}).flat();
  return mots.length ? ` (mots : ${mots.slice(0, 6).join(', ')})` : '';
}

function rendreListe() {
  const liste = articlesFiltres();
  $('compteur').textContent = `${liste.length} article${liste.length > 1 ? 's' : ''}${etat.masques ? ' masqué' + (liste.length > 1 ? 's' : '') : ''}`;
  $('tout-lu').hidden = etat.masques || !liste.some((a) => !estLu(a));

  if (!liste.length) {
    $('liste').replaceChildren(el('p', { className: 'vide' }, etat.articles.length ? 'Aucun article pour ces filtres.' : ''));
    return;
  }
  const blocs = [];
  let jourCourant = null;
  for (const a of liste) {
    const jour = a.date ? libelleJour(new Date(a.date)) : 'Date inconnue';
    if (jour !== jourCourant) {
      blocs.push(el('h2', { className: 'jour' }, jour));
      jourCourant = jour;
    }
    blocs.push(carte(a));
  }
  $('liste').replaceChildren(...blocs);
}

function rendreStatut() {
  const visibles = etat.articles.filter((a) => !a.masque);
  const nouveaux = visibles.filter(estNouveau).length;
  const s = $('statut');
  if (!visitePrecedente) {
    s.textContent = `Première visite · ${visibles.length} articles`;
  } else {
    s.replaceChildren(
      el('strong', {}, String(nouveaux)),
      ` nouveau${nouveaux > 1 ? 'x' : ''} depuis ta visite du ${fmtCourt.format(new Date(visitePrecedente))} à ${fmtHeure.format(new Date(visitePrecedente))}`,
    );
  }
  if (etat.genereLe) s.append(` · mis à jour ${depuis(etat.genereLe)}`);
  const enPanne = etat.sources.filter((x) => !x.ok).map((x) => x.nom);
  const partiel = etat.sources.filter((x) => x.ok && x.erreurs?.length).map((x) => x.nom);
  const msg = [
    enPanne.length ? `Indisponible : ${enPanne.join(', ')}` : '',
    partiel.length ? `Partiel : ${partiel.join(', ')}` : '',
    etat.sources.some((x) => x.nbRepris) ? 'articles de la dernière mise à jour réussie affichés' : '',
  ].filter(Boolean).join(' · ');
  $('alertes-sources').hidden = !msg;
  $('alertes-sources').textContent = msg;
}

function rendre() {
  rendreFiltres();
  rendrePatch();
  rendreListe();
}

// ------------------------------------------------------------ chargement ---
async function charger() {
  const bouton = $('actualiser');
  bouton.disabled = true;
  bouton.setAttribute('aria-busy', 'true');
  try {
    // Fichier statique régénéré toutes les 30 min par GitHub Actions.
    // « no-cache » : le navigateur revérifie auprès du serveur à chaque Actualiser.
    const rep = await fetch('data/articles.json', { cache: 'no-cache', headers: { Accept: 'application/json' } });
    const donnees = await rep.json();
    if (!rep.ok || !Array.isArray(donnees.articles)) throw new Error(donnees.erreur || `HTTP ${rep.status}`);
    etat.sources = donnees.sources ?? [];
    etat.genereLe = Date.parse(donnees.genereLe) || null;
    etat.cves = donnees.cves && typeof donnees.cves === 'object' ? donnees.cves : {};
    etat.articles = donnees.articles.map((a) => ({
      ...a,
      themes: Array.isArray(a.themes) ? a.themes : [],
      cves: Array.isArray(a.cves) ? a.cves : [],
      _texte: normaliser([a.titre, a.resume, a.source, ...(a.categories ?? []), ...(a.cves ?? [])].join(' ')),
    }));
    rendreStatut();
    rendre();
    localStorage.setItem(CLES.visite, String(Date.now()));
  } catch (err) {
    $('statut').textContent = `Erreur de chargement (${err.message}). Réessaie avec Actualiser.`;
  } finally {
    bouton.disabled = false;
    bouton.removeAttribute('aria-busy');
  }
}

// ------------------------------------------------------------ événements ---
$('actualiser').addEventListener('click', charger);
$('recherche').addEventListener('input', (e) => {
  etat.recherche = e.target.value;
  rendreListe();
});
$('tout-lu').addEventListener('click', () => {
  const liste = articlesFiltres().filter((a) => !estLu(a));
  if (!liste.length) return;
  if (!confirm(`Marquer ${liste.length} article${liste.length > 1 ? 's' : ''} comme lu${liste.length > 1 ? 's' : ''} ?`)) return;
  marquerLu(liste.map((a) => a.lien));
  rendre();
});
// Revenir sur l'app (iPhone) : on remet l'affichage à jour (lus, « Aujourd'hui »).
document.addEventListener('visibilitychange', () => { if (!document.hidden && etat.articles.length) rendre(); });

charger();
