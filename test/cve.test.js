import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexerKEV, lireEPSS, extraireCVSS, enrichirCVE, appliquerEnrichissement, infosPourLaPage, trierCVE, KEV_URL, CVE_API } from '../lib/cve.js';

const KEV = { vulnerabilities: [{ cveID: 'CVE-2024-3400', vendorProject: 'Palo Alto Networks', product: 'PAN-OS', dateAdded: '2024-04-12', knownRansomwareCampaignUse: 'Known' }, { cveID: 'pas-une-cve' }] };
// Log4Shell : pas de CVSS chez l'éditeur, seulement dans l'enrichissement CISA (ADP).
const LOG4SHELL = { containers: { cna: { metrics: [{ other: {} }] }, adp: [{ providerMetadata: { shortName: 'CISA-ADP' }, metrics: [{ cvssV3_1: { baseScore: 10, baseSeverity: 'CRITICAL' } }] }] } };

test('indexerKEV : CVE valides seulement, usage par rançongiciels', () => {
  const k = indexerKEV(KEV);
  assert.equal(k.size, 1);
  assert.deepEqual(k.get('CVE-2024-3400'), { kevAjout: '2024-04-12', kevRancon: true, kevProduit: 'Palo Alto Networks PAN-OS' });
});

test('lireEPSS : convertit les chaînes en nombres', () => {
  assert.deepEqual(lireEPSS({ data: [{ cve: 'CVE-2024-3400', epss: '0.94', percentile: '0.99' }] }).get('CVE-2024-3400'), { epss: 0.94, percentile: 0.99 });
});

test('extraireCVSS : éditeur en priorité, sinon CISA-ADP, scores hors 0-10 refusés', () => {
  assert.deepEqual(extraireCVSS(LOG4SHELL), { cvss: 10, severite: 'CRITICAL', cvssVersion: '3.1', cvssSource: 'CISA-ADP' });
  assert.equal(extraireCVSS({ containers: { cna: { metrics: [{ cvssV3_1: { baseScore: 42 } }] } } }), null);
  assert.equal(extraireCVSS({}), null);
});

test('enrichirCVE : combine les 3 sources, gère les 404 et les pannes', async () => {
  const fetcher = async (url) => {
    if (url === KEV_URL) return new Response(JSON.stringify(KEV));
    if (url.startsWith('https://api.first.org/')) throw new Error('panne EPSS');
    if (url === CVE_API + 'CVE-2021-44228') return new Response(JSON.stringify(LOG4SHELL));
    return new Response('{}', { status: 404 });
  };
  const avant = { 'CVE-2024-3400': { epss: 0.9 } }; // EPSS précédent conservé malgré la panne (pas d'epssLe => redemandé)
  const { infos, etat } = await enrichirCVE(['CVE-2024-3400', 'CVE-2021-44228', 'CVE-2024-3400', 'n-importe-quoi'], avant, { fetcher });
  assert.deepEqual(Object.keys(infos).sort(), ['CVE-2021-44228', 'CVE-2024-3400']);
  assert.equal(infos['CVE-2024-3400'].kev, true);
  assert.equal(infos['CVE-2024-3400'].epss, 0.9);
  assert.equal(infos['CVE-2024-3400'].introuvable, true);
  assert.equal(infos['CVE-2021-44228'].cvss, 10);
  assert.match(etat.epss, /erreur/);
});

test('enrichirCVE : le CVSS récent est repris du cache, sans requête', async () => {
  let appels = 0;
  const fetcher = async (url) => { if (url.startsWith(CVE_API)) appels++; return new Response('{}'); };
  const maintenant = Date.parse('2026-12-17T12:00:00Z');
  await enrichirCVE(['CVE-2021-44228'], { 'CVE-2021-44228': { cvss: 10, cvssLe: '2026-12-16T12:00:00Z' } }, { fetcher, maintenant });
  assert.equal(appels, 0);
});

test('appliquerEnrichissement : KEV => À patcher ; avis hors parc mais exploité => affiché', () => {
  const infos = { 'CVE-2024-3400': { kev: true }, 'CVE-2026-1': { cvss: 9.8 } };
  const [presse, avisHorsParc, avisCritique] = appliquerEnrichissement([
    { titre: 'Faille PAN-OS', themes: ['cyber'], masque: false, aPatcher: false, cves: ['CVE-2024-3400'] },
    { titre: 'Avis Siemens', type: 'avis', themes: ['cyber'], masque: true, raison: 'Avis CERT-FR hors parc suivi', aPatcher: false, cves: ['CVE-2024-3400'] },
    { titre: 'Avis noyau Linux', type: 'avis', themes: ['cyber'], masque: false, aPatcher: false, cves: ['CVE-2026-1'] },
  ], infos);
  assert.equal(presse.aPatcher, true);
  assert.equal(avisHorsParc.masque, false);
  assert.equal(avisHorsParc.aPatcher, true);
  assert.equal(avisCritique.aPatcher, false, 'CVSS ≥ 9 seul ne suffit pas pour un avis');
});

test('EPSS récent (moins de 24 h) : pas de nouvelle requête', async () => {
  let appels = 0;
  const fetcher = async (url) => { if (url.startsWith('https://api.first.org/')) appels++; return new Response('{}'); };
  const maintenant = Date.parse('2026-12-17T12:00:00Z');
  await enrichirCVE(['CVE-2021-44228'], { 'CVE-2021-44228': { epss: 0.9, epssLe: '2026-12-17T01:00:00Z', cvssLe: '2026-12-17T01:00:00Z' } }, { fetcher, maintenant });
  assert.equal(appels, 0);
});

test('page : seulement les 3 CVE les plus urgentes + le plus fort EPSS', () => {
  const infos = {
    'CVE-2026-0001': { cvss: 5 }, 'CVE-2026-0002': { cvss: 9.8 }, 'CVE-2026-0003': { kev: true, cvss: 7 },
    'CVE-2026-0004': { cvss: 8 }, 'CVE-2026-0005': { cvss: 2, epss: 0.97 }, 'CVE-2026-0006': { cvss: 1 },
  };
  const ids = Object.keys(infos);
  assert.deepEqual(trierCVE(ids, infos).slice(0, 3), ['CVE-2026-0003', 'CVE-2026-0002', 'CVE-2026-0004']);
  const page = infosPourLaPage([{ cves: ids }], infos);
  assert.deepEqual(Object.keys(page).sort(), ['CVE-2026-0002', 'CVE-2026-0003', 'CVE-2026-0004', 'CVE-2026-0005']);
  assert.equal(page['CVE-2026-0002'].cvss, 9.8);
  assert.ok(!('cvssLe' in page['CVE-2026-0002']), 'les champs internes du cache ne partent pas vers la page');
});
