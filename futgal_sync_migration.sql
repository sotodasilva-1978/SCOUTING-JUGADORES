-- Vinculación de jugadores con su ficha de estadísticas en futgal.es (RFGF) y actualización semanal.
-- Solo AÑADE columnas vacías: no modifica ni borra datos existentes.

-- Enlace a la ficha (NFG_EstadisticasJugador, con jugador y codacta), fecha de la última
-- actualización y estadísticas oficiales de la temporada/competición del enlace.
ALTER TABLE players ADD COLUMN IF NOT EXISTS futgal_url TEXT;
ALTER TABLE players ADD COLUMN IF NOT EXISTS futgal_synced_at TIMESTAMPTZ;
ALTER TABLE players ADD COLUMN IF NOT EXISTS futgal_stats JSONB;

-- Que la API de Supabase reconozca las columnas nuevas al momento.
NOTIFY pgrst, 'reload schema';
