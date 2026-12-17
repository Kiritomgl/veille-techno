// Tests de la logique de la page (web/src/logique.js), sans navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aUneHeure, classeSeverite, compter, cvesTriees, depuis, filtrer, grouperParJour,
  incidents, libelleJour, preparerDonnees, urlSure,
} from '../web/src/logique.js';

const art = (x) => ({ titre: '', resume: '', source: 'IT-Connect', lien: `https://ex.fr/${Math.random()}`, date: '2026-12-17T10:00:00.000Z', themes: ['cyber'], cves: [], ...x });
const FILTRES = { theme: 'tout', sources: new Set(), recherche: '', nonLus: false, masques: false };
const jamaisLu = () => false;

test('urlSure refuse javascript:, data: et les adresses invalides', () => {
  assert.equal(urlSure('javascript:alert(1)'), null);
  assert.equal(urlSure('data:text/html,x'), null);
  assert.equal(urlSure('pas une url'), null);
  assert.equal(urlSure('http://ex.fr/a', true), null); // images : https uniquement
  assert.equal(urlSure('https://ex.fr/a'), 'https://ex.fr/a');
});

test('preparerDonnees neutralise les champs de mauvais type', () => {
  const d = preparerDonnees({ articles: [{ titre: 42, cves: ['CVE-2026-1234', { x: 1 }], themes: 'cyber' }], genereLe: 'n importe quoi' });
  assert.equal(d.articles[0].titre, '');
  assert.deepEqual(d.articles[0].cves, ['CVE-2026-1234']);
  assert.deepEqual(d.articles[0].themes, []);
  assert.equal(d.genereLe, null);
  assert.throws(() => preparerDonnees({ erreur: 'panne' }), /panne/);
});

test('filtrer : thème, KEV, recherche sans accents, masqués', () => {
  const liste = preparerDonnees({ articles: [
    art({ titre: 'Faille critique dans Exchange', aPatcher: true, kev: true }),
    art({ titre: 'Nouveau switch réseau', themes: ['admin'] }),
    art({ titre: 'Jeu vidéo', masque: true, themes: [] }),
  ] }).articles;
  assert.equal(filtrer(liste, FILTRES, jamaisLu).length, 2);
  assert.equal(filtrer(liste, { ...FILTRES, theme: 'kev' }, jamaisLu).length, 1);
  assert.equal(filtrer(liste, { ...FILTRES, theme: 'admin' }, jamaisLu)[0].titre, 'Nouveau switch réseau');
  assert.equal(filtrer(liste, { ...FILTRES, recherche: 'RESEAU' }, jamaisLu).length, 1);
  assert.equal(filtrer(liste, { ...FILTRES, masques: true }, jamaisLu).length, 1);
  assert.equal(filtrer(liste, { ...FILTRES, nonLus: true }, () => true).length, 0);
});

test('compter et incidents (non lus, moins de 7 jours, non masqués)', () => {
  const maintenant = Date.parse('2026-12-17T12:00:00Z');
  const liste = [
    art({ aPatcher: true, kev: true }),
    art({ aPatcher: true, date: '2026-12-01T10:00:00.000Z' }), // trop ancien
    art({ aPatcher: true, masque: true }),
    art({ themes: ['materiel'] }),
  ];
  assert.deepEqual(compter(liste), { tout: 3, patch: 2, kev: 1, cyber: 2, admin: 0, materiel: 1, masques: 1 });
  assert.equal(incidents(liste, jamaisLu, maintenant).length, 1);
  assert.equal(incidents(liste, () => true, maintenant).length, 0);
});

test('cvesTriees : KEV d\'abord, puis CVSS, et rejette les identifiants invalides', () => {
  const a = art({ cves: ['CVE-2026-0001', 'CVE-2026-0002', 'CVE-2026-0003', '<script>'] });
  const infos = { 'CVE-2026-0001': { cvss: 5 }, 'CVE-2026-0002': { cvss: 9.8 }, 'CVE-2026-0003': { cvss: 4, kev: true }, 'CVE-2026-0004': { cvss: 99 } };
  assert.deepEqual(cvesTriees(a, infos).map((c) => c.id), ['CVE-2026-0003', 'CVE-2026-0002', 'CVE-2026-0001']);
  assert.equal(cvesTriees(art({ cves: ['CVE-2026-0004'] }), infos)[0].cvss, null); // score hors bornes ignoré
});

test('classeSeverite suit les seuils CVSS', () => {
  assert.equal(classeSeverite(9.8), 'sev-critique');
  assert.equal(classeSeverite(7), 'sev-haute');
  assert.equal(classeSeverite(4), 'sev-moyenne');
  assert.equal(classeSeverite(2), 'sev-basse');
  assert.equal(classeSeverite(null), 'sev-inconnue');
});

test('dates : jours, heures du CERT-FR, « il y a »', () => {
  const maintenant = new Date('2026-12-17T20:00:00Z');
  assert.equal(libelleJour(new Date('2026-12-17T08:00:00Z'), maintenant), "Aujourd'hui");
  assert.equal(libelleJour(new Date('2026-12-16T08:00:00Z'), maintenant), 'Hier');
  assert.match(libelleJour(new Date('2026-12-10T08:00:00Z'), maintenant), /jeudi 10 décembre/);
  assert.equal(aUneHeure('2026-12-17T00:00:00.000Z'), false);
  assert.equal(aUneHeure('2026-12-17T09:12:00.000Z'), true);
  assert.equal(depuis(maintenant - 5 * 60000, +maintenant), 'il y a 5 min');
  const groupes = grouperParJour([art({}), art({}), art({ date: '2026-12-16T09:00:00.000Z' })], maintenant);
  assert.deepEqual(groupes.map((g) => [g.jour, g.articles.length]), [["Aujourd'hui", 2], ['Hier', 1]]);
});
