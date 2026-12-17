// Construction des flux RSS 2.0 fusionnés et filtrés.
import { THEMES } from './filtre.js';

/** Flux générés : nom du fichier -> sélection d'articles. */
export const FLUX_RSS = [
  { fichier: 'rss.xml', titre: 'Ma veille techno', garder: (a) => !a.masque },
  ...THEMES.map((t) => ({ fichier: `rss-${t.id}.xml`, titre: `Ma veille techno – ${t.label}`, garder: (a) => !a.masque && a.themes.includes(t.id) })),
  { fichier: 'rss-patch.xml', titre: 'Ma veille techno – À patcher', garder: (a) => !a.masque && a.aPatcher },
  { fichier: 'rss-kev.xml', titre: 'Ma veille techno – Failles exploitées (KEV)', garder: (a) => !a.masque && a.kev },
  { fichier: 'rss-tout.xml', titre: 'Ma veille techno (tout, masqués compris)', garder: () => true },
];

const xml = (s = '') =>
  String(s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '') // caractères interdits en XML
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export function construireRSS(articles, { selfUrl, siteUrl, titre }) {
  const items = articles
    .map((a) => {
      const description = [a.kev ? '[Exploitée – KEV] ' : '', a.aPatcher ? '[À patcher] ' : '', a.type === 'alerte' ? '[Alerte CERT-FR] ' : '', a.resume, a.cves.length ? ` (${a.cves.slice(0, 5).join(', ')}${a.cves.length > 5 ? ` +${a.cves.length - 5}` : ''})` : ''].join('');
      const categories = [...a.themes.map((t) => THEMES.find((x) => x.id === t)?.label ?? t), ...a.categories];
      return `    <item>
      <title>${xml(`[${a.source}] ${a.titre}`)}</title>
      <link>${xml(a.lien)}</link>
      <guid isPermaLink="true">${xml(a.lien)}</guid>
      ${a.date ? `<pubDate>${new Date(a.date).toUTCString()}</pubDate>` : ''}
      <description>${xml(description)}</description>
${categories.map((c) => `      <category>${xml(c)}</category>`).join('\n')}
    </item>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xml(titre)}</title>
    <link>${xml(siteUrl)}</link>
    <description>IT-Connect + Korben, filtrés : cyber, admin sys &amp; réseau, matériel utile.</description>
    <language>fr-fr</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
    <atom:link href="${xml(selfUrl)}" rel="self" type="application/rss+xml"/>
${items}
  </channel>
</rss>
`;
}
