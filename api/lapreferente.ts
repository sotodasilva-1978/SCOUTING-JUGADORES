import { fetchLaPreferentePlayer, normalizeLaPreferenteUrl } from '../src/lib/lapreferente.js';

// GET /api/lapreferente?url=https://www.lapreferente.com/J632126/...
// Intermediario necesario porque La Preferente no permite leer su web desde el navegador (CORS).
export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método no permitido' });
  }
  const raw = Array.isArray(req.query?.url) ? req.query.url[0] : req.query?.url;
  if (!normalizeLaPreferenteUrl(raw)) {
    return res.status(400).json({ error: 'URL no válida: debe ser una ficha de jugador de lapreferente.com (…/J123456/…).' });
  }
  try {
    const player = await fetchLaPreferentePlayer(raw);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(player);
  } catch (error) {
    return res.status(502).json({ error: error instanceof Error ? error.message : 'No se pudo leer La Preferente.' });
  }
}
