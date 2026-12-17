// Appliqué AVANT l'affichage (script bloquant dans <head>) pour éviter un flash
// de la mauvaise couleur. Fichier séparé car la CSP interdit les scripts en ligne.
(function () {
  var t = 'sombre';
  try { if (localStorage.getItem('veille.theme') === 'clair') t = 'clair'; } catch (e) { /* privé */ }
  document.documentElement.dataset.theme = t;
  var m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute('content', t === 'sombre' ? '#0b0e0c' : '#eceee7');
})();
