import { supabase } from './supabase';
import { FUTGAL_URL_HELP, isFutgalSyncDue, normalizeFutgalUrl, type FutgalPlayerStats } from './futgal';

export interface FutgalLinkedPlayer {
  id: string;
  futgal_url?: string | null;
  futgal_synced_at?: string | null;
}

export interface FutgalSyncResult {
  playerId: string;
  syncedAt: string;
  stats: FutgalPlayerStats;
}

const MISSING_COLUMNS_MESSAGE = 'Falta preparar la base de datos. Ejecuta futgal_sync_migration.sql en Supabase.';

const explain = (error: { message?: string } | null) => {
  const message = error?.message || '';
  return /futgal_/.test(message) ? MISSING_COLUMNS_MESSAGE : message || 'Error desconocido';
};

export async function fetchFutgal(url: string): Promise<FutgalPlayerStats> {
  const response = await fetch(`/api/futgal?url=${encodeURIComponent(url)}`);
  if (!(response.headers.get('content-type') || '').includes('application/json')) {
    throw new Error('El servidor no tiene activo el servicio de Futgal. Reinicia «npm run dev» o despliega la versión nueva.');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.error || `Error ${response.status} al consultar Futgal.`);
  return body as FutgalPlayerStats;
}

// Guarda (o borra, si url está vacía) el enlace de Futgal del jugador. Al borrarlo se quitan también sus estadísticas.
export async function saveFutgalUrl(playerId: string, rawUrl: string): Promise<string | null> {
  const trimmed = rawUrl.trim();
  const url = trimmed ? normalizeFutgalUrl(trimmed) : null;
  if (trimmed && !url) throw new Error(FUTGAL_URL_HELP);
  const { error } = await supabase
    .from('players')
    .update(url ? { futgal_url: url } : { futgal_url: null, futgal_synced_at: null, futgal_stats: null })
    .eq('id', playerId);
  if (error) throw new Error(explain(error));
  return url;
}

export async function syncPlayerFromFutgal(player: FutgalLinkedPlayer): Promise<FutgalSyncResult> {
  const url = normalizeFutgalUrl(player.futgal_url);
  if (!url) throw new Error('El jugador no tiene un enlace válido de Futgal.');
  const syncedAt = new Date().toISOString();
  const stats = { ...(await fetchFutgal(url)), fetchedAt: syncedAt };
  const { error } = await supabase
    .from('players')
    .update({ futgal_stats: stats, futgal_synced_at: syncedAt })
    .eq('id', player.id);
  if (error) throw new Error(explain(error));
  return { playerId: player.id, syncedAt, stats };
}

// Actualización semanal (tras la jornada del fin de semana): jugadores vinculados no actualizados
// desde el último lunes. De uno en uno y con pausa para no saturar Futgal.
export async function syncDueFutgalPlayers(
  players: FutgalLinkedPlayer[],
  onSynced?: (result: FutgalSyncResult) => void,
  options: { force?: boolean } = {},
): Promise<{ synced: FutgalSyncResult[]; failed: { playerId: string; error: string }[] }> {
  const due = players.filter(p => p.futgal_url && (options.force || isFutgalSyncDue(p.futgal_synced_at)));
  const synced: FutgalSyncResult[] = [];
  const failed: { playerId: string; error: string }[] = [];
  for (const [index, player] of due.entries()) {
    if (index > 0) await new Promise(resolve => setTimeout(resolve, 1500));
    try {
      const result = await syncPlayerFromFutgal(player);
      synced.push(result);
      onSynced?.(result);
    } catch (error) {
      failed.push({ playerId: player.id, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { synced, failed };
}
