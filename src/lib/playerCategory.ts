import type { Player } from '../types';
import { calculateCategory } from './utils';

// Categorías de la más joven a la más veterana, con los nombres de calculateCategory.
export const CATEGORY_ORDER = ['MINIS', 'PRE-BENJAMÍN', 'BENJAMÍN', 'ALEVÍN', 'INFANTIL', 'CADETE', 'JUVENIL', 'SENIOR'];

const normalize = (value: unknown) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

// "Cadete A", "Xuvenil B", "Benxamín C", "F-SALA"... -> categoría por edad.
export function categoryFromTeamLabel(label: string | null | undefined): string | null {
  const text = normalize(label);
  if (!text) return null;
  if (/^preben[xj]amin/.test(text)) return 'PRE-BENJAMÍN';
  if (/^ben[xj]amin/.test(text)) return 'BENJAMÍN';
  if (/^alevin/.test(text)) return 'ALEVÍN';
  if (/^infantil/.test(text)) return 'INFANTIL';
  if (/^cadete/.test(text)) return 'CADETE';
  if (/^[xj]uvenil/.test(text)) return 'JUVENIL';
  if (/^(senior|aficionad|primeiro|primer)/.test(text)) return 'SENIOR';
  if (/^(minis|fsala|prealevin|bebe|chupeta)/.test(text)) return 'MINIS';
  return null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// En jugadores propios, category_id guarda el equipo del club ("Cadete A").
// Los valores técnicos antiguos (uuid o "cat-...") no se muestran.
export function getPlayerTeamLabel(player: Pick<Player, 'category_id'>): string | null {
  const value = (player.category_id || '').trim();
  if (!value || UUID_RE.test(value) || value.startsWith('cat-')) return null;
  return value;
}

// Categoría por edad; si no hay fecha, la del equipo.
export function getPlayerCategory(player: Pick<Player, 'birth_year' | 'birth_date' | 'category_id'>): string {
  const byAge = calculateCategory(player.birth_year, player.birth_date);
  if (byAge !== 'SIN REGISTRO') return byAge;
  return categoryFromTeamLabel(getPlayerTeamLabel(player)) ?? byAge;
}

// Texto de categoría a mostrar: el equipo si se conoce ("Cadete A"), si no la categoría.
export function getPlayerCategoryLabel(player: Pick<Player, 'birth_year' | 'birth_date' | 'category_id'>): string {
  return getPlayerTeamLabel(player) ?? getPlayerCategory(player);
}
