-- Titularidades por temporada (dato "PT" de La Preferente). Suplencias = PJ - PT.
-- Solo AÑADE una columna vacía: no modifica ni borra datos existentes.
ALTER TABLE player_career_entries
  ADD COLUMN IF NOT EXISTS matches_started INTEGER CHECK (matches_started >= 0);

NOTIFY pgrst, 'reload schema';
