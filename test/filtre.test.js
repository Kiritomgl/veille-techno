import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyser, normaliser, compiler } from '../lib/filtre.js';

const garde = (a) => assert.equal(analyser(a).masque, false, `devrait être gardé : ${a.titre} -> ${analyser(a).raison}`);
const masque = (a) => assert.equal(analyser(a).masque, true, `devrait être masqué : ${a.titre} -> ${JSON.stringify(analyser(a).themes)}`);

// --- Les 4 cas demandés ---------------------------------------------------
test('bon plan de serrure connectée : masqué', () => {
  masque({ titre: 'Bon plan : la serrure connectée Nuki Smart Lock à -35 %', categories: ['Bons plans', 'Maison connectée'] });
});

test('bon plan de mini PC : gardé (matériel utile)', () => {
  const r = analyser({ titre: 'Bon plan : le mini PC Beelink EQ14 passe à 159 €', categories: ['Bons plans'] });
  assert.equal(r.masque, false);
  assert.ok(r.themes.includes('materiel'));
});

test('jeu Nintendo : masqué', () => {
  const r = analyser({ titre: 'Nintendo Switch 2 : Mario Kart World reçoit une grosse mise à jour', categories: ['Jeux vidéo'] });
  assert.equal(r.masque, true);
  assert.ok(!r.themes.includes('materiel'), '« nintendo switch » ne doit pas compter comme un switch réseau');
});

test('faille IIS : gardée, cyber et À patcher', () => {
  const r = analyser({
    titre: 'IIS : une faille de sécurité critique permet une exécution de code à distance',
    categories: ['Cybersécurité', 'Windows Server'],
    resume: 'Microsoft corrige la CVE-2025-12345 dans IIS…',
  });
  assert.equal(r.masque, false);
  assert.ok(r.themes.includes('cyber'));
  assert.equal(r.aPatcher, true);
});

// --- Règles de base -------------------------------------------------------
test('normalisation : minuscules et sans accents', () => {
  assert.equal(normaliser('Sécurité Réseau – Wi‑Fi'), 'securite reseau - wi-fi');
});

test('mots courts = mots entiers : « nas » ne trouve pas « nasa »', () => {
  assert.equal(compiler('nas').re.test(normaliser('La NASA lance une fusée')), false);
  assert.equal(compiler('nas').re.test(normaliser('Mon NAS Synology')), true);
  masque({ titre: 'La NASA dévoile de nouvelles images de Mars', categories: ['Espace'] });
});

test('mots longs = recherche partielle : « faille » trouve « failles »', () => {
  assert.ok(analyser({ titre: 'Trois failles corrigées dans Chrome' }).themes.includes('cyber'));
});

test('faux positifs : sécurité routière et licence Apache 2.0', () => {
  masque({ titre: 'Sécurité routière : un nouveau radar intelligent testé', categories: ['Auto'] });
  masque({ titre: 'Un éditeur de texte minimaliste sous licence Apache 2.0', categories: ['Logiciel'] });
});

test('réseaux sociaux ne compte pas comme « réseau »', () => {
  masque({ titre: 'Les réseaux sociaux et la nouvelle tendance du moment', categories: ['Web'] });
});

test('rubriques Korben trop larges neutralisées, sous-rubriques analysées', () => {
  masque({ titre: 'Un outil sympa pour dessiner des diagrammes', categories: ['Linux & Open Source', 'Réseaux & Internet'] });
  masque({ titre: 'Un outil sympa', categories: ['linux-open-source'] });
  garde({ titre: 'Un outil sympa', categories: ['Linux & Open Source', 'Sécurité'] });
});

test('jeu vidéo + cyber : gardé', () => {
  garde({ titre: 'Steam : des jeux piégés contenaient un malware voleur de mots de passe' });
});

test('article sponsorisé : toujours masqué', () => {
  const r = analyser({ titre: 'Protégez votre vie privée avec ce VPN #sponso' });
  assert.equal(r.masque, true);
  assert.equal(r.raison, 'Article sponsorisé');
});

test('domotique : masqué ; mais faille domotique : gardée', () => {
  masque({ titre: 'Home Assistant : ma nouvelle intégration pour le thermostat' });
  garde({ titre: 'Caméra connectée : une faille expose les flux vidéo de milliers de foyers' });
});

test('admin sys : Proxmox, GPO, WireGuard gardés', () => {
  for (const titre of ['Proxmox VE 9 : les nouveautés', 'Comment déployer une GPO pour BitLocker', 'Monter un VPN WireGuard sur un Raspberry Pi']) {
    garde({ titre });
  }
});

test('À patcher : seulement pour un article cyber', () => {
  assert.equal(analyser({ titre: 'Zero-day dans Chrome activement exploité' }).aPatcher, true);
  assert.equal(analyser({ titre: 'Proxmox 9 : mise à jour critique du noyau' }).aPatcher, false);
  assert.equal(analyser({ titre: 'Un guide sur la sécurité de vos mots de passe' }).aPatcher, false);
});

// --- Cas trouvés sur les vrais flux ----------------------------------------
test('Korben : "linux-open-source/logiciels-libres" -> seule la sous-rubrique compte', () => {
  masque({ titre: 'WeftCut - Comment déléguer votre montage vidéo à l\'IA', categories: ['linux-open-source/logiciels-libres', 'IA'] });
  masque({ titre: 'Korben News Tab', categories: ['reseaux-internet/navigateurs', 'Firefox'] });
  garde({ titre: 'Un outil sympa', categories: ['linux-open-source/administration-systeme', 'reseaux-internet/securite-reseau'] });
});

test('espaces et tirets interchangeables (catégories Korben)', () => {
  assert.equal(analyser({ titre: 'GTA VI - une actrice primée', categories: ['jeux-video'] }).raison, 'Jeu vidéo / émulation');
  masque({ titre: 'Tesla - la conduite autonome a son feu vert', categories: ['transports/securite-routiere', 'sécurité automobile'] });
  assert.ok(analyser({ titre: 'Le WiFi 7 expliqué' }).themes.includes('admin'));
});

test('Secure Boot / UEFI : gardé', () => {
  garde({ titre: 'Hiren’s BootCD PE 2.0.0 : Secure Boot, pilotes, 102 outils…', categories: ['Logiciel - OS', 'UEFI'] });
});

// --- CERT-FR ---------------------------------------------------------------
test('alerte CERT-FR : toujours gardée et À patcher', () => {
  const r = analyser({ titre: 'Vulnérabilité dans les produits Mitel (17 décembre 2026)', type: 'alerte' });
  assert.equal(r.masque, false);
  assert.equal(r.aPatcher, true);
});

test('avis CERT-FR : gardé si le produit est dans le PARC, sinon masqué', () => {
  garde({ titre: 'Multiples vulnérabilités dans les produits Fortinet (10 décembre 2026)', type: 'avis' });
  garde({ titre: 'Multiples vulnérabilités dans GLPI (10 décembre 2026)', type: 'avis' });
  const r = analyser({ titre: 'Multiples vulnérabilités dans Laravel (09 décembre 2026)', type: 'avis' });
  assert.equal(r.masque, true);
  assert.equal(r.raison, 'Avis CERT-FR hors parc suivi');
});
