// Onglets de thème, sources, options et recherche.
import { THEMES } from '../logique.js';

function Puce({ actif, onClick, alerte, nb, children }) {
  return (
    <button type="button" className={`puce${alerte ? ' alerte' : ''}`} aria-pressed={actif} onClick={onClick}>
      <span>{children}</span>
      {nb != null && <span className="puce-nb">{nb}</span>}
    </button>
  );
}

export default function Filtres({ filtres, setFiltres, comptes, sources }) {
  const maj = (champ, valeur) => setFiltres((f) => ({ ...f, [champ]: valeur }));
  const basculerSource = (nom) => setFiltres((f) => {
    const s = new Set(f.sources);
    s.has(nom) ? s.delete(nom) : s.add(nom);
    return { ...f, sources: s };
  });

  return (
    <nav className="filtres" aria-label="Filtres">
      <div className="defile onglets" role="group" aria-label="Thèmes">
        {THEMES.map((t) => (
          <Puce key={t.id} actif={filtres.theme === t.id} alerte={t.alerte} nb={comptes[t.id]}
            onClick={() => maj('theme', t.id)}>{t.label}</Puce>
        ))}
      </div>
      <div className="defile options" role="group" aria-label="Sources et options">
        {sources.map((s) => (
          <Puce key={s.nom} actif={filtres.sources.has(s.nom)} onClick={() => basculerSource(s.nom)}>{s.nom}</Puce>
        ))}
        <span className="separateur" aria-hidden="true" />
        <Puce actif={filtres.nonLus} onClick={() => maj('nonLus', !filtres.nonLus)}>Non lus</Puce>
        <Puce actif={filtres.masques} nb={comptes.masques} onClick={() => maj('masques', !filtres.masques)}>Masqués</Puce>
      </div>
      <label className="recherche">
        <span className="recherche-invite" aria-hidden="true">›</span>
        <input type="search" value={filtres.recherche} onChange={(e) => maj('recherche', e.target.value)}
          placeholder="grep titre, résumé, CVE…" autoComplete="off" spellCheck="false" enterKeyHint="search"
          aria-label="Rechercher" />
      </label>
    </nav>
  );
}
