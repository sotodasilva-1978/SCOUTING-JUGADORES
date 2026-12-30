import type { Player } from '../types';
import { normalizeClubName } from './clubNames';
import { getPlayerCategory } from './playerCategory';
import { matchesOwnership, type PlayerOwnership } from './ownPlayers';
import { POSITION_ORDER } from './utils';

export type PlayerSortConfig = { key: string; direction: 'asc' | 'desc' } | null;

export interface PlayerListFilters {
  ownershipFilter: PlayerOwnership;
  searchTerm: string;
  statusFilter: string;
  posFilter: string;
  catFilter: string;
  clubFilter: string;
  ratingFilter: string;
  sortConfig: PlayerSortConfig;
  birthYearFrom?: string;
  birthYearTo?: string;
}

export const PLAYER_STATUS_OPTIONS = ['ALL', 'NEW', 'PRIORITY', 'TRACKING', 'DISCARDED', 'OBSERVED', 'INTERESTING', 'VERY_INTERESTING', 'CONTACTED', 'ON_TRIAL', 'SIGNED', 'NOT_AVAILABLE'];
export const RATING_FILTER_OPTIONS = ['ALL', '4+', '3-4', '3-'];

export function ratingFilterLabel(value: string): string {
  if (value === 'ALL') return 'Todos';
  if (value === '4+') return 'Excelente (4+)';
  if (value === '3-4') return 'Bueno (3-4)';
  return 'A mejorar (<3)';
}

export const PLAYER_SORT_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Sin orden' },
  { value: 'full_name:asc', label: 'Nombre A-Z' },
  { value: 'full_name:desc', label: 'Nombre Z-A' },
  { value: 'birth_year:desc', label: 'Más jóvenes' },
  { value: 'birth_year:asc', label: 'Más mayores' },
  { value: 'global_rating:desc', label: 'Mejor rating' },
  { value: 'category:asc', label: 'Categoría' },
  { value: 'main_position:asc', label: 'Posición' },
  { value: 'club_name:asc', label: 'Equipo' },
];

const STATUS_ALIASES: Record<string, string[]> = {
  PRIORITY: ['PRIORITY', 'PRIORIDAD'],
  TRACKING: ['TRACKING', 'EN_SEGUIMIENTO'],
  INTERESTING: ['INTERESTING', 'INTERESANTE', 'VERY_INTERESTING', 'MUY_INTERESANTE'],
};

export function filterAndSortPlayers(players: Player[], filters: PlayerListFilters, ownClubNames: string[]): Player[] {
  const { ownershipFilter, searchTerm, statusFilter, posFilter, catFilter, clubFilter, ratingFilter, sortConfig } = filters;
  let yearFrom = filters.birthYearFrom && filters.birthYearFrom !== 'ALL' ? Number(filters.birthYearFrom) : null;
  let yearTo = filters.birthYearTo && filters.birthYearTo !== 'ALL' ? Number(filters.birthYearTo) : null;
  if (yearFrom !== null && yearTo !== null && yearFrom > yearTo) [yearFrom, yearTo] = [yearTo, yearFrom];
  const allowedStatuses = STATUS_ALIASES[statusFilter] ?? [statusFilter];
  const term = searchTerm.toLowerCase();

  const result = players.filter(Boolean).filter(p => {
    const pClubName = p.club_name || '';
    const matchesSearch = (p.full_name || '').toLowerCase().includes(term) ||
      pClubName.toLowerCase().includes(term) ||
      (p.main_position || '').toLowerCase().includes(term);
    const matchesStatus = statusFilter === 'ALL' || allowedStatuses.includes(p.status || '');
    const matchesPos = posFilter === 'ALL' || p.main_position === posFilter;
    const matchesCat = catFilter === 'ALL' || getPlayerCategory(p) === catFilter;
    const matchesClub = clubFilter === 'ALL' || normalizeClubName(pClubName) === normalizeClubName(clubFilter);
    if (!matchesOwnership(p, ownershipFilter, ownClubNames)) return false;
    if (yearFrom !== null || yearTo !== null) {
      const year = Number(p.birth_year);
      if (!year) return false;
      if (yearFrom !== null && year < yearFrom) return false;
      if (yearTo !== null && year > yearTo) return false;
    }

    let matchesRating = true;
    if (ratingFilter !== 'ALL') {
      const rating = p.global_rating || 0;
      if (ratingFilter === '4+') matchesRating = rating >= 4;
      else if (ratingFilter === '3-4') matchesRating = rating >= 3 && rating < 4;
      else if (ratingFilter === '3-') matchesRating = rating < 3;
    }

    return matchesSearch && matchesStatus && matchesPos && matchesCat && matchesRating && matchesClub;
  });

  if (sortConfig) {
    result.sort((a, b) => {
      let aValue: any = a[sortConfig.key as keyof Player];
      let bValue: any = b[sortConfig.key as keyof Player];

      if (sortConfig.key === 'age') {
        aValue = a.birth_year || 0;
        bValue = b.birth_year || 0;
      } else if (sortConfig.key === 'category') {
        aValue = getPlayerCategory(a);
        bValue = getPlayerCategory(b);
      } else if (sortConfig.key === 'main_position') {
        aValue = POSITION_ORDER[a.main_position] || 99;
        bValue = POSITION_ORDER[b.main_position] || 99;
      }

      if (aValue === undefined || aValue === null) return 1;
      if (bValue === undefined || bValue === null) return -1;

      if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
  }

  return result;
}
