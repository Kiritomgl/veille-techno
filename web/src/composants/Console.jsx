// En-tête « console de supervision » : fond 3D, gros compteurs, état des sources.
import { useEffect, useState } from 'react';
import { depuis, heure, jourCourt } from '../logique.js';
import { visitePrecedente } from '../stockage.js';

function Horloge() {
  const [t, setT] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setT(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const hms = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(t);
  return <time dateTime={t.toISOString()}>{hms}</time>;
}

function Compteur({ valeur, label, alerte = false, detail }) {
  return (
    <div className={`compteur${alerte ? ' alerte' : ''}`}>
      <dt>{label}</dt>
      <dd>
        <span className="compteur-valeur">{valeur ?? '—'}</span>
        {detail && <span className="compteur-detail">{detail}</span>}
      </dd>
    </div>
  );
}

const IconeActualiser = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" /></svg>
);
const IconeSoleil = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
);
const IconeLune = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" /></svg>
);

const LIBELLES_ANIMATION = {
  auto: ['AUTO', "Animation 3D : automatique (suit le réglage du système). Cliquer pour la forcer en pleine vitesse"],
  plein: ['PLEINE', 'Animation 3D : pleine vitesse. Cliquer pour la figer'],
  fige: ['FIGÉE', "Animation 3D : figée. Cliquer pour revenir en automatique"],
};
const IconeAnimation = ({ mode }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {mode === 'fige'
      ? <><path d="M9 6v12" /><path d="M15 6v12" /></>
      : <><circle cx="12" cy="12" r="3" /><path d="M12 3a9 9 0 0 1 9 9" /><path d="M12 21a9 9 0 0 1-9-9" /></>}
  </svg>
);

export default function Console({ donnees, comptes, nouveaux, ouverts, chargement, erreur, onActualiser, theme, onTheme, animation, onAnimation }) {
  const { sources, genereLe, articles } = donnees;
  const pret = articles.length > 0;
  const enLigne = sources.filter((s) => s.ok).length;
  const enPanne = sources.filter((s) => !s.ok).map((s) => s.nom);
  const partiel = sources.filter((s) => s.ok && s.erreurs?.length).map((s) => s.nom);
  const kev = pret ? comptes.kev : null;

  const avertissements = [
    enPanne.length ? `Hors ligne : ${enPanne.join(', ')}` : '',
    partiel.length ? `Partiel : ${partiel.join(', ')}` : '',
    sources.some((s) => s.nbRepris) ? 'articles repris de la dernière mise à jour réussie' : '',
  ].filter(Boolean);

  return (
    <header className="console">
      <div className="console-voile" aria-hidden="true" />

      <div className="console-barre">
        <span className="marque">VEILLE<span className="marque-slash">//</span>SOC</span>
        <span className={`live${chargement ? ' sync' : ''}`}>
          <i className="led" aria-hidden="true" />
          <span>{chargement ? 'SYNC' : 'LIVE'}</span>
          <Horloge />
        </span>
        <div className="console-actions">
          {animation && (
            <button type="button" className="bouton-anim" onClick={onAnimation}
              title={LIBELLES_ANIMATION[animation][1]} aria-label={LIBELLES_ANIMATION[animation][1]}>
              <IconeAnimation mode={animation} />
              <span>{LIBELLES_ANIMATION[animation][0]}</span>
            </button>
          )}
          <button type="button" className="bouton-icone" onClick={onTheme}
            aria-label={theme === 'sombre' ? 'Passer en thème clair' : 'Passer en thème sombre'}>
            {theme === 'sombre' ? <IconeSoleil /> : <IconeLune />}
          </button>
          <button type="button" className="bouton-icone actualiser" onClick={onActualiser}
            disabled={chargement} aria-busy={chargement} aria-label="Actualiser">
            <IconeActualiser />
          </button>
        </div>
      </div>

      <div className="console-corps">
        <p className="surtitre">Supervision<span className="surtitre-suite"> · cyber / sys / réseau</span></p>
        <h1 className={`titre-geant${kev ? ' chaud' : ''}`}>
          <span className="titre-chiffre">{kev ?? '—'}</span>
          <span className="titre-texte">
            {kev === 1 ? 'faille exploitée' : 'failles exploitées'}<br />en circulation
          </span>
        </h1>

        <dl className="compteurs">
          <Compteur label="À patcher" valeur={pret ? comptes.patch : null} alerte={comptes.patch > 0}
            detail={ouverts ? `${ouverts} non lue${ouverts > 1 ? 's' : ''} / 7 j` : null} />
          <Compteur label="Nouveaux" valeur={nouveaux ?? (pret ? comptes.tout : null)}
            detail={detailNouveaux(nouveaux)} />
          <Compteur label="Articles" valeur={pret ? comptes.tout : null} detail={pret ? `${comptes.masques} filtrés` : null} />
          <Compteur label="Sources" valeur={sources.length ? `${enLigne}/${sources.length}` : null} alerte={enPanne.length > 0}
            detail={enPanne.length ? 'dégradé' : sources.length ? 'nominal' : null} />
        </dl>

        <p className="console-statut" aria-live="polite">
          {erreur || (pret
            ? `Dernière collecte ${genereLe ? depuis(genereLe) : '—'} · IT-Connect, Korben, CERT-FR`
            : 'Connexion aux sources…')}
        </p>
        {avertissements.length > 0 && <p className="console-alerte">{avertissements.join(' · ')}</p>}
      </div>
    </header>
  );
}

function detailNouveaux(nouveaux) {
  if (nouveaux == null || !visitePrecedente) return 'première visite';
  const d = new Date(visitePrecedente);
  return `depuis le ${jourCourt(d)} ${heure(d)}`;
}
