// Le journal : articles groupés par jour, présentés comme les lignes d'un log.
import { memo, useState } from 'react';
import { aUneHeure, classeSeverite, cvesTriees, grouperParJour, heure, jourCourt, LABELS, pluriel, urlSure } from '../logique.js';

function Vignette({ src }) {
  const [ok, setOk] = useState(true);
  const url = src && urlSure(src, true);
  if (!url || !ok) return null;
  return <img className="vignette" src={url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setOk(false)} />;
}

function titreCVE(c) {
  return [
    c.cvss != null ? `CVSS ${c.cvss}${c.severite ? ` (${c.severite})` : ''}` : 'CVSS inconnu',
    c.epss != null ? `EPSS ${(c.epss * 100).toFixed(1)} %` : '',
    c.kev ? `KEV depuis le ${c.kevAjout}` : '',
  ].filter(Boolean).join(' · ');
}

const Entree = memo(function Entree({ a, cves, lu, nouveau, onLu }) {
  const liste = cvesTriees(a, cves);
  const kev = a.kev === true || liste.some((c) => c.kev);
  const rancon = liste.some((c) => c.kev && c.kevRancon);
  const epssMax = Math.max(0, ...liste.map((c) => c.epss ?? 0));
  const motsMasque = Object.values(a.mots ?? {}).flat().slice(0, 6);
  const niveau = kev ? 'kev' : a.aPatcher ? 'patch' : '';

  return (
    <article className={`entree${lu ? ' lu' : ''}${niveau ? ` niveau-${niveau}` : ''}`}>
      <div className="entree-heure" aria-hidden={!aUneHeure(a.date)}>
        {aUneHeure(a.date) ? <time dateTime={a.date}>{heure(new Date(a.date))}</time> : <span>--:--</span>}
      </div>
      <div className="entree-corps">
        <p className="entree-meta">
          <span className="entree-source">{a.source}</span>
          {a.type === 'alerte' && <span className="drapeau alerte">Alerte CERT-FR</span>}
          {a.type === 'avis' && <span className="drapeau">Avis CERT-FR</span>}
          {nouveau && !lu && <span className="nouveau">Nouveau</span>}
        </p>
        <h3 className="entree-titre">
          <a href={urlSure(a.lien) ?? undefined} target="_blank" rel="noopener noreferrer" onClick={() => onLu([a.lien])}>{a.titre}</a>
        </h3>
        {a.resume && <p className="entree-resume">{a.resume}</p>}
        <ul className="tags" aria-label="Étiquettes">
          {kev && (
            <li className="tag tag-kev" title="Au catalogue KEV de la CISA : faille réellement exploitée par des attaquants">
              Exploitée · KEV{rancon && ' · rançongiciels'}
            </li>
          )}
          {a.aPatcher && !kev && <li className="tag tag-patch">À patcher</li>}
          {epssMax >= 0.1 && (
            <li className="tag tag-epss" title="EPSS : probabilité d'exploitation dans les 30 jours">EPSS {Math.round(epssMax * 100)} %</li>
          )}
          {a.themes.map((t) => <li key={t} className="tag tag-theme">{LABELS[t] ?? t}</li>)}
          {liste.slice(0, 3).map((c) => (
            <li key={c.id}>
              <a className={`tag tag-cve ${classeSeverite(c.cvss)}`} title={titreCVE(c)} target="_blank" rel="noopener noreferrer"
                href={`https://www.cve.org/CVERecord?id=${encodeURIComponent(c.id)}`}>
                <span>{c.id}</span>{c.cvss != null && <b>{c.cvss.toFixed(1)}</b>}
              </a>
            </li>
          ))}
          {liste.length > 3 && <li className="tag tag-plus">+{liste.length - 3} CVE</li>}
        </ul>
        {a.masque && (
          <p className="entree-raison">Masqué : {a.raison}{motsMasque.length > 0 && ` (mots : ${motsMasque.join(', ')})`}</p>
        )}
      </div>
      <Vignette src={a.image} />
    </article>
  );
});

export default function Journal({ liste, total, cves, estLu, onLu, masques, visitePrecedente }) {
  const nonLus = liste.filter((a) => !estLu(a));
  const toutLu = () => {
    if (!nonLus.length) return;
    if (!confirm(`Marquer ${pluriel(nonLus.length, 'article')} comme ${nonLus.length > 1 ? 'lus' : 'lu'} ?`)) return;
    onLu(nonLus.map((a) => a.lien));
  };

  return (
    <section className="journal" aria-label="Journal des articles">
      <div className="journal-barre">
        <span>{pluriel(liste.length, 'entrée')}{masques ? ' masquée' + (liste.length > 1 ? 's' : '') : ''}</span>
        {!masques && nonLus.length > 0 && (
          <button type="button" className="lien-bouton" onClick={toutLu}>Tout marquer lu</button>
        )}
      </div>

      {!liste.length && total > 0 && <p className="vide">Aucune entrée pour ces filtres.</p>}

      {grouperParJour(liste).map((g) => (
        <section key={g.jour} className="jour" aria-label={g.jour}>
          <h2 className="jour-titre">
            <span>{g.jour}</span>
            {g.date && g.jour.length < 12 && <span className="jour-date">{jourCourt(g.date)}</span>}
            <span className="jour-ligne" aria-hidden="true" />
            <span className="jour-nb">{String(g.articles.length).padStart(2, '0')}</span>
          </h2>
          {g.articles.map((a) => (
            <Entree key={a.lien} a={a} cves={cves} lu={estLu(a)} onLu={onLu}
              nouveau={Boolean(visitePrecedente && a.date && Date.parse(a.date) > visitePrecedente)} />
          ))}
        </section>
      ))}
    </section>
  );
}
