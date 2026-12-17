// Tout ce qui est mémorisé sur l'appareil (localStorage).
import { useCallback, useState } from 'react';

export const CLES = { lus: 'veille.lus', visite: 'veille.derniereVisite', theme: 'veille.theme', animation: 'veille.animation' };
const DUREE_LUS = 90 * 24 * 3600 * 1000; // on oublie les « lus » de plus de 90 jours

function lireJSON(cle, defaut) {
  try { return JSON.parse(localStorage.getItem(cle)) ?? defaut; } catch { return defaut; }
}
function ecrire(cle, valeur) {
  try { localStorage.setItem(cle, valeur); } catch { /* stockage plein ou navigation privée */ }
}

/** Articles lus : Map lien → date de lecture. */
export function useLus() {
  const [lus, setLus] = useState(() => new Map(Object.entries(lireJSON(CLES.lus, {}))));

  const marquerLu = useCallback((liens) => {
    setLus((avant) => {
      const t = Date.now();
      const apres = new Map(avant);
      for (const l of liens) apres.set(l, t);
      const limite = t - DUREE_LUS;
      for (const [l, d] of apres) if (d < limite) apres.delete(l);
      ecrire(CLES.lus, JSON.stringify(Object.fromEntries(apres)));
      return apres;
    });
  }, []);

  const estLu = useCallback((a) => lus.has(a.lien), [lus]);
  return { estLu, marquerLu };
}

/** Date de la visite précédente : lue une seule fois, au démarrage. */
export const visitePrecedente = Number(globalThis.localStorage?.getItem(CLES.visite)) || null;
export const noterVisite = () => ecrire(CLES.visite, String(Date.now()));

/** Thème d'affichage : appliqué avant l'affichage par theme.js, puis piloté ici. */
export function useTheme() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || 'sombre');
  const basculer = useCallback(() => {
    setTheme((t) => {
      const nouveau = t === 'sombre' ? 'clair' : 'sombre';
      document.documentElement.dataset.theme = nouveau;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', nouveau === 'sombre' ? '#0b0e0c' : '#eceee7');
      ecrire(CLES.theme, nouveau);
      return nouveau;
    });
  }, []);
  return [theme, basculer];
}

/** Mode d'animation de la 3D : auto (suit le système) → pleine → figée → auto… */
const ANIMATIONS = ['auto', 'plein', 'fige'];
export function useAnimation() {
  const [mode, setMode] = useState(() => {
    try { const m = localStorage.getItem(CLES.animation); return ANIMATIONS.includes(m) ? m : 'auto'; } catch { return 'auto'; }
  });
  const suivant = useCallback(() => {
    setMode((m) => {
      const n = ANIMATIONS[(ANIMATIONS.indexOf(m) + 1) % ANIMATIONS.length];
      ecrire(CLES.animation, n);
      return n;
    });
  }, []);
  return [mode, suivant];
}
