// Lectura de la ficha pública de estadísticas de un jugador en futgal.es (RFGF, plataforma Novanet):
// NFG_EstadisticasJugador?cod_primaria=5000274&jugador=<id>&codacta=<acta>.
// Futgal solo muestra la temporada en curso de la competición a la que pertenece el acta (codacta):
// sin acta la ficha sale vacía. Por eso la trayectoria sigue saliendo de La Preferente y Futgal
// aporta las estadísticas oficiales de la temporada actual (Resumen e Informe).

import { cleanText, isLaPreferenteSyncDue } from './lapreferente.js';

export interface FutgalPlayerStats {
  playerId: string;
  actaId: string;
  url: string;
  name: string;
  team: string;            // "CHAPELA C.F."
  competition: string;     // "INFANTIL - 2ª FUTGAL, VIGO"
  season: string;          // "2026/2027" (mismo formato que La Preferente)
  called: number;          // Convocados
  started: number;         // Titular
  bench: number;           // Suplente (convocado en el banquillo)
  played: number;          // Jugados
  yellowCards: number;
  doubleYellowCards: number;
  redCards: number;
  goals: number;
  fetchedAt?: string;
}

const HOST_RE = /^(?:www\.)?futgal\.es$/i;

// Devuelve la URL canónica de la ficha o null si no es una ficha de estadísticas con jugador y acta.
export function normalizeFutgalUrl(raw: string | null | undefined): string | null {
  let parsed: URL;
  try {
    parsed = new URL((raw || '').trim());
  } catch {
    return null;
  }
  if (!HOST_RE.test(parsed.hostname) || !/\/NFG_EstadisticasJugador$/i.test(parsed.pathname)) return null;
  const param = (name: string) => [...parsed.searchParams].find(([key]) => key.toLowerCase() === name)?.[1]?.trim() || '';
  const jugador = param('jugador');
  const codacta = param('codacta');
  const primaria = param('cod_primaria') || '5000274';
  if (!/^\d+$/.test(jugador) || !/^\d+$/.test(codacta) || !/^\d+$/.test(primaria)) return null;
  return `https://www.futgal.es/pnfg/NPcd/NFG_EstadisticasJugador?cod_primaria=${primaria}&jugador=${jugador}&codacta=${codacta}`;
}

export const FUTGAL_URL_HELP = 'Pega el enlace de las estadísticas del jugador en futgal.es (NFG_EstadisticasJugador…, con «jugador» y «codacta»). Se obtiene pulsando el nombre del jugador en un acta de esta temporada.';

const toInt = (value: string | undefined) => {
  const n = parseInt((value || '').trim(), 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

// Pares "etiqueta | valor" de la tabla que sigue al encabezado <th>Partidos</th>, <th>Sanciones</th> o <th>Goles</th>.
function statTable(html: string, heading: string): Record<string, string> {
  const start = html.search(new RegExp(`<th[^>]*>\\s*${heading}\\s*</th>`, 'i'));
  if (start < 0) return {};
  const end = html.indexOf('</table>', start);
  const section = html.slice(start, end > start ? end : undefined);
  const values: Record<string, string> = {};
  for (const m of section.matchAll(/<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/gi)) {
    values[cleanText(m[1]).toLowerCase()] = cleanText(m[2]);
  }
  return values;
}

export function parseFutgalPlayer(html: string, url = ''): FutgalPlayerStats {
  const name = cleanText(html.match(/<h4[^>]*>([\s\S]*?)<\/h4>/i)?.[1] || '');
  const team = cleanText(html.match(/<strong>\s*Equipo:\s*<\/strong>([\s\S]*?)<\/h5>/i)?.[1] || '').replace(/,\s*$/, '');
  const seasonMatch = html.match(/Temporada\s+(\d{4})\s*[-/]\s*(\d{4})/i);
  const competition = cleanText(html.match(/<br>\s*<b>([\s\S]*?)<\/b>\s*<br>/i)?.[1] || '').replace(/\s+,/g, ',').replace(/,\s*$/, '');
  if (!name) throw new Error('La página de Futgal no contiene la ficha de un jugador.');
  if (!seasonMatch || !team) {
    throw new Error('Futgal no devuelve estadísticas para este enlace: falta el acta (codacta) de la competición del jugador.');
  }

  const matches = statTable(html, 'Partidos');
  const cards = statTable(html, 'Sanciones');
  const goals = statTable(html, 'Goles');
  const params = new URL(url || 'https://www.futgal.es/').searchParams;

  return {
    playerId: params.get('jugador') || '',
    actaId: params.get('codacta') || '',
    url,
    name,
    team,
    competition,
    season: `${seasonMatch[1]}/${seasonMatch[2]}`,
    called: toInt(matches['convocados']),
    started: toInt(matches['titular']),
    bench: toInt(matches['suplente']),
    played: toInt(matches['jugados']),
    yellowCards: toInt(cards['tarjeta amarilla']),
    doubleYellowCards: toInt(cards['doble tarjeta amarilla']),
    redCards: toInt(cards['tarjeta roja']),
    goals: toInt(goals['total']),
  };
}

const USER_AGENT = 'Mozilla/5.0 (AS Pro Scout; actualización semanal de estadísticas)';

function decodeHtml(buffer: ArrayBuffer, contentType: string): string {
  const charset = contentType.match(/charset=([^;]+)/i)?.[1]?.trim().toLowerCase() || 'iso-8859-15';
  try {
    return new TextDecoder(charset).decode(buffer);
  } catch {
    return new TextDecoder('latin1').decode(buffer);
  }
}

// Descarga y analiza la ficha. Solo para servidor (CORS). Futgal exige una cookie de sesión:
// la primera petición la entrega y redirige a /pnfg/NLogin, que devuelve a la ficha.
export async function fetchFutgalPlayer(rawUrl: string, fetchImpl: typeof fetch = fetch): Promise<FutgalPlayerStats> {
  const url = normalizeFutgalUrl(rawUrl);
  if (!url) throw new Error(FUTGAL_URL_HELP);
  const cookies = new Map<string, string>();
  let next = url;
  for (let hop = 0; hop < 6; hop++) {
    const cookieHeader = [...cookies].map(([key, value]) => `${key}=${value}`).join('; ');
    const response = await fetchImpl(next, {
      headers: { 'User-Agent': USER_AGENT, ...(cookieHeader ? { Cookie: cookieHeader } : {}) },
      redirect: 'manual',
    });
    for (const header of response.headers.getSetCookie?.() || []) {
      const pair = header.split(';')[0];
      const eq = pair.indexOf('=');
      if (eq > 0) cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) break;
      const target = new URL(location, next);
      if (!HOST_RE.test(target.hostname)) throw new Error('Futgal redirigió a un sitio inesperado.');
      next = target.toString();
      continue;
    }
    if (!response.ok) throw new Error(`Futgal respondió ${response.status}.`);
    const html = decodeHtml(await response.arrayBuffer(), response.headers.get('content-type') || '');
    return parseFutgalPlayer(html, url);
  }
  throw new Error('Futgal no devolvió la ficha (no aceptó la cookie de sesión).');
}

// Misma regla que La Preferente: toca actualizar si nunca se hizo o fue antes del último lunes.
export const isFutgalSyncDue = isLaPreferenteSyncDue;

// Temporada deportiva en curso ("2026/2027"); cambia el 1 de julio.
export function currentFootballSeason(now = new Date()): string {
  const year = now.getFullYear();
  const start = now.getMonth() >= 6 ? year : year - 1;
  return `${start}/${start + 1}`;
}
