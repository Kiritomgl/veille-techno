// GET /api/rss               -> flux RSS fusionné, articles gardés uniquement
// GET /api/rss?theme=cyber   -> un seul thème (cyber | admin | materiel | patch)
// GET /api/rss?tout=1        -> tout, y compris les articles masqués
import { recupererArticles } from '../lib/flux.js';
import { THEMES } from '../lib/filtre.js';

const THEMES_VALIDES = new Set([...THEMES.map((t) => t.id), 'patch']);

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
      const description = [a.aPatcher ? '[À patcher] ' : '', a.resume, a.cves.length ? ` (${a.cves.join(', ')})` : ''].join('');
      return `    <item>
      <title>${xml(`[${a.source}] ${a.titre}`)}</title>
      <link>${xml(a.lien)}</link>
      <guid isPermaLink="true">${xml(a.lien)}</guid>
      ${a.date ? `<pubDate>${new Date(a.date).toUTCString()}</pubDate>` : ''}
      <description>${xml(description)}</description>
${[...a.themes.map((t) => THEMES.find((x) => x.id === t)?.label ?? t), ...a.categories].map((c) => `      <category>${xml(c)}</category>`).join('\n')}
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

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const theme = url.searchParams.get('theme');
  const tout = url.searchParams.get('tout') === '1';

  if (theme && !THEMES_VALIDES.has(theme)) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    return res.end(`Thème inconnu. Valeurs possibles : ${[...THEMES_VALIDES].join(', ')}`);
  }

  try {
    const { articles, sources } = await recupererArticles();
    if (sources.every((s) => !s.ok)) throw new Error('Toutes les sources sont en panne');

    let liste = tout ? articles : articles.filter((a) => !a.masque);
    if (theme === 'patch') liste = liste.filter((a) => a.aPatcher);
    else if (theme) liste = liste.filter((a) => a.themes.includes(theme));

    // Hôte fourni par Vercel ; on le restreint à des caractères sûrs.
    const hote = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').replace(/[^a-z0-9.:-]/gi, '');
    const proto = req.headers['x-forwarded-proto'] === 'http' ? 'http' : hote.startsWith('localhost') ? 'http' : 'https';
    const siteUrl = `${proto}://${hote}/`;
    const nomTheme = theme === 'patch' ? 'À patcher' : THEMES.find((t) => t.id === theme)?.label;

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600');
    res.end(
      construireRSS(liste, {
        siteUrl,
        selfUrl: `${siteUrl}api/rss${url.search}`,
        titre: `Ma veille techno${nomTheme ? ` – ${nomTheme}` : ''}${tout ? ' (tout)' : ''}`,
      }),
    );
  } catch (err) {
    console.error(err);
    res.statusCode = 502;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end('Sources indisponibles, réessaie plus tard.');
  }
}
