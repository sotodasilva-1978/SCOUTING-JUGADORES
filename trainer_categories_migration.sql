-- Ejecutar en el SQL Editor de Supabase antes de publicar esta versión.
-- Conserva la categoría anterior y permite varias categorías por entrenador.
BEGIN;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS category_ids TEXT[];

UPDATE public.profiles
SET category_ids = CASE
  WHEN role = 'ENTREN' AND NULLIF(category_id, '') IS NOT NULL THEN ARRAY[category_id]
  ELSE ARRAY[]::TEXT[]
END
WHERE category_ids IS NULL;

ALTER TABLE public.profiles ALTER COLUMN category_ids SET DEFAULT ARRAY[]::TEXT[];
ALTER TABLE public.profiles ALTER COLUMN category_ids SET NOT NULL;

-- La asignación de categorías y los cambios de rol/club son administrativos,
-- incluso si una política antigua permite al usuario actualizar su perfil.
CREATE OR REPLACE FUNCTION public.guard_trainer_category_assignment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor public.profiles%ROWTYPE;
  needs_admin BOOLEAN;
BEGIN
  IF TG_OP = 'INSERT' THEN
    needs_admin := NEW.role <> 'SCOUT' OR cardinality(NEW.category_ids) > 0
      OR NULLIF(NEW.category_id, '') IS NOT NULL;
  ELSE
    needs_admin := NEW.category_ids IS DISTINCT FROM OLD.category_ids
      OR NEW.category_id IS DISTINCT FROM OLD.category_id
      OR NEW.role IS DISTINCT FROM OLD.role
      OR NEW.club_id IS DISTINCT FROM OLD.club_id;
  END IF;

  -- Las operaciones de mantenimiento desde SQL o service_role siguen disponibles.
  IF needs_admin AND session_user NOT IN ('postgres', 'supabase_admin')
     AND COALESCE(auth.role(), '') <> 'service_role' THEN
    SELECT * INTO actor FROM public.profiles WHERE user_id = auth.uid() LIMIT 1;
    IF actor.id IS NULL OR actor.active IS NOT TRUE
       OR actor.role NOT IN ('ADMIN', 'SUPERADMIN') THEN
      RAISE EXCEPTION 'Solo un administrador puede asignar categorías o cambiar el rol.' USING ERRCODE = '42501';
    END IF;
    IF actor.role <> 'SUPERADMIN' THEN
      IF NEW.club_id IS DISTINCT FROM actor.club_id OR NEW.role = 'SUPERADMIN' THEN
        RAISE EXCEPTION 'Solo puedes gestionar usuarios de tu club.' USING ERRCODE = '42501';
      END IF;
      IF TG_OP = 'UPDATE' THEN
        IF OLD.club_id IS DISTINCT FROM actor.club_id OR OLD.role = 'SUPERADMIN' THEN
          RAISE EXCEPTION 'Solo puedes gestionar usuarios de tu club.' USING ERRCODE = '42501';
        END IF;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_trainer_category_assignment ON public.profiles;
CREATE TRIGGER guard_trainer_category_assignment
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.guard_trainer_category_assignment();

-- Las políticas restrictivas se combinan con las políticas existentes: una
-- política antigua con USING (true) no puede abrir otras categorías.
-- La edad se calcula igual que en calculateCategory: año actual - nacimiento.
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

CREATE OR REPLACE FUNCTION public.trainer_can_access_player(target_player UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor public.profiles%ROWTYPE;
BEGIN
  SELECT * INTO actor FROM public.profiles WHERE user_id = auth.uid() LIMIT 1;
  IF actor.id IS NULL OR actor.active IS NOT TRUE THEN RETURN FALSE; END IF;
  IF actor.role <> 'ENTREN' THEN RETURN TRUE; END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.players p WHERE p.id = target_player
      AND public.trainer_can_access_category(p.owner_club_id, p.birth_year, p.birth_date)
  );
END;
$$;

ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS trainer_category_scope ON public.players;
CREATE POLICY trainer_category_scope ON public.players AS RESTRICTIVE FOR ALL TO PUBLIC
USING (public.trainer_can_access_category(owner_club_id, birth_year, birth_date))
WITH CHECK (public.trainer_can_access_category(owner_club_id, birth_year, birth_date));

-- Las tablas opcionales se protegen si están instaladas.
DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['reports', 'videos', 'player_career_entries', 'player_contacts'] LOOP
    IF to_regclass('public.' || table_name) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
      EXECUTE format('DROP POLICY IF EXISTS trainer_category_scope ON public.%I', table_name);
      EXECUTE format(
        'CREATE POLICY trainer_category_scope ON public.%I AS RESTRICTIVE FOR ALL TO PUBLIC
         USING (public.trainer_can_access_player(player_id))
         WITH CHECK (public.trainer_can_access_player(player_id))', table_name
      );
    END IF;
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
