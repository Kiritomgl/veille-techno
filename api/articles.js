// GET /api/articles -> JSON de tous les articles (gardés ET masqués, avec la raison).
import { recupererArticles } from '../lib/flux.js';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, HEAD');
    return res.end();
  }
  try {
    const donnees = await recupererArticles();
    const aucuneSource = donnees.sources.every((s) => !s.ok);
    res.statusCode = aucuneSource ? 502 : 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    // Cache CDN Vercel : 10 min frais, puis 1 h servi « périmé » pendant la mise à jour.
    // Si toutes les sources sont en panne, on ne met pas l'erreur en cache.
    res.setHeader('Cache-Control', aucuneSource ? 'no-store' : 'public, s-maxage=600, stale-while-revalidate=3600');
    res.end(JSON.stringify(donnees));
  } catch (err) {
    console.error(err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ erreur: 'Erreur interne' }));
  }
}
