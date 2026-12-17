// Les 3 failles « À patcher » non lues de la semaine, présentées comme des incidents ouverts.
import { cvesTriees, jourCourt, urlSure } from '../logique.js';

export default function Incidents({ liste, total, cves, onLu }) {
  if (!liste.length) return null;
  return (
    <section className="incidents" aria-labelledby="incidents-titre">
      <header className="incidents-entete">
        <h2 id="incidents-titre"><span className="triangle" aria-hidden="true" />Incidents ouverts</h2>
        <span className="incidents-total">{total > liste.length ? `${liste.length}/${total}` : total} · 7 j</span>
      </header>
      <ol className="incidents-liste">
        {liste.map((a, i) => {
          const top = cvesTriees(a, cves)[0];
          return (
            <li key={a.lien}>
              <span className="incident-num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
              <a href={urlSure(a.lien) ?? undefined} target="_blank" rel="noopener noreferrer" onClick={() => onLu([a.lien])}>
                <span className="incident-titre">{a.titre}</span>
                <span className="incident-meta">
                  {a.source}
                  {a.date && ` · ${jourCourt(new Date(a.date))}`}
                  {top && ` · ${top.id}`}
                  {top?.cvss != null && ` · CVSS ${top.cvss.toFixed(1)}`}
                  {top?.kev && ' · KEV'}
                </span>
              </a>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
