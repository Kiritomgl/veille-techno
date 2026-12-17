// =============================================================================
//  FILTRE DE LA VEILLE — c'est ici que tu règles ce qui est gardé ou masqué.
// =============================================================================
//
//  Comment ça marche :
//   1. On prend le TITRE + les CATÉGORIES de l'article.
//   2. On met tout en minuscules et sans accents ("Sécurité" -> "securite").
//   3. On neutralise les faux positifs ("nintendo switch", "sécurité routière"…).
//   4. On cherche les mots-clés de chaque thème.
//      - Mot de 4 lettres max ("nas", "vpn", "gpo", "cve") => mot ENTIER
//        ("nas" ne trouve pas "nasa").
//      - Mot plus long ("faille", "sauvegarde") => recherche partielle
//        ("faille" trouve aussi "failles").
//      - Espaces et tirets sont interchangeables : "jeux video" trouve aussi
//        "jeux-video" et "jeuxvideo" (utile pour les catégories de Korben).
//   5. On applique les règles de masquage (voir analyser() en bas).
//
//  Pour ajouter un mot : ajoute-le dans la bonne liste, écris-le comme tu veux
//  (accents et majuscules sont ignorés), puis lance `npm test`.
// =============================================================================

// ---------------------------------------------------------------- THÈMES ----
export const THEMES = [
  {
    id: 'cyber',
    label: 'Cyber',
    mots: [
      'cybersecurite', 'cyber-securite', 'securite', 'faille', 'vulnerabilit',
      'cve', 'zero-day', 'zero day', '0-day', '0day', 'exploitee', 'exploited',
      'correctif de securite', 'patch tuesday',
      'ransomware', 'rancongiciel', 'malware', 'logiciel malveillant', 'maliciel',
      'infostealer', 'stealer', 'trojan', 'cheval de troie', 'backdoor',
      'porte derobee', 'botnet', 'ddos', 'spyware', 'logiciel espion',
      'phishing', 'hameconnage', 'smishing', 'arnaque',
      'fuite de donnees', 'fuite massive', 'data breach', 'donnees volees',
      'cyberattaque', 'cyber-attaque', 'attaque informatique', 'piratage',
      'pirate', 'hacker', 'pentest', 'red team', 'apt',
      'anssi', 'cisa', 'cnil', 'nis 2', 'nis2', 'rgpd', 'cert-fr',
      'chiffrement', 'chiffre de bout en bout', 'mot de passe', 'mots de passe',
      'password', 'passkey', 'mfa', '2fa', 'authentification',
      'vie privee', 'surveillance', 'traqueur', 'tracking', 'secure boot',
    ],
  },
  {
    id: 'admin',
    label: 'Admin sys & réseau',
    mots: [
      'windows server', 'active directory', 'entra id', 'gpo',
      'strategie de groupe', 'microsoft 365', 'office 365', 'm365', 'exchange',
      'azure', 'intune', 'powershell',
      'linux', 'debian', 'ubuntu', 'red hat', 'rhel', 'rocky linux', 'almalinux',
      'proxmox', 'vmware', 'esxi', 'vsphere', 'hyper-v', 'virtualisation',
      'machine virtuelle', 'docker', 'kubernetes', 'conteneur', 'podman',
      'sauvegarde', 'backup', 'veeam', 'restauration',
      'reseau', 'wi-fi', 'wifi', 'vpn', 'wireguard', 'openvpn', 'dns', 'dhcp',
      'vlan', 'pare-feu', 'firewall', 'pfsense', 'opnsense', 'routeur',
      'nas', 'auto-heberg', 'autoheberg', 'self-host', 'homelab',
      'bureau a distance', 'rdp', 'ssh', 'apache', 'nginx', 'serveur', 'uefi',
    ],
  },
  {
    id: 'materiel',
    label: 'Matériel utile',
    mots: [
      'nas', 'synology', 'qnap', 'mini pc', 'mini-pc', 'routeur', 'switch',
      'onduleur', 'raspberry pi', 'raspberry',
    ],
  },
];

// ------------------------------------------------------------ À MASQUER ----
// Jeux vidéo / émulation : masqués SAUF si l'article est aussi « cyber ».
export const JEUX = [
  'jeu video', 'jeux video', 'jeu-video', 'gaming', 'gamer', 'nintendo',
  'playstation', 'ps5', 'xbox', 'steam', 'emulat', 'retrogaming',
  'retro-gaming', 'console de jeu', 'pokemon', 'zelda', 'mario',
];

// Bons plans / promos : masqués SAUF si l'article parle de « matériel utile ».
export const BONS_PLANS = [
  'bon plan', 'bons plans', 'bon-plan', 'promo', 'soldes', 'black friday',
  'cyber monday', 'prime day', 'reduction', 'prix casse', 'code promo',
  'deal', 'remise',
];

// Gadgets et domotique : masqués SAUF si l'article est aussi « cyber ».
export const GADGETS = [
  'gadget', 'domotique', 'home assistant', 'jeedom', 'homekit', 'zigbee',
  'maison connectee', 'serrure connectee', 'ampoule connectee',
  'prise connectee', 'camera connectee', 'thermostat', 'alexa', 'google home',
  'aspirateur', 'robot tondeuse', 'montre connectee', 'smartwatch', 'drone',
  'trottinette', 'velo electrique', 'ecouteurs', 'casque audio', 'enceinte',
];

// Articles sponsorisés : toujours masqués.
export const SPONSO = ['#sponso', 'sponso', 'sponsorise', 'publi-redactionnel', 'partenariat'];

// --------------------------------------------------------- FAUX POSITIFS ----
// [expression trouvée, remplacement]. Le remplacement garde l'info utile :
// « nintendo switch » ne doit pas compter comme un « switch » réseau, mais
// doit rester un jeu vidéo.
export const FAUX_POSITIFS = [
  ['nintendo switch', 'nintendo'],
  ['switch 2', 'nintendo'],
  ['securite routiere', ''],
  ['securite automobile', ''],
  ['securite sociale', ''],
  ['licence apache 2.0', ''],
  ['licence apache', ''],
  ['apache 2.0', ''],
  ['reseaux sociaux', ''],
  ['reseau social', ''],
];

// Rubriques Korben trop larges. Korben écrit ses catégories sous la forme
// "rubrique/sous-rubrique" (ex. "linux-open-source/logiciels-libres") :
// on retire la rubrique, la sous-rubrique ("logiciels-libres") reste analysée.
export const RUBRIQUES_NEUTRALISEES = ['linux-open-source', 'reseaux-internet'];

// --------------------------------------------------------- « À PATCHER » ----
// Un article CYBER est marqué « À patcher » si son titre ou son résumé parle
// de CVE, de zero-day, d'une faille exploitée ou d'une faille critique.
export const PATCH_MOTS = [
  'cve', 'zero-day', 'zero day', '0-day', '0day', 'exploitee', 'exploitees',
  'exploited', 'activement exploit', 'en cours d\'exploitation',
];
export const PATCH_CRITIQUE = ['critique', 'critical'];
export const PATCH_CONTEXTE = ['faille', 'vulnerabilit', 'correctif', 'patch', 'mise a jour de securite'];

// ------------------------------------------------------------- CERT-FR ----
// Les ALERTES du CERT-FR (failles activement exploitées) sont toujours gardées
// et marquées « À patcher ».
// Les AVIS (bulletins de sécurité, plusieurs par jour) ne sont gardés que s'ils
// concernent un produit de ton PARC : ce que tu administres ou croiseras en entreprise.
// (Un avis hors parc reste quand même affiché si une de ses CVE est au catalogue
// KEV de la CISA, c'est-à-dire réellement exploitée : voir lib/cve.js.)
export const PARC = [
  // Microsoft
  'windows', 'microsoft', 'office', 'exchange', 'sharepoint', 'active directory', 'azure', 'entra', 'teams', 'hyper-v',
  // Linux & serveurs
  'linux', 'ubuntu', 'debian', 'red hat', 'suse', 'almalinux', 'rocky linux', 'openssh', 'openssl', 'sudo', 'samba',
  'bind', 'apache', 'nginx', 'tomcat', 'curl', 'docker', 'kubernetes', 'oracle', 'wordpress', 'drupal', 'gitlab', 'jenkins',
  // Virtualisation & sauvegarde
  'vmware', 'esxi', 'vcenter', 'proxmox', 'citrix', 'veeam',
  // Réseau & sécurité périmétrique
  'fortinet', 'fortigate', 'fortios', 'fortiweb', 'palo alto', 'cisco', 'juniper', 'sonicwall', 'stormshield',
  'check point', 'ivanti', 'f5', 'pfsense', 'opnsense', 'mikrotik', 'ubiquiti', 'tp-link', 'netgear', 'zyxel',
  // Postes & navigateurs
  'chrome', 'firefox', 'thunderbird', 'apple', 'macos', 'ios', 'android',
  // Stockage
  'synology', 'qnap',
  // Outils du quotidien en SISR : supervision, parc, impression, bases de données
  'glpi', 'zabbix', 'librenms', 'nagios', 'papercut', 'postgresql', 'mysql', 'mariadb', 'redis', 'mongodb', 'traefik', 'xen',
];

// =============================================================================
//  Moteur (normalement pas besoin de toucher en dessous)
// =============================================================================

/** Minuscules, sans accents, apostrophes typographiques remplacées. */
export function normaliser(texte = '') {
  return String(texte)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc`´]/g, "'")
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "Linux & Open Source" -> "linux-open-source" */
export function slug(texte = '') {
  return normaliser(texte).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

const echapperRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Corps de regex où espaces et tirets sont interchangeables ("wi-fi" = "wi fi" = "wifi"). */
const motifSouple = (m) => m.split(/[\s-]+/).map(echapperRegex).join('[\\s\\-_/]?');

/** Transforme un mot-clé en expression régulière (mot entier si ≤ 4 lettres). */
export function compiler(mot) {
  const m = normaliser(mot);
  const court = m.replace(/[^a-z0-9]/g, '').length <= 4;
  const corps = motifSouple(m);
  return {
    mot: m,
    re: court ? new RegExp(`(?:^|[^a-z0-9])${corps}(?![a-z0-9])`) : new RegExp(corps),
  };
}

const compilerListe = (liste) => liste.map(compiler);
const C = {
  themes: THEMES.map((t) => ({ ...t, compiles: compilerListe(t.mots) })),
  jeux: compilerListe(JEUX),
  bonsPlans: compilerListe(BONS_PLANS),
  gadgets: compilerListe(GADGETS),
  sponso: compilerListe(SPONSO),
  patch: compilerListe(PATCH_MOTS),
  critique: compilerListe(PATCH_CRITIQUE),
  contexte: compilerListe(PATCH_CONTEXTE),
  parc: compilerListe(PARC),
  fauxPositifs: FAUX_POSITIFS.map(([a, b]) => [new RegExp(motifSouple(normaliser(a)), 'g'), b]),
};

/** Renvoie les mots de la liste trouvés dans le texte (déjà normalisé). */
function chercher(texte, compiles) {
  return compiles.filter(({ re }) => re.test(texte)).map(({ mot }) => mot);
}

function neutraliser(texte) {
  let t = texte;
  for (const [re, remplacement] of C.fauxPositifs) t = t.replace(re, ` ${remplacement} `);
  return t.replace(/\s+/g, ' ').trim();
}

/** Texte analysé : titre + catégories (hors rubriques trop larges). */
export function texteAnalyse(titre = '', categories = []) {
  const cats = categories
    .map((c) => String(c).split('/').filter((partie) => !RUBRIQUES_NEUTRALISEES.includes(slug(partie))).join(' / '))
    .filter(Boolean)
    .map(normaliser);
  return neutraliser([normaliser(titre), ...cats].join(' | '));
}

/**
 * Analyse un article.
 * @param {{titre: string, categories?: string[], resume?: string}} article
 * @returns {{themes: string[], masque: boolean, raison: string|null,
 *            aPatcher: boolean, mots: Record<string,string[]>}}
 */
export function analyser({ titre = '', categories = [], resume = '', type = null }) {
  // Publications du CERT-FR : règles dédiées (voir PARC plus haut).
  if (type === 'alerte') return { themes: ['cyber'], masque: false, raison: null, aPatcher: true, mots: { certfr: ['alerte'] } };
  if (type === 'avis') {
    const parc = chercher(neutraliser(normaliser(titre)), C.parc);
    return {
      themes: ['cyber'],
      masque: parc.length === 0,
      raison: parc.length ? null : 'Avis CERT-FR hors parc suivi',
      aPatcher: parc.length > 0 && estAPatcher(titre, resume),
      mots: parc.length ? { parc } : {},
    };
  }

  const texte = texteAnalyse(titre, categories);

  const mots = {};
  const themes = [];
  for (const t of C.themes) {
    const trouves = chercher(texte, t.compiles);
    if (trouves.length) {
      themes.push(t.id);
      mots[t.id] = trouves;
    }
  }
  const jeux = chercher(texte, C.jeux);
  const bonsPlans = chercher(texte, C.bonsPlans);
  const gadgets = chercher(texte, C.gadgets);
  const sponso = chercher(texte, C.sponso);
  if (jeux.length) mots.jeux = jeux;
  if (bonsPlans.length) mots.bonsPlans = bonsPlans;
  if (gadgets.length) mots.gadgets = gadgets;
  if (sponso.length) mots.sponso = sponso;

  const cyber = themes.includes('cyber');
  const materiel = themes.includes('materiel');

  let raison = null;
  if (sponso.length) raison = 'Article sponsorisé';
  else if (bonsPlans.length && !materiel) raison = 'Bon plan / promo (hors matériel utile)';
  else if (jeux.length && !cyber) raison = 'Jeu vidéo / émulation';
  else if (gadgets.length && !cyber) raison = 'Gadget / domotique';
  else if (!themes.length) raison = 'Aucun thème suivi';

  const masque = raison !== null;
  return { themes, masque, raison, aPatcher: !masque && cyber && estAPatcher(titre, resume), mots };
}

/** Le titre ou le résumé parle-t-il de CVE / zero-day / faille exploitée ou critique ? */
export function estAPatcher(titre = '', resume = '') {
  const t = neutraliser(normaliser(`${titre} | ${resume}`));
  if (chercher(t, C.patch).length) return true;
  return chercher(t, C.critique).length > 0 && chercher(t, C.contexte).length > 0;
}
