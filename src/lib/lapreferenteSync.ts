import { supabase } from './supabase';
import {
  isLaPreferenteSyncDue,
  normalizeLaPreferenteUrl,
  planCareerSync,
  type LaPreferentePlayer,
} from './lapreferente';

export interface LaPreferenteLinkedPlayer {
  id: string;
  lapreferente_url?: string | null;
  lapreferente_synced_at?: string | null;
}

export interface LaPreferenteSyncResult {
  playerId: string;
  syncedAt: string;
  currentSeason: string;
  inserted: number;
  updated: number;
  firstSync: boolean;
}

const MISSING_COLUMNS_MESSAGE = 'Falta preparar la base de datos. Ejecuta lapreferente_sync_migration.sql en Supabase.';

const explain = (error: { message?: string } | null) => {
  const message = error?.message || '';
  return /lapreferente_|external_ref/.test(message) ? MISSING_COLUMNS_MESSAGE : message || 'Error desconocido';
};

export async function fetchLaPreferente(url: string): Promise<LaPreferentePlayer> {
  const response = await fetch(`/api/lapreferente?url=${encodeURIComponent(url)}`);
  if (!(response.headers.get('content-type') || '').includes('application/json')) {
    throw new Error('El servidor no tiene activo el servicio de La Preferente. Reinicia «npm run dev» o despliega la versión nueva.');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.error || `Error ${response.status} al consultar La Preferente.`);
  return body as LaPreferentePlayer;
}

// Guarda (o borra, si url está vacía) el enlace de La Preferente del jugador.
export async function saveLaPreferenteUrl(playerId: string, rawUrl: string): Promise<string | null> {
  const trimmed = rawUrl.trim();
  const url = trimmed ? normalizeLaPreferenteUrl(trimmed) : null;
  if (trimmed && !url) throw new Error('Pega el enlace de la ficha del jugador en lapreferente.com (…/J123456/…).');
  const { error } = await supabase
    .from('players')
    .update(url ? { lapreferente_url: url } : { lapreferente_url: null, lapreferente_synced_at: null })
    .eq('id', playerId);
  if (error) throw new Error(explain(error));
  return url;
}

export async function syncPlayerFromLaPreferente(player: LaPreferenteLinkedPlayer): Promise<LaPreferenteSyncResult> {
  const url = normalizeLaPreferenteUrl(player.lapreferente_url);
  if (!url) throw new Error('El jugador no tiene un enlace válido de La Preferente.');

  const parsed = await fetchLaPreferente(url);
  const [existingResult, clubsResult] = await Promise.all([
    supabase.from('player_career_entries').select('id,season,team_name,external_ref').eq('player_id', player.id),
    supabase.from('clubs').select('id,name'),
  ]);
  if (existingResult.error) throw new Error(explain(existingResult.error));
  if (clubsResult.error) throw new Error(explain(clubsResult.error));

  const firstSync = !player.lapreferente_synced_at;
  const plan = planCareerSync(parsed, existingResult.data || [], clubsResult.data || [], firstSync);

  // Si aún no se ha ejecutado career_starts_migration.sql, se guarda todo salvo las titularidades.
  let includeStarts = true;
  const writeRows = async (write: (strip: boolean) => PromiseLike<{ error: { message?: string } | null }>) => {
    let { error } = await write(!includeStarts);
    if (error && includeStarts && /matches_started/.test(error.message || '')) {
      includeStarts = false;
      ({ error } = await write(true));
    }
    if (error) throw new Error(explain(error));
  };
  const strip = <T extends { matches_started?: number | null }>(payload: T, remove: boolean) => {
    if (!remove) return payload;
    const { matches_started: _omit, ...rest } = payload;
    return rest;
  };

  if (plan.inserts.length > 0) {
    await writeRows(remove => supabase
      .from('player_career_entries')
      .insert(plan.inserts.map(payload => ({ ...strip(payload, remove), player_id: player.id }))));
  }
  for (const { id, payload } of plan.updates) {
    await writeRows(remove => supabase.from('player_career_entries').update(strip(payload, remove)).eq('id', id));
  }

  const syncedAt = new Date().toISOString();
  const { error } = await supabase.from('players').update({ lapreferente_synced_at: syncedAt }).eq('id', player.id);
  if (error) throw new Error(explain(error));

  return {
    playerId: player.id,
    syncedAt,
    currentSeason: plan.currentSeason,
    inserted: plan.inserts.length,
    updated: plan.updates.length,
    firstSync,
  };
}

// Actualización semanal: jugadores vinculados que no se han sincronizado desde el último lunes.
// Va de uno en uno y con pausa para no saturar La Preferente.
export async function syncDueLaPreferentePlayers(
  players: LaPreferenteLinkedPlayer[],
  onSynced?: (result: LaPreferenteSyncResult) => void,
  options: { force?: boolean } = {},
): Promise<{ synced: LaPreferenteSyncResult[]; failed: { playerId: string; error: string }[] }> {
  const due = players.filter(p => p.lapreferente_url && (options.force || isLaPreferenteSyncDue(p.lapreferente_synced_at)));
  const synced: LaPreferenteSyncResult[] = [];
  const failed: { playerId: string; error: string }[] = [];
  for (const [index, player] of due.entries()) {
    if (index > 0) await new Promise(resolve => setTimeout(resolve, 1500));
    try {
      const result = await syncPlayerFromLaPreferente(player);
      synced.push(result);
      onSynced?.(result);
    } catch (error) {
      failed.push({ playerId: player.id, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { synced, failed };
}
