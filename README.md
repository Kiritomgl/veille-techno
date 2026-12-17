# Ma veille techno

Veille **cybersécurité** et **admin sys & réseau** (BTS SIO SISR) : agrège IT-Connect et Korben, filtre le bruit (jeux, promos, gadgets, sponso) et met en avant les failles **à patcher**.

🌐 **En ligne :** https://veille-techno-two.vercel.app · RSS : [/api/rss](https://veille-techno-two.vercel.app/api/rss) · [/api/rss?theme=cyber](https://veille-techno-two.vercel.app/api/rss?theme=cyber)

Déploiement : chaque `git push` sur `main` redéploie automatiquement le site sur Vercel.

## Structure

```
api/articles.js     Fonction Vercel : JSON de tous les articles (cache CDN 10 min)
api/rss.js          Flux RSS fusionné : /api/rss, ?theme=cyber|admin|materiel|patch, ?tout=1
lib/flux.js         Téléchargement + lecture des flux (fast-xml-parser), nettoyage, doublons
lib/filtre.js       ⭐ LE FILTRE : listes de mots-clés à modifier ici
public/             Le site (index.html, style.css, app.js, manifest, icônes)
test/               Tests (npm test)
scripts/            Serveur local (npm run dev) et aperçu console (npm run apercu)
vercel.json         En-têtes de sécurité (CSP, nosniff…)
```

## Commandes

| Commande | Rôle |
|---|---|
| `npm install` | Installe la dépendance (fast-xml-parser) |
| `npm test` | Lance les tests du filtre et du lecteur de flux |
| `npm run apercu` | Affiche dans le terminal ce qui est gardé / masqué sur les vrais flux |
| `npm run dev` | Site complet sur http://localhost:3000 |

## Modifier le filtre

Tout est dans `lib/filtre.js` :
- `THEMES` : mots-clés de chaque thème (Cyber, Admin sys & réseau, Matériel utile) ;
- `JEUX`, `BONS_PLANS`, `GADGETS`, `SPONSO` : ce qui est masqué ;
- `FAUX_POSITIFS` et `RUBRIQUES_NEUTRALISEES` : les pièges à éviter ;
- `PATCH_*` : ce qui déclenche « À patcher ».

Accents et majuscules sont ignorés. Un mot de 4 lettres ou moins est cherché en **mot entier** (`nas` ≠ `nasa`). Après une modification, lance `npm test`, puis vérifie dans la page avec le filtre « Articles masqués » (chaque article masqué indique sa raison et les mots trouvés).

## Sécurité

- Le contenu des flux n'est jamais inséré avec `innerHTML` : uniquement `textContent` / `createElement`.
- Les liens sont validés (http/https seulement), les `utm_*` retirés ; les images doivent être en https.
- CSP stricte (`script-src 'self'`), `nosniff`, images chargées sans referrer.
