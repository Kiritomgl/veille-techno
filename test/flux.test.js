import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lireFlux, nettoyerLien, resumer, extraireCVE, recupererArticles, fusionnerAvecPrecedent, urlJsonCERTFR, completerCVECERTFR } from '../lib/flux.js';
import { construireRSS, FLUX_RSS } from '../lib/rss.js';

const FLUX = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel><title>Test</title>
  <item>
    <title>Faille critique dans Fortinet : CVE-2025-24472 exploitée</title>
    <link>https://www.it-connect.fr/faille-fortinet/?utm_source=rss&amp;utm_medium=rss&amp;id=4</link>
    <pubDate>Tue, 16 Dec 2025 08:00:00 +0000</pubDate>
    <category><![CDATA[Cybersécurité]]></category>
    <category><![CDATA[Cybersécurité]]></category>
    <description><![CDATA[<p>Une faille&nbsp;importante &#8211; la cve-2025-24472 <script>alert(1)</script>…</p><p>L’article Faille est apparu en premier sur IT-Connect.</p>]]></description>
    <content:encoded><![CDATA[<img src="http://insecure.example/a.jpg"><img src="https://cdn.example/b.webp?x=1&amp;y=2">]]></content:encoded>
  </item>
  <item>
    <title>Article sans lien valide</title>
    <link>javascript:alert(1)</link>
  </item>
</channel></rss>`;

test('lecture d’un flux : champs, nettoyage, image https, CVE', () => {
  const [a, ...reste] = lireFlux(FLUX, 'IT-Connect');
  assert.equal(reste.length, 0, 'le lien javascript: est rejeté');
  assert.equal(a.lien, 'https://www.it-connect.fr/faille-fortinet/?id=4');
  assert.equal(a.date, '2025-12-16T08:00:00.000Z');
  assert.deepEqual(a.categories, ['Cybersécurité']);
  assert.equal(a.image, 'https://cdn.example/b.webp?x=1&y=2');
  assert.deepEqual(a.cves, ['CVE-2025-24472']);
  assert.equal(a.resume, 'Une faille importante – la cve-2025-24472 …');
  assert.equal(a.aPatcher, true);
});

test('nettoyerLien retire utm_* et refuse les schémas dangereux', () => {
  assert.equal(nettoyerLien('https://korben.info/x.html?utm_source=a&utm_campaign=b'), 'https://korben.info/x.html');
  assert.equal(nettoyerLien('data:text/html,coucou'), null);
});

test('résumé : 260 caractères max', () => {
  const r = resumer('<p>' + 'mot '.repeat(200) + '</p>');
  assert.ok(r.length <= 260);
  assert.ok(r.endsWith('…'));
});

test('extraireCVE déduplique et met en majuscules', () => {
  assert.deepEqual(extraireCVE('cve-2024-3094 et CVE-2024-3094', 'CVE-2023-1234567'), ['CVE-2024-3094', 'CVE-2023-1234567']);
});

test('une source en panne n’empêche pas les autres + doublons page 1/2 supprimés', async () => {
  const fetchOrigine = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('panne')) throw new Error('ECONNREFUSED');
    return new Response(FLUX, { status: 200 });
  };
  try {
    const r = await recupererArticles([
      { id: 'a', nom: 'A', urls: ['https://a/feed', 'https://a/feed?paged=2'] },
      { id: 'b', nom: 'B', urls: ['https://panne/feed'] },
    ], { ageMaxJours: Infinity });
    assert.equal(r.articles.length, 1, 'doublon supprimé');
    assert.equal(r.sources.find((s) => s.id === 'a').ok, true);
    assert.equal(r.sources.find((s) => s.id === 'b').ok, false);
  } finally {
    globalThis.fetch = fetchOrigine;
  }
});

test('flux RSS fusionné : XML échappé', () => {
  const [a] = lireFlux(FLUX, 'IT-Connect');
  const x = construireRSS([{ ...a, titre: 'A <b> & "c"' }], { selfUrl: 'https://x/api/rss', siteUrl: 'https://x/', titre: 'T' });
  assert.match(x, /<title>\[IT-Connect\] A &lt;b&gt; &amp; &quot;c&quot;<\/title>/);
  assert.ok(!x.includes('<script>'));
});

test('source en panne : ses articles de la version précédente sont repris et ré-analysés', () => {
  const actuel = {
    sources: [{ id: 'a', nom: 'A', ok: true, nb: 1, erreurs: [] }, { id: 'b', nom: 'B', ok: false, nb: 0, erreurs: ['HTTP 500'] }],
    articles: [{ titre: 'Faille Proxmox', lien: 'https://a/1', date: '2026-12-17T10:00:00Z', source: 'A', categories: [], resume: '', cves: [], themes: ['cyber'], masque: false }],
  };
  const precedent = {
    articles: [
      { titre: 'Nouvelle version de Proxmox', lien: 'https://b/1', date: '2026-12-17T09:00:00Z', source: 'B', categories: [], resume: '', cves: [], themes: [], masque: true },
      { titre: 'Doublon', lien: 'https://a/1', date: '2026-12-17T10:00:00Z', source: 'A', categories: [], resume: '', cves: [] },
      { titre: 'Lien piégé', lien: 'javascript:alert(1)', source: 'B', categories: [], resume: '', cves: [] },
    ],
  };
  const r = fusionnerAvecPrecedent(actuel, precedent);
  assert.deepEqual(r.articles.map((a) => a.lien), ['https://a/1', 'https://b/1']);
  assert.equal(r.articles[1].masque, false, 'ré-analysé avec le filtre actuel');
  assert.equal(r.sources[1].nbRepris, 1);
  assert.equal(fusionnerAvecPrecedent(actuel, null), actuel, 'sans version précédente : inchangé');
});

test('flux RSS générés : un par thème + patch + tout', () => {
  assert.deepEqual(FLUX_RSS.map((f) => f.fichier), ['rss.xml', 'rss-cyber.xml', 'rss-admin.xml', 'rss-materiel.xml', 'rss-patch.xml', 'rss-kev.xml', 'rss-tout.xml']);
});

// --- CERT-FR ---------------------------------------------------------------
test('urlJsonCERTFR : reconstruit l’adresse JSON, refuse tout autre serveur (anti-SSRF)', () => {
  assert.equal(urlJsonCERTFR('https://www.cert.cyber.gouv.fr/avis/CERTFR-2026-AVI-1569/'), 'https://cert.cyber.gouv.fr/avis/CERTFR-2026-AVI-1569/json/');
  assert.equal(urlJsonCERTFR('https://www.cert.ssi.gouv.fr/alerte/CERTFR-2025-ALE-001/'), 'https://cert.cyber.gouv.fr/alerte/CERTFR-2025-ALE-001/json/');
  assert.equal(urlJsonCERTFR('https://cert.cyber.gouv.fr.attaquant.com/avis/CERTFR-2026-AVI-1/'), null);
  assert.equal(urlJsonCERTFR('https://www.cert.cyber.gouv.fr/avis/../../admin/'), null);
  assert.equal(urlJsonCERTFR('http://www.cert.cyber.gouv.fr/avis/CERTFR-2026-AVI-1/'), null);
});

test('completerCVECERTFR : télécharge les nouvelles publications, reprend les connues', async () => {
  const demandes = [];
  const fetcher = async (url) => {
    demandes.push(url);
    return new Response(JSON.stringify({ cves: [{ name: 'CVE-2026-1111' }, { name: 'pas-une-cve' }] }));
  };
  const articles = [
    { source: 'CERT-FR', lien: 'https://www.cert.cyber.gouv.fr/avis/CERTFR-2026-AVI-1/', cves: [] },
    { source: 'CERT-FR', lien: 'https://www.cert.cyber.gouv.fr/avis/CERTFR-2026-AVI-2/', cves: [] },
    { source: 'Korben', lien: 'https://korben.info/x.html', cves: [] },
  ];
  const precedent = { articles: [{ source: 'CERT-FR', lien: 'https://www.cert.cyber.gouv.fr/avis/CERTFR-2026-AVI-2/', cves: ['CVE-2026-2222'], cvesCertfr: true }] };
  const r = await completerCVECERTFR(articles, precedent, { fetcher });
  assert.deepEqual(demandes, ['https://cert.cyber.gouv.fr/avis/CERTFR-2026-AVI-1/json/']);
  assert.deepEqual(r.articles.map((a) => a.cves), [['CVE-2026-1111'], ['CVE-2026-2222'], []]);
  assert.deepEqual(r.etat, { repris: 1, telecharges: 1, erreurs: 0 });
});

test('les publications trop anciennes sont ignorées (flux d’alertes CERT-FR)', async () => {
  const fetchOrigine = globalThis.fetch;
  globalThis.fetch = async () => new Response(FLUX);
  try {
    const r = await recupererArticles([{ id: 'a', nom: 'A', urls: ['https://a/feed'] }], { ageMaxJours: 45, maintenant: Date.parse('2026-12-17') });
    assert.equal(r.articles.length, 0, 'article de décembre 2025 ignoré');
  } finally {
    globalThis.fetch = fetchOrigine;
  }
});
