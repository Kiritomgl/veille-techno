# Ma veille techno

Veille **cybersécurité** et **admin sys & réseau** (BTS SIO SISR) : agrège IT-Connect, Korben et le **CERT-FR**, filtre le bruit (jeux, promos, gadgets, sponso) et met en avant les failles **à patcher**, enrichies avec les données officielles **CVSS**, **KEV** (CISA) et **EPSS** (FIRST).

🌐 **En ligne :** https://kiritomgl.github.io/veille-techno/

📡 **Flux RSS :** [tout ce qui est gardé](https://kiritomgl.github.io/veille-techno/rss.xml) · [cyber](https://kiritomgl.github.io/veille-techno/rss-cyber.xml) · [admin sys & réseau](https://kiritomgl.github.io/veille-techno/rss-admin.xml) · [matériel utile](https://kiritomgl.github.io/veille-techno/rss-materiel.xml) · [à patcher](https://kiritomgl.github.io/veille-techno/rss-patch.xml) · [failles exploitées (KEV)](https://kiritomgl.github.io/veille-techno/rss-kev.xml) · [tout, masqués compris](https://kiritomgl.github.io/veille-techno/rss-tout.xml)

## Fonctionnement

```
GitHub Actions (toutes les 30 min, et à chaque push sur main)
  └─ npm test                 tests (filtre, flux, CVE, logique de la page)
  └─ scripts/generer.js       télécharge les flux (IT-Connect, Korben, CERT-FR), filtre,
                              enrichit les CVE (KEV, EPSS, CVSS) et écrit :
        public/data/articles.json   données de la page
        public/data/cves.json       cache des CVE (relu à la génération suivante)
        public/rss*.xml
  └─ npm run build            Vite compile l'interface React dans dist/ (+ copie de public/)
  └─ publication sur GitHub Pages (dossier dist/)
```

Le site est **100 % statique** : aucun code ne s'exécute côté serveur quand on le visite.
- Si **une** source est en panne, ses articles de la version précédente sont conservés.
- Si **toutes** les sources sont en panne, le workflow échoue et l'ancienne version reste en ligne.

## Structure

```
.github/workflows/veille.yml   Le workflow (génération + publication)
lib/filtre.js                  ⭐ LE FILTRE : listes de mots-clés à modifier ici
lib/flux.js                    Téléchargement + lecture des flux (fast-xml-parser), nettoyage, doublons
lib/cve.js                     Enrichissement des CVE : KEV (CISA), EPSS (FIRST), CVSS (programme CVE)
lib/veille.js                  Enchaîne toutes les étapes
lib/rss.js                     Construction des flux RSS
scripts/generer.js             Génère public/data/articles.json et public/rss*.xml
web/index.html                 Page d'entrée (la CSP y est ajoutée à la compilation)
web/src/App.jsx                Application React : chargement, filtres, articles lus
web/src/logique.js             Logique pure de la page (filtres, tri des CVE, dates) – testée
web/src/composants/            Console (en-tête), Scene3D, Incidents, Filtres, Journal, Pied
web/src/style.css              Design « poste de supervision » (thèmes sombre et clair)
public/                        Fichiers recopiés tels quels : icônes, manifest, theme.js, données, RSS
vite.config.js                 Compilation (Vite) + politique de sécurité du contenu (CSP)
test/                          Tests (npm test)
```

## Design

Direction « poste de supervision » (SOC) : fond noir vert, vert acide pour le signal « en direct », **orange réservé au danger** (failles exploitées, à patcher). Typographies IBM Plex Sans Condensed (titres) et IBM Plex Mono (données), hébergées sur le site.

Une scène 3D **fixe derrière la page** (fichier séparé, chargé après le journal), une vue « depuis l'espace » :
- **la Terre** (textures NASA) dessinée par un shader maison : face jour, face nuit avec les lumières des villes, reflet du soleil sur les océans, relief, nuages qui dérivent et fin liseré d'atmosphère ;
- **des arcs d'attaque** entre grandes villes, avec un impact à l'arrivée : plus il y a de failles KEV, plus il y en a et plus ils sont orange ;
- **un satellite réaliste** (isolant doré, panneaux solaires, matériaux métalliques avec reflets) par faille « à patcher » non lue de la semaine ;
- un **champ d'étoiles** (tailles et couleurs variées, scintillement) et la **Lune** au loin, en parallaxe ;
- **bloom** sur ordinateur en thème sombre uniquement, **qualité adaptative** (la scène baisse d'elle-même sa résolution si la machine ne suit pas) ;
- bouton **AUTO / PLEINE / FIGÉE** pour l'animation.

Lisibilité : les articles sont sur un **panneau opaque** (rien ne bouge derrière le texte), en IBM Plex Sans, résumés contrastés, lignes limitées à ~70 caractères.

Netteté : rendu à la résolution réelle de l'écran (jusqu'à 2× sur écran Retina/HiDPI), anticrénelage MSAA 4×, textures 4K sur ordinateur (2K sur téléphone) avec filtrage anisotrope, arcs en vrais tubes 3D, nuages enrichis d'un détail calculé au pixel près. La qualité adaptative sacrifie le bloom avant la résolution.

Crédits : textures issues des dépôts three-globe et three.js (MIT), images d'origine NASA (domaine public) — voir `public/textures/CREDITS.txt`.

Fluidité et batterie : la 3D ne s'arrête que si l'app passe en arrière-plan ; elle est figée si l'iPhone a activé « Réduire les animations ». Pas de flou d'arrière-plan (`backdrop-filter`) au-dessus de la 3D : il serait recalculé à chaque image. Thème sombre par défaut, bouton soleil/lune pour le clair (mémorisé).

## Commandes

| Commande | Rôle |
|---|---|
| `npm install` | Installe les dépendances |
| `npm test` | Lance tous les tests |
| `npm run apercu` | Affiche dans le terminal ce qui est gardé / masqué sur les vrais flux |
| `npm run generer` | Télécharge les flux et écrit les données dans `public/` |
| `npm run dev` | Sert l'interface avec rechargement à chaud (http://localhost:5173) |
| `npm run build` puis `npm run voir` | Compile la version publiée dans `dist/` et la sert en local |

Pour forcer une mise à jour : onglet **Actions** → **Veille** → **Run workflow**.

## Modifier le filtre

Tout est dans `lib/filtre.js` :
- `THEMES` : mots-clés de chaque thème (Cyber, Admin sys & réseau, Matériel utile) ;
- `JEUX`, `BONS_PLANS`, `GADGETS`, `SPONSO` : ce qui est masqué ;
- `FAUX_POSITIFS` et `RUBRIQUES_NEUTRALISEES` : les pièges à éviter ;
- `PATCH_*` : ce qui déclenche « À patcher » ;
- `PARC` : les produits que tu suis ; un **avis** CERT-FR n'est gardé que s'il en cite un (les **alertes** sont toujours gardées).

Accents et majuscules sont ignorés, espaces et tirets sont équivalents (`jeux video` = `jeux-video`). Un mot de 4 lettres ou moins est cherché en **mot entier** (`nas` ≠ `nasa`). Après une modification : `npm test`, puis `git push` (le site est republié automatiquement). Vérifie le résultat avec le filtre « Articles masqués » : chaque article masqué indique sa raison et les mots trouvés.

## Enrichissement des CVE

| Donnée | Source | Ce qu'elle dit | Rafraîchie |
|---|---|---|---|
| **KEV** | CISA (catalogue *Known Exploited Vulnerabilities*) | La faille est **réellement exploitée** par des attaquants (et parfois par des rançongiciels) | à chaque génération |
| **EPSS** | FIRST | Probabilité d'exploitation dans les 30 jours (0 à 100 %) | 1 fois par jour |
| **CVSS** | Programme CVE (éditeur, ou enrichissement CISA « Vulnrichment ») | Gravité de 0 à 10 | tous les 7 jours |

Règles « À patcher » : alerte CERT-FR, CVE au catalogue KEV, CVSS ≥ 9 (articles de presse) ou faille décrite comme exploitée / critique / zero-day. Un avis CERT-FR hors parc reste affiché si une de ses CVE est au catalogue KEV.

## Sécurité

- Site statique : pas de serveur à attaquer, pas de secret à protéger.
- Workflow en moindre privilège (lecture seule par défaut, droit de publication limité au job de publication), actions épinglées par SHA.
- **Dependabot** propose chaque lundi les mises à jour de npm et des actions (SHA compris) ; chaque proposition est testée par le workflow, sans jamais être publiée.
- Anti-SSRF : l'adresse JSON d'une publication CERT-FR est reconstruite à partir de sa seule référence, jamais reprise telle quelle du flux.
- Le contenu des flux n'est jamais inséré comme du HTML : React échappe tout le texte, `dangerouslySetInnerHTML` (l'équivalent d'`innerHTML`) n'est jamais utilisé, et chaque lien passe par `urlSure()` (http/https uniquement).
- CSP stricte : scripts, styles et polices viennent uniquement du site (aucun CDN) ; la 3D n'utilise que l'éclairage calculé (`lightType="3d"`), sans télécharger d'images HDR externes.
- Liens validés (http/https seulement), `utm_*` retirés ; images en https uniquement.
- CSP stricte (`script-src 'self'`) en balise `<meta>` (GitHub Pages ne permet pas d'en-têtes HTTP personnalisés).

> ⚠️ Sur un dépôt public, GitHub **désactive les workflows planifiés après 60 jours sans activité** sur le dépôt (aucun commit). GitHub envoie un e-mail avant ; il suffit alors de cliquer sur « Enable workflow » dans l'onglet Actions, ou de faire un commit.
