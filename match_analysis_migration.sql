BEGIN;

ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS tactical_analysis jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.matches.tactical_analysis IS
  'Analisis tactico por equipo: sistemas base y variante, posiciones, jugadores destacados y notas por fase. Protegido por los permisos existentes del partido.';

COMMIT;

NOTIFY pgrst, 'reload schema';
