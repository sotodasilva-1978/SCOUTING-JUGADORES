-- Vinculación de jugadores con su ficha de lapreferente.com y actualización semanal.
-- Solo AÑADE columnas vacías: no modifica ni borra datos existentes.

-- Enlace a la ficha del jugador y fecha de la última actualización.
ALTER TABLE players ADD COLUMN IF NOT EXISTS lapreferente_url TEXT;
ALTER TABLE players ADD COLUMN IF NOT EXISTS lapreferente_synced_at TIMESTAMPTZ;

-- Marca las filas de trayectoria que vienen de La Preferente (NULL = introducida a mano).
-- Formato: lapreferente:<IDequipo>:<temporada>
ALTER TABLE player_career_entries ADD COLUMN IF NOT EXISTS external_ref TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_player_career_entries_external_ref
  ON player_career_entries(player_id, external_ref)
  WHERE external_ref IS NOT NULL;

-- Que la API de Supabase reconozca las columnas nuevas al momento.
NOTIFY pgrst, 'reload schema';
