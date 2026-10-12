BEGIN;

CREATE OR REPLACE FUNCTION public.enforce_client_user_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_plan_type TEXT;
  v_max_users INT;
  v_current_count INT;
BEGIN
  IF NEW.club_id IS NULL OR NEW.active IS DISTINCT FROM true OR NEW.role = 'SUPERADMIN' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.club_id IS NOT DISTINCT FROM NEW.club_id
      AND OLD.active = true AND OLD.role <> 'SUPERADMIN' THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT plan_type INTO v_plan_type
  FROM public.clients
  WHERE id = NEW.club_id
  FOR UPDATE;

  IF NOT FOUND OR v_plan_type NOT IN ('particular', 'basico', 'premium') OR v_plan_type IS NULL THEN
    RAISE EXCEPTION 'No se pudo comprobar el plan contratado del club.';
  END IF;

  IF v_plan_type = 'premium' THEN
    RETURN NEW;
  END IF;

  v_max_users := CASE v_plan_type WHEN 'particular' THEN 1 WHEN 'basico' THEN 9 END;

  SELECT COUNT(*) INTO v_current_count
  FROM public.profiles
  WHERE club_id = NEW.club_id
    AND active = true
    AND role <> 'SUPERADMIN'
    AND id IS DISTINCT FROM NEW.id
    AND (NEW.user_id IS NULL OR user_id IS DISTINCT FROM NEW.user_id);

  IF v_current_count >= v_max_users THEN
    RAISE EXCEPTION 'Limite de usuarios alcanzado: el plan "%" permite un maximo de % usuario(s) activo(s) por club.', v_plan_type, v_max_users;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
DECLARE
  legacy_trigger RECORD;
BEGIN
  FOR legacy_trigger IN
    SELECT trigger.tgname
    FROM pg_catalog.pg_trigger AS trigger
    JOIN pg_catalog.pg_proc AS function ON function.oid = trigger.tgfoid
    WHERE trigger.tgrelid = 'public.profiles'::regclass
      AND NOT trigger.tgisinternal
      AND trigger.tgname <> 'trg_enforce_client_user_limit'
      AND function.prosrc LIKE '%el plan para%'
      AND function.prosrc LIKE '%usuario/s%'
      AND function.prosrc LIKE '%basico%'
  LOOP
    EXECUTE format('DROP TRIGGER %I ON public.profiles', legacy_trigger.tgname);
    RAISE NOTICE 'Sustituido trigger antiguo de limite de usuarios: %', legacy_trigger.tgname;
  END LOOP;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_client_user_limit ON public.profiles;
CREATE TRIGGER trg_enforce_client_user_limit
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_client_user_limit();

COMMIT;