// Pied de page : fin du flux, abonnements RSS et provenance des données.
import { depuis } from '../logique.js';

const FLUX = [
  ['rss.xml', 'Tout ce qui est gardé'],
  ['rss-patch.xml', 'À patcher'],
  ['rss-kev.xml', 'Failles exploitées (KEV)'],
  ['rss-cyber.xml', 'Cyber'],
  ['rss-admin.xml', 'Admin sys & réseau'],
  ['rss-materiel.xml', 'Matériel'],
];

export default function Pied({ genereLe, sources }) {
  return (
    <footer className="pied">
      <p className="pied-fin" aria-hidden="true">EOF</p>
      <div className="pied-grille">
        <section>
          <h2>S'abonner</h2>
          <ul className="pied-flux">
            {FLUX.map(([f, nom]) => (
              <li key={f}><a href={f}><span className="pied-fichier">{f}</span><span>{nom}</span></a></li>
            ))}
          </ul>
        </section>
        <section>
          <h2>Provenance</h2>
          <ul className="pied-sources">
            {sources.map((s) => (
              <li key={s.nom}><i className={`led${s.ok ? '' : ' hs'}`} aria-hidden="true" />{s.nom}<span>{s.ok ? 'OK' : 'HS'}</span></li>
            ))}
          </ul>
          <p>Failles enrichies avec le catalogue KEV (CISA), le score EPSS (FIRST) et le CVSS (CVE.org).
            Collecte automatique toutes les 30 min par GitHub Actions{genereLe ? ` · dernière ${depuis(genereLe)}` : ''}.</p>
        </section>
      </div>
    </footer>
  );
}
