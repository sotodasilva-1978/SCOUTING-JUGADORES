import { formatClubName, normalizeClubName } from './clubNames';
import { calculateCategory, computeAge, isF8Category } from './utils';
import { CATEGORY_ORDER, categoryFromTeamLabel } from './playerCategory';

// Una celda tal como la devuelve read-excel-file.
export type ImportCell = string | number | boolean | Date | null | undefined;

export type ImportField =
  | 'full_name' | 'first_name' | 'last_name' | 'last_name_2' | 'short_name'
  | 'birth_date' | 'birth_year' | 'nationality' | 'club_name' | 'usual_number'
  | 'main_position' | 'secondary_positions' | 'dominant_foot'
  | 'approximate_height' | 'approximate_weight' | 'contact_own' | 'contact_tutor1' | 'area';

export const IMPORT_FIELD_LABELS: Record<ImportField, string> = {
  full_name: 'Nombre completo',
  first_name: 'Nombre',
  last_name: 'Apellidos',
  last_name_2: '2º apellido',
  short_name: 'Nombre deportivo',
  birth_date: 'Fecha nacimiento',
  birth_year: 'Año nacimiento',
  nationality: 'Nacionalidad',
  club_name: 'Club',
  usual_number: 'Dorsal',
  main_position: 'Posición',
  secondary_positions: 'Pos. secundarias',
  dominant_foot: 'Pie',
  approximate_height: 'Altura',
  approximate_weight: 'Peso',
  contact_own: 'Contacto',
  contact_tutor1: 'Contacto tutor',
  area: 'Zona / Ciudad',
};

const normalizeHeader = (value: unknown) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

// Sinónimos de cabecera ya normalizados (sin acentos, minúsculas).
const HEADER_SYNONYMS: Record<ImportField, string[]> = {
  full_name: ['nombre completo', 'nombre y apellidos', 'apellidos y nombre', 'apellidos nombre', 'jugador', 'jugadora', 'nombre apellidos'],
  first_name: ['nombre', 'nombres', 'name', 'first name'],
  last_name: ['apellidos', 'apellido', 'primer apellido', '1 apellido', 'apellido 1', 'last name', 'surname'],
  last_name_2: ['segundo apellido', '2 apellido', 'apellido 2'],
  short_name: ['nombre deportivo', 'apodo', 'alias', 'nombre corto'],
  birth_date: ['fecha nacimiento', 'fecha de nacimiento', 'f nacimiento', 'f nac', 'fnac', 'nacimiento', 'fecha nac', 'birth date', 'date of birth'],
  birth_year: ['ano', 'ano nacimiento', 'ano de nacimiento', 'year', 'birth year'],
  nationality: ['nacionalidad', 'pais', 'nationality'],
  club_name: ['club', 'club actual', 'equipo', 'equipo actual'],
  usual_number: ['dorsal', 'numero', 'n', 'no', 'num'],
  main_position: ['posicion', 'posicion principal', 'demarcacion', 'puesto', 'position', 'pos'],
  secondary_positions: ['posiciones secundarias', 'posicion secundaria', 'otras posiciones', 'demarcacion secundaria'],
  dominant_foot: ['pie', 'pie dominante', 'pierna', 'pierna dominante', 'lateralidad', 'perfil', 'foot'],
  approximate_height: ['altura', 'estatura', 'talla', 'altura cm', 'height'],
  approximate_weight: ['peso', 'peso kg', 'weight'],
  contact_own: ['telefono', 'movil', 'contacto', 'email', 'correo', 'telefono jugador', 'numero de telefono', 'n de telefono', 'telefono movil', 'telefono de contacto'],
  contact_tutor1: ['tutor', 'telefono tutor', 'contacto tutor', 'padre', 'madre', 'telefono padre', 'telefono madre'],
  area: ['ciudad', 'localidad', 'municipio', 'poblacion', 'zona', 'residencia', 'concello'],
};

const HEADER_LOOKUP = new Map<string, ImportField>(
  (Object.entries(HEADER_SYNONYMS) as [ImportField, string[]][])
    .flatMap(([field, synonyms]) => synonyms.map(s => [s, field] as [string, ImportField])),
);

export function detectField(header: unknown): ImportField | null {
  return HEADER_LOOKUP.get(normalizeHeader(header)) ?? null;
}

export interface ColumnMapping {
  index: number;
  header: string;
  field: ImportField | null;
}

// La fila de cabecera es la primera (de las 10 primeras) con al menos dos
// columnas reconocidas, para tolerar títulos o filas vacías encima.
export function detectHeaderRow(rows: ImportCell[][]): number {
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const recognised = (rows[i] || []).filter(cell => detectField(cell)).length;
    if (recognised >= 2) return i;
  }
  return -1;
}

export function buildColumnMapping(headerRow: ImportCell[]): ColumnMapping[] {
  const used = new Set<ImportField>();
  const hasClubColumn = headerRow.some(cell => normalizeHeader(cell).startsWith('club'));
  return headerRow.map((cell, index) => {
    let field = detectField(cell);
    // Si hay columna "club", "equipo" suele ser el equipo interno (Cadete A...).
    if (field === 'club_name' && hasClubColumn && normalizeHeader(cell).startsWith('equipo')) field = null;
    if (field && used.has(field)) field = null;
    if (field) used.add(field);
    return { index, header: String(cell ?? '').trim(), field };
  });
}

const POSITION_WORDS: [RegExp, string][] = [
  [/^(portero|portera|guardameta|arquero|gk)$/, 'POR'],
  [/^(lateral derecho|ld|rb|carrilero derecho)$/, 'LD'],
  [/^(lateral izquierdo|li|lb|carrilero izquierdo)$/, 'LI'],
  [/^(central|defensa central|dfc|dc central|cb)$/, 'DFC'],
  [/^(defensa|df|def)$/, 'DF'],
  [/^(pivote|mediocentro defensivo|medio centro defensivo|mcd|cdm)$/, 'MCD'],
  [/^(mediocentro|medio centro|centrocampista|medio|interior|mc|cm)$/, 'MC'],
  [/^(mediapunta|media punta|mco|cam)$/, 'MCO'],
  [/^(medio izquierdo|interior izquierdo|volante izquierdo|mi|lm)$/, 'MI'],
  [/^(medio derecho|interior derecho|volante derecho|md|rm)$/, 'MD'],
  [/^(extremo izquierdo|ei|lw)$/, 'EI'],
  [/^(extremo derecho|ed|rw)$/, 'ED'],
  [/^(segundo delantero|sd|ss)$/, 'SD'],
  [/^(delantero|delantero centro|punta|ariete|dc|st|cf)$/, 'DC'],
];

export function normalizePosition(value: unknown): string {
  const text = normalizeHeader(value);
  if (!text) return '';
  const match = POSITION_WORDS.find(([pattern]) => pattern.test(text));
  return match ? match[1] : text.toUpperCase();
}

export function normalizeFoot(value: unknown): 'LEFT' | 'RIGHT' | 'BOTH' | 'UNKNOWN' {
  const text = normalizeHeader(value);
  if (!text) return 'UNKNOWN';
  if (/^(ambidiestro|ambidiestra|ambos|ambas|both|a)$/.test(text)) return 'BOTH';
  if (/^(zurdo|zurda|izquierdo|izquierda|izq|left|i|l|z)$/.test(text)) return 'LEFT';
  if (/^(diestro|diestra|derecho|derecha|der|right|d|r)$/.test(text)) return 'RIGHT';
  return 'UNKNOWN';
}

const LATERALIDAD: Record<string, string> = { RIGHT: 'DIESTRO', LEFT: 'ZURDO', BOTH: 'AMBIDIESTRO' };

const pad = (n: number) => String(n).padStart(2, '0');
const toIsoDate = (y: number, m: number, d: number) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
};

export function parseBirthDate(value: ImportCell): { date: string | null; year: number | null } {
  if (value === null || value === undefined || value === '') return { date: null, year: null };
  if (value instanceof Date && !isNaN(value.getTime())) {
    const y = value.getUTCFullYear();
    return { date: toIsoDate(y, value.getUTCMonth() + 1, value.getUTCDate()), year: y };
  }
  if (typeof value === 'number') {
    if (value >= 1900 && value <= 2100) return { date: null, year: Math.trunc(value) };
    // Fecha serial de Excel (días desde 1899-12-30).
    if (value > 0) return parseBirthDate(new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86400000));
    return { date: null, year: null };
  }
  const text = String(value).trim();
  let m = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) {
    const date = toIsoDate(+m[1], +m[2], +m[3]);
    return { date, year: date ? +m[1] : null };
  }
  m = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
  if (m) {
    let y = +m[3];
    if (m[3].length === 2) y += y > (new Date().getFullYear() % 100) ? 1900 : 2000;
    const date = toIsoDate(y, +m[2], +m[1]);
    return { date, year: date ? y : null };
  }
  m = text.match(/^(\d{4})$/);
  if (m) return { date: null, year: +m[1] };
  return { date: null, year: null };
}

const cellText = (value: ImportCell): string => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  // Excel copiado del móvil suele traer marcas de dirección invisibles (U+200E, U+202C...).
  return String(value).replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
};

const cellNumber = (value: ImportCell): number | null => {
  if (typeof value === 'number') return value;
  const parsed = Number(cellText(value).replace(',', '.').replace(/[^0-9.]/g, ''));
  return cellText(value) && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

const titleCase = (value: string) =>
  value.toLocaleLowerCase('es').replace(/(^|[\s-])(\p{L})/gu, (_, sep, ch) => sep + ch.toLocaleUpperCase('es'));

const NATIONALITY_CODES: Record<string, string> = {
  ES: 'España', PT: 'Portugal', FR: 'Francia', IT: 'Italia', DE: 'Alemania', GB: 'Reino Unido', UK: 'Reino Unido',
  UA: 'Ucrania', RU: 'Rusia', RO: 'Rumanía', MA: 'Marruecos', AR: 'Argentina', BR: 'Brasil', CO: 'Colombia',
  VE: 'Venezuela', UY: 'Uruguay', PY: 'Paraguay', PE: 'Perú', CL: 'Chile', EC: 'Ecuador', MX: 'México',
  CU: 'Cuba', DO: 'República Dominicana', BO: 'Bolivia', US: 'Estados Unidos', CN: 'China', SN: 'Senegal',
};

export function normalizeNationality(value: ImportCell): string | null {
  const text = cellText(value);
  if (!text) return null;
  const code = text.toUpperCase();
  if (NATIONALITY_CODES[code]) return NATIONALITY_CODES[code];
  return /^[A-Z]{2,3}$/.test(code) ? code : titleCase(text);
}

// Título encima de las cabeceras con formato "CLUB _ EQUIPO" (o "CLUB - EQUIPO").
export function parseSheetTitle(rows: ImportCell[][], headerIndex: number): { club: string | null; team: string | null } {
  for (let i = 0; i < headerIndex; i++) {
    const text = (rows[i] || []).map(cellText).find(Boolean);
    if (!text) continue;
    const match = text.match(/^(.+?)\s*(?:_|\s[-–—]\s)\s*(.+)$/);
    if (match) return { club: match[1].trim(), team: match[2].trim() };
  }
  return { club: null, team: null };
}

export interface ImportedPlayer {
  first_name: string;
  last_name: string;
  full_name: string;
  short_name: string;
  birth_date: string | null;
  birth_year: number | null;
  calculated_age: number | null;
  nationality: string | null;
  club_name: string;
  usual_number: string | null;
  main_position: string;
  secondary_positions: string[];
  dominant_foot: 'LEFT' | 'RIGHT' | 'BOTH' | 'UNKNOWN';
  lateralidad: string | null;
  approximate_height: number | null;
  approximate_weight: number | null;
  contact_own: string | null;
  contact_tutor1: string | null;
  area: string | null;
  // Equipo del club ("Cadete A"); se muestra como categoría del jugador.
  category_id: string | null;
}

export interface ImportRow {
  sheet: string;
  rowNumber: number;
  team: string | null;
  player: ImportedPlayer | null;
  errors: string[];
  warnings: string[];
  duplicate: boolean;
  // Hoja/equipo donde apareció antes el mismo jugador ("existente" si ya estaba en la BD).
  duplicateOf?: string;
}

export interface ImportSheetSummary {
  sheet: string;
  headerRowNumber: number;
  columns: ColumnMapping[];
  club: string | null;
  team: string | null;
  error?: string;
}

export interface ImportPreview {
  sheets: ImportSheetSummary[];
  rows: ImportRow[];
}

export const playerDedupeKey = (fullName: string, birthYear?: number | null) =>
  `${normalizeClubName(fullName)}|${birthYear || ''}`;

function buildPlayer(
  values: Partial<Record<ImportField, ImportCell>>,
  clubName: string,
  hasPositionColumn: boolean,
  errors: string[],
  warnings: string[],
): ImportedPlayer | null {
  let firstName = titleCase(cellText(values.first_name));
  let lastName = titleCase([cellText(values.last_name), cellText(values.last_name_2)].filter(Boolean).join(' '));
  let fullName = titleCase(cellText(values.full_name));

  if (fullName && !firstName) {
    // "Apellidos, Nombre" o "Nombre Apellidos".
    const [before, after] = fullName.split(',').map(s => s.trim());
    if (after) {
      firstName = after;
      lastName = lastName || before;
      fullName = `${after} ${before}`;
    } else {
      const parts = fullName.split(' ');
      firstName = parts[0];
      lastName = lastName || parts.slice(1).join(' ');
    }
  }
  if (!fullName) fullName = [firstName, lastName].filter(Boolean).join(' ');
  if (!firstName) {
    errors.push('Falta el nombre');
    return null;
  }

  const { date, year: dateYear } = parseBirthDate(values.birth_date ?? null);
  const explicitYear = parseBirthDate(values.birth_year ?? null).year;
  const birthYear = dateYear ?? explicitYear;
  if (cellText(values.birth_date) && !date && !dateYear) warnings.push(`Fecha no reconocida: "${cellText(values.birth_date)}"`);
  if (!birthYear) warnings.push('Sin fecha ni año de nacimiento');

  const foot = normalizeFoot(values.dominant_foot);
  if (cellText(values.dominant_foot) && foot === 'UNKNOWN') warnings.push(`Pie no reconocido: "${cellText(values.dominant_foot)}"`);

  const position = normalizePosition(values.main_position);
  if (hasPositionColumn && !position) warnings.push('Sin posición');

  const secondary = cellText(values.secondary_positions)
    .split(/[,;/|]+/)
    .map(normalizePosition)
    .filter(Boolean);

  return {
    first_name: firstName,
    last_name: lastName,
    full_name: fullName,
    short_name: titleCase(cellText(values.short_name)) || [firstName, lastName.split(' ')[0]].filter(Boolean).join(' '),
    birth_date: date,
    birth_year: birthYear,
    calculated_age: computeAge(date, birthYear) ?? null,
    nationality: normalizeNationality(values.nationality ?? null),
    club_name: formatClubName(cellText(values.club_name) || clubName),
    usual_number: cellText(values.usual_number) || null,
    main_position: position,
    secondary_positions: [...new Set(secondary)],
    dominant_foot: foot,
    lateralidad: LATERALIDAD[foot] ?? null,
    approximate_height: cellNumber(values.approximate_height),
    approximate_weight: cellNumber(values.approximate_weight),
    contact_own: cellText(values.contact_own) || null,
    contact_tutor1: cellText(values.contact_tutor1) || null,
    area: titleCase(cellText(values.area)) || null,
    category_id: null,
  };
}

// Edad tan alejada de la del equipo (2+ categorías por encima) que casi seguro
// es la fecha de un familiar: se descarta y se importa sin fecha.
const IMPLAUSIBLE_CATEGORY_GAP = 2;

function applyTeamRules(player: ImportedPlayer, team: string | null, teamCategory: string | null, warnings: string[]) {
  player.category_id = team;

  if (teamCategory && player.birth_year) {
    const ageCategory = calculateCategory(player.birth_year, player.birth_date);
    const gap = CATEGORY_ORDER.indexOf(ageCategory) - CATEGORY_ORDER.indexOf(teamCategory);
    if (gap >= IMPLAUSIBLE_CATEGORY_GAP) {
      warnings.push(`Fecha ${player.birth_date || player.birth_year} descartada: por edad sería ${ageCategory} en un equipo ${teamCategory}`);
      player.birth_date = null;
      player.birth_year = null;
      player.calculated_age = null;
    } else if (gap > 0) {
      warnings.push(`Por edad es ${ageCategory} y está en un equipo ${teamCategory}`);
    } else if (gap < 0 && teamCategory === 'SENIOR') {
      // Un juvenil que juega con el Senior sigue apareciendo como juvenil.
      player.category_id = ageCategory.charAt(0) + ageCategory.slice(1).toLocaleLowerCase('es');
      warnings.push(`Juega en ${team ?? 'Senior'}; se guarda como ${player.category_id} por edad`);
    }
  }

  // En fútbol 8 e infantiles el teléfono es de la familia; de cadete en adelante, del jugador.
  const category = teamCategory ?? calculateCategory(player.birth_year, player.birth_date);
  if (player.contact_own && !player.contact_tutor1 && (isF8Category(category) || category === 'INFANTIL')) {
    player.contact_tutor1 = player.contact_own;
    player.contact_own = null;
  }
}

// Clave de deduplicado -> fila donde se importa el jugador ('existente' si ya está en la BD).
type SeenPlayers = Map<string, ImportRow | 'existente'>;

function previewSheet(
  sheet: string,
  rows: ImportCell[][],
  defaultClubName: string,
  seen: SeenPlayers,
): { summary: ImportSheetSummary; rows: ImportRow[] } {
  const headerIndex = detectHeaderRow(rows);
  if (headerIndex < 0) {
    throw new Error('No se encontró la fila de cabeceras. Debe incluir al menos dos columnas reconocibles (p. ej. "Nombre" y "Apellidos").');
  }
  const columns = buildColumnMapping(rows[headerIndex]);
  if (!columns.some(c => c.field === 'first_name' || c.field === 'full_name')) {
    throw new Error('Falta una columna de nombre ("Nombre" o "Nombre completo").');
  }
  const title = parseSheetTitle(rows, headerIndex);
  const team = title.team || null;
  const teamCategory = categoryFromTeamLabel(team) ?? categoryFromTeamLabel(sheet);
  const hasPositionColumn = columns.some(c => c.field === 'main_position');

  const result: ImportRow[] = [];
  for (let i = headerIndex + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    if (row.every(cell => cellText(cell) === '')) continue;
    const values: Partial<Record<ImportField, ImportCell>> = {};
    for (const column of columns) {
      if (column.field) values[column.field] = row[column.index];
    }
    const errors: string[] = [];
    const warnings: string[] = [];
    const player = buildPlayer(values, title.club || defaultClubName, hasPositionColumn, errors, warnings);
    const importRow: ImportRow = { sheet, rowNumber: i + 1, team, player, errors, warnings, duplicate: false };
    if (player) {
      applyTeamRules(player, team, teamCategory, warnings);
      const key = playerDedupeKey(player.full_name, player.birth_year);
      const first = seen.get(key);
      if (first === undefined) {
        seen.set(key, importRow);
      } else {
        importRow.duplicate = true;
        if (first === 'existente') {
          importRow.duplicateOf = 'existente';
        } else {
          importRow.duplicateOf = first.team || first.sheet;
          // Juega en varios equipos: "Cadete A / Cadete B".
          const firstPlayer = first.player!;
          const teams = (firstPlayer.category_id || '').split(' / ').filter(Boolean);
          if (team && !teams.includes(team)) firstPlayer.category_id = [...teams, team].join(' / ');
        }
      }
    }
    result.push(importRow);
  }
  return {
    summary: { sheet, headerRowNumber: headerIndex + 1, columns, club: title.club, team },
    rows: result,
  };
}

/**
 * Convierte una o varias hojas Excel en jugadores listos para insertar.
 * `existingKeys` son las claves (playerDedupeKey) de los jugadores que ya
 * tiene el club, para marcar duplicados y no importarlos dos veces. Un mismo
 * jugador repetido en varias hojas solo se importa la primera vez.
 */
export function buildWorkbookPreview(
  sheets: { sheet: string; data: ImportCell[][] }[],
  defaultClubName: string,
  existingKeys: Set<string> = new Set(),
): ImportPreview {
  const seen: SeenPlayers = new Map([...existingKeys].map(key => [key, 'existente'] as [string, 'existente']));
  const preview: ImportPreview = { sheets: [], rows: [] };
  for (const { sheet, data } of sheets) {
    try {
      const result = previewSheet(sheet, data, defaultClubName, seen);
      preview.sheets.push(result.summary);
      preview.rows.push(...result.rows);
    } catch (err) {
      if (sheets.length === 1) throw err;
      preview.sheets.push({ sheet, headerRowNumber: 0, columns: [], club: null, team: null, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return preview;
}

export function buildImportPreview(
  rows: ImportCell[][],
  defaultClubName: string,
  existingKeys: Set<string> = new Set(),
): ImportPreview {
  return buildWorkbookPreview([{ sheet: 'Hoja 1', data: rows }], defaultClubName, existingKeys);
}