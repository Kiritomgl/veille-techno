# Ma veille techno

Veille **cybersécurité** et **admin sys & réseau** (BTS SIO SISR) : agrège IT-Connect et Korben, filtre le bruit (jeux, promos, gadgets, sponso) et met en avant les failles **à patcher**.

🌐 **En ligne :** https://kiritomgl.github.io/veille-techno/

📡 **Flux RSS :** [tout ce qui est gardé](https://kiritomgl.github.io/veille-techno/rss.xml) · [cyber](https://kiritomgl.github.io/veille-techno/rss-cyber.xml) · [admin sys & réseau](https://kiritomgl.github.io/veille-techno/rss-admin.xml) · [matériel utile](https://kiritomgl.github.io/veille-techno/rss-materiel.xml) · [à patcher](https://kiritomgl.github.io/veille-techno/rss-patch.xml) · [tout, masqués compris](https://kiritomgl.github.io/veille-techno/rss-tout.xml)

## Fonctionnement

```
GitHub Actions (toutes les 30 min, et à chaque push sur main)
  └─ npm test                 tests du filtre
  └─ scripts/generer.js       télécharge les flux, filtre, écrit :
        public/data/articles.json
        public/rss*.xml
  └─ publication sur GitHub Pages (dossier public/)
```

Le site est **100 % statique** : aucun code ne s'exécute quand on le visite.
- Si **une** source est en panne, ses articles de la version précédente sont conservés.
- Si **toutes** les sources sont en panne, le workflow échoue et l'ancienne version reste en ligne.

## Structure

```
.github/workflows/veille.yml   Le workflow (génération + publication)
lib/filtre.js                  ⭐ LE FILTRE : listes de mots-clés à modifier ici
lib/flux.js                    Téléchargement + lecture des flux (fast-xml-parser), nettoyage, doublons
lib/rss.js                     Construction des flux RSS
scripts/generer.js             Génère public/data/articles.json et public/rss*.xml
public/                        Le site (index.html, style.css, app.js, manifest, icônes)
test/                          Tests (npm test)
```

## Commandes

| Commande | Rôle |
|---|---|
| `npm install` | Installe la dépendance (fast-xml-parser) |
| `npm test` | Lance les tests du filtre et du lecteur de flux |
| `npm run apercu` | Affiche dans le terminal ce qui est gardé / masqué sur les vrais flux |
| `npm run dev` | Génère les données puis sert le site sur http://localhost:3000 |

Pour forcer une mise à jour : onglet **Actions** → **Veille** → **Run workflow**.

## Modifier le filtre

Tout est dans `lib/filtre.js` :
- `THEMES` : mots-clés de chaque thème (Cyber, Admin sys & réseau, Matériel utile) ;
- `JEUX`, `BONS_PLANS`, `GADGETS`, `SPONSO` : ce qui est masqué ;
- `FAUX_POSITIFS` et `RUBRIQUES_NEUTRALISEES` : les pièges à éviter ;
- `PATCH_*` : ce qui déclenche « À patcher ».

Accents et majuscules sont ignorés, espaces et tirets sont équivalents (`jeux video` = `jeux-video`). Un mot de 4 lettres ou moins est cherché en **mot entier** (`nas` ≠ `nasa`). Après une modification : `npm test`, puis `git push` (le site est republié automatiquement). Vérifie le résultat avec le filtre « Articles masqués » : chaque article masqué indique sa raison et les mots trouvés.

## Sécurité

- Site statique : pas de serveur à attaquer, pas de secret à protéger.
- Workflow en moindre privilège (lecture seule par défaut, droit de publication limité au job de publication), actions épinglées par SHA.
- Le contenu des flux n'est jamais inséré avec `innerHTML` : uniquement `textContent` / `createElement`.
- Liens validés (http/https seulement), `utm_*` retirés ; images en https uniquement.
- CSP stricte (`script-src 'self'`) en balise `<meta>` (GitHub Pages ne permet pas d'en-têtes HTTP personnalisés).

> ⚠️ Sur un dépôt public, GitHub **désactive les workflows planifiés après 60 jours sans activité** sur le dépôt (aucun commit). GitHub envoie un e-mail avant ; il suffit alors de cliquer sur « Enable workflow » dans l'onglet Actions, ou de faire un commit.
