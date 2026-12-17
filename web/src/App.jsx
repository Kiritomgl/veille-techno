// SÉCURITÉ : React échappe tout le texte qu'il affiche. On n'utilise JAMAIS
// dangerouslySetInnerHTML (l'équivalent React d'innerHTML), et les liens passent par urlSure().
import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { compter, filtrer, incidents, preparerDonnees } from './logique.js';
import { noterVisite, useAnimation, useLus, useTheme, visitePrecedente } from './stockage.js';
import Console from './composants/Console.jsx';
import Incidents from './composants/Incidents.jsx';
import Filtres from './composants/Filtres.jsx';
import Journal from './composants/Journal.jsx';
import Pied from './composants/Pied.jsx';

// Le fond 3D (three.js) est chargé À PART, après le journal : la page s'affiche
// tout de suite, même sur une connexion lente.
const Fond3D = lazy(() => import('./composants/Fond3D.jsx'));

/** WebGL disponible ? (désactivé si l'accélération matérielle est coupée ou le pilote trop vieux) */
function webglDisponible() {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}
const WEBGL = webglDisponible();

/** Garde-fou : si la 3D plante, on l'abandonne sans emporter le reste de la page. */
class GardeFou extends Component {
  state = { panne: false };
  static getDerivedStateFromError() { return { panne: true }; }
  componentDidCatch(err) { console.warn('3D désactivée :', err?.message); }
  render() { return this.state.panne ? null : this.props.children; }
}

const VIDE = { articles: [], sources: [], cves: {}, genereLe: null };

export default function App() {
  const [donnees, setDonnees] = useState(VIDE);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState('');
  const [filtres, setFiltres] = useState({ theme: 'tout', sources: new Set(), recherche: '', nonLus: false, masques: false });
  const { estLu, marquerLu } = useLus();
  const [theme, basculerTheme] = useTheme();
  const [animation, changerAnimation] = useAnimation();

  const charger = useCallback(async () => {
    setChargement(true);
    try {
      // Fichier statique régénéré toutes les 30 min par GitHub Actions.
      // « no-cache » : le navigateur revérifie auprès du serveur à chaque actualisation.
      const rep = await fetch('data/articles.json', { cache: 'no-cache', headers: { Accept: 'application/json' } });
      if (!rep.ok) throw new Error(`HTTP ${rep.status}`);
      setDonnees(preparerDonnees(await rep.json()));
      setErreur('');
      noterVisite();
    } catch (err) {
      setErreur(`Erreur de chargement (${err.message}). Réessaie avec Actualiser.`);
    } finally {
      setChargement(false);
    }
  }, []);

  useEffect(() => { charger(); }, [charger]);

  // Retour sur l'app (iPhone) : on force un nouveau rendu (« Aujourd'hui », « il y a X min »).
  const [, setTic] = useState(0);
  useEffect(() => {
    const auRetour = () => { if (!document.hidden) setTic((t) => t + 1); };
    document.addEventListener('visibilitychange', auRetour);
    return () => document.removeEventListener('visibilitychange', auRetour);
  }, []);

  const { articles } = donnees;
  const comptes = useMemo(() => compter(articles), [articles]);
  const liste = useMemo(() => filtrer(articles, filtres, estLu), [articles, filtres, estLu]);
  const ouverts = useMemo(() => incidents(articles, estLu), [articles, estLu]);
  const nouveaux = useMemo(
    () => (visitePrecedente ? articles.filter((a) => !a.masque && a.date && Date.parse(a.date) > visitePrecedente).length : null),
    [articles],
  );

  return (
    <>
      {WEBGL && (
        <GardeFou>
          <Suspense fallback={null}>
            <Fond3D kev={comptes.kev} ouverts={ouverts.length} theme={theme} animation={animation} />
          </Suspense>
        </GardeFou>
      )}
      <a className="evitement" href="#journal">Aller au journal</a>
      <Console
        donnees={donnees}
        comptes={comptes}
        nouveaux={nouveaux}
        ouverts={ouverts.length}
        chargement={chargement}
        erreur={erreur}
        onActualiser={charger}
        theme={theme}
        onTheme={basculerTheme}
        animation={WEBGL ? animation : null}
        onAnimation={changerAnimation}
      />
      <main id="journal">
        <Incidents liste={ouverts.slice(0, 3)} total={ouverts.length} cves={donnees.cves} onLu={marquerLu} />
        <Filtres
          filtres={filtres}
          setFiltres={setFiltres}
          comptes={comptes}
          sources={donnees.sources}
        />
        <Journal
          liste={liste}
          total={articles.length}
          cves={donnees.cves}
          estLu={estLu}
          onLu={marquerLu}
          masques={filtres.masques}
          visitePrecedente={visitePrecedente}
        />
      </main>
      <Pied genereLe={donnees.genereLe} sources={donnees.sources} />
    </>
  );
}
