import type { Client, Player } from '../types';
import { normalizeClubName } from './clubNames';

export type PlayerOwnership = 'ALL' | 'OWN' | 'EXTERNAL';

// Clubes (filiales, convenios...) cuyos jugadores cuentan como propios de un
// cliente aunque su nombre no coincida con el del cliente. Clave: nombre del
// cliente normalizado con normalizeClubName.
const OWN_CLUB_ALIASES: Record<string, string[]> = {
  'UD SANTA MARINA': ['SANTA MARINA', 'CABRAL'],
};

export function getOwnClubNames(client?: Pick<Client, 'name'> | null): string[] {
  const clientName = normalizeClubName(client?.name || '');
  if (!clientName) return [];
  return [...new Set([clientName, ...(OWN_CLUB_ALIASES[clientName] || []).map(normalizeClubName)])];
}

// Un jugador es propio si su club coincide con alguno de los nombres propios,
// también cuando aparece como palabra completa ("UD CABRAL" o "CABRAL B").
export function isOwnClubName(clubName: string | null | undefined, ownClubNames: string[]): boolean {
  const club = normalizeClubName(clubName || '');
  if (!club) return false;
  return ownClubNames.some(name => name && ` ${club} `.includes(` ${name} `));
}

export function isOwnPlayer(player: Pick<Player, 'club_name'>, ownClubNames: string[]): boolean {
  return isOwnClubName(player.club_name, ownClubNames);
}

export function matchesOwnership(
  player: Pick<Player, 'club_name'>,
  ownership: PlayerOwnership,
  ownClubNames: string[],
): boolean {
  if (ownership === 'ALL') return true;
  const own = isOwnPlayer(player, ownClubNames);
  return ownership === 'OWN' ? own : !own;
}
