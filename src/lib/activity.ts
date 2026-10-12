import { supabase } from './supabase';

const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export type ActivityType = 'player_created' | 'player_updated' | 'report_saved' | 'match_created' | 'video_saved';

export async function recordActivity(input: {
  clientId: string | null;
  actorId: string;
  actorName: string;
  eventType: ActivityType;
  entityType: 'jugador' | 'informe' | 'partido' | 'vídeo';
  entityId: string;
  entityLabel: string;
}) {
  if (!input.clientId || !isUuid(input.clientId) || !isUuid(input.actorId) || !isUuid(input.entityId)) return;

  const { error } = await supabase.from('scouting_activity').insert({
    client_id: input.clientId,
    actor_user_id: input.actorId,
    actor_name: input.actorName || 'Usuario',
    event_type: input.eventType,
    entity_type: input.entityType,
    entity_id: input.entityId,
    entity_label: input.entityLabel,
  });
  if (error) console.warn('No se pudo registrar la actividad. Comprueba la migración de seguimiento:', error.message);
}

export async function recordFirstPlayerOpen(input: {
  clientId: string | null;
  actorId: string;
  actorName: string;
  playerId: string;
}) {
  if (!input.clientId || !isUuid(input.clientId) || !isUuid(input.actorId) || !isUuid(input.playerId)) return;

  const { error } = await supabase.from('player_first_opens').upsert({
    client_id: input.clientId,
    player_id: input.playerId,
    actor_user_id: input.actorId,
    actor_name: input.actorName || 'Usuario',
  }, { onConflict: 'player_id', ignoreDuplicates: true });
  if (error) console.warn('No se pudo registrar la primera apertura. Comprueba la migración de seguimiento:', error.message);
}
