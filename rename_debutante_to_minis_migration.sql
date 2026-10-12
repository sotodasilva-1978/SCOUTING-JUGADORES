-- Ejecutar en el SQL Editor de Supabase al publicar el cambio de categoría.
-- Actualiza los permisos ya asignados y alinea la política RLS con la app.
BEGIN;

UPDATE public.profiles
SET category_ids = ARRAY(
  SELECT DISTINCT CASE WHEN category = 'DEBUTANTE' THEN 'MINIS' ELSE category END
  FROM unnest(category_ids) AS categories(category)
  ORDER BY 1
)
WHERE category_ids @> ARRAY['DEBUTANTE']::TEXT[];

UPDATE public.profiles
SET category_id = 'MINIS'
WHERE category_id = 'DEBUTANTE';

CREATE OR REPLACE FUNCTION public.trainer_can_access_category(
  player_owner UUID, player_birth_year INTEGER, player_birth_date DATE
)
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor public.profiles%ROWTYPE;
  birth_year INTEGER;
  age INTEGER;
  category TEXT;
BEGIN
  SELECT * INTO actor FROM public.profiles WHERE user_id = auth.uid() LIMIT 1;
  IF actor.id IS NULL OR actor.active IS NOT TRUE THEN RETURN FALSE; END IF;
  IF actor.role <> 'ENTREN' THEN RETURN TRUE; END IF;
  IF actor.club_id IS NULL OR player_owner IS DISTINCT FROM actor.club_id THEN RETURN FALSE; END IF;
  birth_year := COALESCE(player_birth_year, EXTRACT(YEAR FROM player_birth_date)::INTEGER);
  IF birth_year IS NULL OR birth_year = 0 THEN RETURN FALSE; END IF;
  age := EXTRACT(YEAR FROM timezone('Europe/Madrid', now()))::INTEGER - birth_year;
  category := CASE
    WHEN age >= 19 THEN 'SENIOR'
    WHEN age >= 16 THEN 'JUVENIL'
    WHEN age >= 14 THEN 'CADETE'
    WHEN age >= 12 THEN 'INFANTIL'
    WHEN age >= 10 THEN 'ALEVÍN'
    WHEN age >= 8 THEN 'BENJAMÍN'
    WHEN age >= 6 THEN 'PRE-BENJAMÍN'
    ELSE 'MINIS'
  END;
  RETURN category = ANY(actor.category_ids);
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;