// Lectura de la ficha pública de un jugador en lapreferente.com
// (tabla "Trayectoria como Jugador"). Sin dependencias de navegador ni de
// Supabase: se usa tanto en la función /api/lapreferente como en el cliente.

export interface LaPreferenteSeason {
  season: string;          // "2026/2027"
  teamId: string;          // IDequipo de La Preferente
  team: string;            // "Rácing de Castrelos Cadete"
  competition: string;     // "Preferente Futgal - Grupo 3"
  teamPosition: string;    // "11º" o "-"
  hasData: boolean;
  called: number;          // PC
  played: number;          // PJ
  started: number;         // PT
  minutes: number;
  goals: number;
  yellowCards: number;
  redCards: number;
  won: number;
  drawn: number;
  lost: number;
}

export interface LaPreferentePlayer {
  playerId: string;
  name: string;
  url: string;
  seasons: LaPreferenteSeason[];
}

// Las fichas pueden llevar sufijos de contexto: /J683499C28609/... (C = club desde el que se llegó).
const URL_RE = /^https?:\/\/(?:www\.)?lapreferente\.com\/J(\d+)(?:[A-Z]\d+)*(?:\/[^\s?#]*)?(?:[?#].*)?$/i;

// Devuelve la URL canónica de la ficha (sin sufijos de contexto) o null si no es una ficha de jugador.
export function normalizeLaPreferenteUrl(raw: string | null | undefined): string | null {
  const value = (raw || '').trim();
  const match = value.match(URL_RE);
  if (!match) return null;
  const path = value
    .replace(/^https?:\/\/(?:www\.)?lapreferente\.com/i, '')
    .replace(/[?#].*$/, '')
    .replace(/^\/J\d+(?:[A-Z]\d+)*/i, `/J${match[1]}`);
  return `https://www.lapreferente.com${path}`;
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ordm: 'º', ordf: 'ª',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', Uuml: 'Ü', ccedil: 'ç',
};

function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (entity, name) => ENTITIES[name] ?? entity);
}

export const cleanText = (html: string) =>
  decodeEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

// "1.054" -> 1054
const toInt = (value: string | undefined) => {
  const n = parseInt((value || '').replace(/\./g, '').trim(), 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

export function parseLaPreferentePlayer(html: string, url = ''): LaPreferentePlayer {
  const start = html.indexOf('Trayectoria como Jugador');
  if (start < 0) throw new Error('La página no contiene la tabla «Trayectoria como Jugador».');
  const endIdx = html.indexOf('TOTALES', start);
  const section = html.slice(start, endIdx > start ? endIdx : undefined);

  const title = html.match(/<title>([^<]*)<\/title>/i)?.[1] || '';
  const name = cleanText(title.split(' - ')[0] || '');
  const playerId = url.match(/\/J(\d+)/i)?.[1] || html.match(/refrescaEstadisticasJugador\((\d+)/)?.[1] || '';

  const seasons: LaPreferenteSeason[] = [];
  let currentSeason = '';
  for (const row of section.split(/<tr\b[^>]*class="size12"[^>]*>/i).slice(1)) {
    const seasonMatch = row.match(/(\d{4}\/\d{4})\s*<\/span>/);
    if (seasonMatch) currentSeason = seasonMatch[1];
    const teamId = row.match(/IDequipo=(\d+)/)?.[1];
    if (!currentSeason || !teamId) continue;

    // Celda del equipo: <p>Equipo <p>Competición</p>
    const teamCell = row.match(/<p>([\s\S]*?)<p>([\s\S]*?)<\/p>/i);
    const team = cleanText(teamCell?.[1] || '');
    const competition = cleanText(teamCell?.[2] || '');
    const teamCellEnd = teamCell ? row.indexOf(teamCell[0]) + teamCell[0].length : 0;

    const beforeTeam = row.slice(0, teamCell ? row.indexOf(teamCell[0]) : row.length);
    const simpleCells = [...beforeTeam.matchAll(/<td>([^<]*)<\/td>/gi)].map(m => cleanText(m[1]));
    const teamPosition = simpleCells[simpleCells.length - 1] || '-';

    const hasData = !/No hay datos disponibles/i.test(row);
    // Tras la celda del equipo: Rol, PC, PJ, PT, MIN, GOL, TA, TR, G, E, P
    const cells = [...row.slice(teamCellEnd).matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map(m => cleanText(m[1]));
    const stats = hasData ? cells.slice(1) : [];

    seasons.push({
      season: currentSeason,
      teamId,
      team,
      competition,
      teamPosition,
      hasData,
      called: toInt(stats[0]),
      played: toInt(stats[1]),
      started: toInt(stats[2]),
      minutes: toInt(stats[3]),
      goals: toInt(stats[4]),
      yellowCards: toInt(stats[5]),
      redCards: toInt(stats[6]),
      won: toInt(stats[7]),
      drawn: toInt(stats[8]),
      lost: toInt(stats[9]),
    });
  }

  if (seasons.length === 0) throw new Error('No se encontró ninguna temporada en la trayectoria.');
  return { playerId, name, url, seasons };
}

// Descarga y analiza la ficha. Solo para servidor (la web no permite CORS).
export async function fetchLaPreferentePlayer(rawUrl: string): Promise<LaPreferentePlayer> {
  const url = normalizeLaPreferenteUrl(rawUrl);
  if (!url) throw new Error('La URL debe ser una ficha de jugador de lapreferente.com (…/J123456/…).');
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (AS Pro Scout; actualización semanal de trayectoria)' },
    redirect: 'follow',
  });
  if (!response.ok) throw new Error(`La Preferente respondió ${response.status}.`);
  const buffer = await response.arrayBuffer();
  const contentType = response.headers.get('content-type') || '';
  const charset = contentType.match(/charset=([^;]+)/i)?.[1]?.trim().toLowerCase() || 'iso-8859-1';
  const html = new TextDecoder(charset === 'utf-8' ? 'utf-8' : 'latin1').decode(buffer);
  return parseLaPreferentePlayer(html, url);
}

// ---------------------------------------------------------------------------
// Planificación de la sincronización con player_career_entries
// ---------------------------------------------------------------------------

export interface ExistingCareerRow {
  id: string;
  season: string;
  team_name: string;
  external_ref?: string | null;
}

export interface CareerPayload {
  club_id: string | null;
  club_name_snapshot: string;
  season: string;
  team_name: string;
  category: string;
  competition: string;
  matches_played: number;
  matches_started: number | null;
  minutes_played: number;
  goals: number;
  yellow_cards: number;
  red_cards: number;
  external_ref: string;
}

const CATEGORY_WORDS: [RegExp, string][] = [
  [/\bpre-?ben[xj]am[ií]n\b/i, 'PRE-BENJAMÍN'],
  [/\bben[xj]am[ií]n\b/i, 'BENJAMÍN'],
  [/\bal[eé]v[ií]n\b/i, 'ALEVÍN'],
  [/\binfantil\b/i, 'INFANTIL'],
  [/\bcadete\b/i, 'CADETE'],
  [/\b[xj]uvenil\b/i, 'JUVENIL'],
  [/\b(senior|aficionad[oa]s?|regional)\b/i, 'SENIOR'],
];

export function categoryFromTeamName(team: string): string {
  return CATEGORY_WORDS.find(([re]) => re.test(team))?.[1] || 'SENIOR';
}

// "Rácing Castrelos B Cadete" -> "Rácing Castrelos"
export function clubNameFromTeamName(team: string): string {
  let name = team;
  for (const [re] of CATEGORY_WORDS) name = name.replace(re, ' ');
  name = name.replace(/\s+[A-Z]\s*$/u, ' ').replace(/\s+[A-Z](?=\s)/gu, ' ');
  return name.replace(/\s+/g, ' ').trim() || team.trim();
}

const STOP_WORDS = new Set(['FC', 'CF', 'F', 'C', 'CD', 'SD', 'UD', 'AD', 'SAD', 'CLUB', 'DE', 'DEL', 'LA', 'EL', 'FUTBOL', 'DEPORTIVO']);

// Clave tolerante para emparejar clubes: "RACING CASTRELOS F.C." == "Rácing de Castrelos".
export function clubMatchKey(value: string): string {
  return (value || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/).filter(word => word && !STOP_WORDS.has(word)).join(' ');
}

const teamKey = (value: string) => (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export const externalRef = (season: LaPreferenteSeason) => `lapreferente:${season.teamId}:${season.season}`;

const F8_CATEGORIES = ['ALEVÍN', 'BENJAMÍN', 'PRE-BENJAMÍN', 'MINIS'];

// En infantil y fútbol 8 los cambios son rotativos y no se computan minutos; en fútbol 8
// a menudo tampoco se registran los goles. Un 0 en esos casos es "sin dato", no un cero real.
export function careerStatAvailability(row: { category?: string; matches_played?: number; minutes_played?: number; goals?: number }) {
  const category = (row.category || '').toUpperCase().replace('ALEVIN', 'ALEVÍN').replace('BENJAMIN', 'BENJAMÍN');
  const played = row.matches_played || 0;
  const isF8 = F8_CATEGORIES.includes(category);
  return {
    minutes: !(played > 0 && !(row.minutes_played || 0)),
    goals: !(isF8 && played > 0 && !(row.goals || 0)),
  };
}

// Para la tabla de trayectoria: evita repetir la categoría (ya va en su columna) y el club.
// "Rácing Castrelos B Cadete" + club "RACING CASTRELOS F.C." -> { club, letter: 'B', team: '' }
export function careerTeamDisplay(team: string, club: string): { club: string; letter: string; team: string } {
  let label = team || '';
  for (const [re] of CATEGORY_WORDS) label = label.replace(re, ' ');
  label = label.replace(/\s+/g, ' ').trim();
  const letter = label.match(/(?:^|\s)([A-Z])$/u)?.[1] || '';
  const base = letter ? label.slice(0, -1).trim() : label;
  if (!club) return { club: base || team, letter, team: '' };
  if (!base || clubMatchKey(base) === clubMatchKey(club)) return { club, letter, team: '' };
  return { club, letter: '', team: label };
}

export function toCareerPayload(season: LaPreferenteSeason, clubs: { id: string; name: string }[]): CareerPayload {
  const derivedClub = clubNameFromTeamName(season.team);
  const key = clubMatchKey(derivedClub);
  const club = key ? clubs.find(c => clubMatchKey(c.name) === key) : undefined;
  return {
    club_id: club?.id ?? null,
    club_name_snapshot: club?.name ?? derivedClub.toLocaleUpperCase('es'),
    season: season.season,
    team_name: season.team,
    category: categoryFromTeamName(season.team),
    competition: season.competition,
    matches_played: season.played,
    matches_started: season.hasData ? season.started : null,
    minutes_played: season.minutes,
    goals: season.goals,
    yellow_cards: season.yellowCards,
    red_cards: season.redCards,
    external_ref: externalRef(season),
  };
}

export interface CareerSyncPlan {
  currentSeason: string;
  inserts: CareerPayload[];
  updates: { id: string; payload: CareerPayload }[];
}

// Primera sincronización: toda la trayectoria. Después: solo la temporada actual
// (la más reciente en La Preferente); las temporadas pasadas no se vuelven a tocar.
// Una fila manual de la misma temporada y equipo se reutiliza en vez de duplicarla.
export function planCareerSync(
  parsed: LaPreferentePlayer,
  existing: ExistingCareerRow[],
  clubs: { id: string; name: string }[],
  firstSync: boolean,
): CareerSyncPlan {
  const currentSeason = [...parsed.seasons].map(s => s.season).sort().reverse()[0];
  const targets = firstSync ? parsed.seasons : parsed.seasons.filter(s => s.season === currentSeason);
  const used = new Set<string>();
  const plan: CareerSyncPlan = { currentSeason, inserts: [], updates: [] };

  for (const season of targets) {
    const payload = toCareerPayload(season, clubs);
    const match =
      existing.find(row => !used.has(row.id) && row.external_ref === payload.external_ref) ||
      existing.find(row => !used.has(row.id) && !row.external_ref && row.season === season.season && teamKey(row.team_name) === teamKey(season.team));
    if (match) {
      used.add(match.id);
      plan.updates.push({ id: match.id, payload });
    } else {
      plan.inserts.push(payload);
    }
  }
  return plan;
}

// Toca actualizar si nunca se sincronizó o si la última vez fue antes del último lunes a las 00:00.
export function isLaPreferenteSyncDue(syncedAt: string | null | undefined, now = new Date()): boolean {
  if (!syncedAt) return true;
  const last = new Date(syncedAt);
  if (Number.isNaN(last.getTime())) return true;
  const monday = new Date(now);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return last < monday;
}
