import { FUTGAL_URL_HELP, fetchFutgalPlayer, normalizeFutgalUrl } from '../src/lib/futgal.js';

// GET /api/futgal?url=https://www.futgal.es/pnfg/NPcd/NFG_EstadisticasJugador?...&jugador=...&codacta=...
// Intermediario necesario porque Futgal no permite leer su web desde el navegador (CORS y cookie de sesión).
export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método no permitido' });
  }
  const raw = Array.isArray(req.query?.url) ? req.query.url[0] : req.query?.url;
  if (!normalizeFutgalUrl(raw)) {
    return res.status(400).json({ error: `URL no válida. ${FUTGAL_URL_HELP}` });
  }
  try {
    const stats = await fetchFutgalPlayer(raw);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(stats);
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : 'No se pudo leer Futgal.' });
  }
}
