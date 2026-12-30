-- ============================================================================
-- MIGRACIÓN: Permiso individual para ver el autor del alta de un jugador
-- ----------------------------------------------------------------------------
-- Añade `profiles.can_view_insertion_author`. Solo un SUPERADMIN puede
-- concederlo o retirarlo, a cualquier usuario activo de cualquier rol:
-- permite leer el evento `player_created` de `scouting_activity` de su propio
-- cliente ("Alta original: <nombre> · <fecha>" en la ficha del jugador).
--
-- Aplicar DESPUÉS de tenant_isolation_migration.sql. Idempotente.
-- Si se vuelve a ejecutar tenant_isolation_migration.sql (elimina todas las
-- políticas de scouting_activity), hay que volver a ejecutar esta migración.
-- ============================================================================
BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS can_view_insertion_author boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION app_private.can_view_insertion_author(target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT app_private.is_superadmin() OR (target IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles WHERE user_id = auth.uid()
      AND active IS TRUE AND club_id = target
      AND can_view_insertion_author IS TRUE));
$$;

CREATE OR REPLACE FUNCTION app_private.guard_insertion_author_permission()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role'
     OR (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin'))
     OR app_private.is_superadmin() THEN
    RETURN NEW;
  END IF;
  IF NEW.can_view_insertion_author IS DISTINCT FROM
     (CASE WHEN TG_OP = 'UPDATE' THEN OLD.can_view_insertion_author ELSE false END) THEN
    RAISE EXCEPTION 'Solo el SUPERADMIN puede conceder el permiso de ver el autor del alta.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION app_private.can_view_insertion_author(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION app_private.guard_insertion_author_permission() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.can_view_insertion_author(uuid) TO authenticated, service_role;

DROP TRIGGER IF EXISTS guard_insertion_author_permission ON public.profiles;
CREATE TRIGGER guard_insertion_author_permission BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION app_private.guard_insertion_author_permission();

-- Permisiva y limitada a altas de jugador; la política restrictiva
-- tenant_boundary sigue impidiendo leer actividad de otros clientes.
DROP POLICY IF EXISTS insertion_author_read ON public.scouting_activity;
CREATE POLICY insertion_author_read ON public.scouting_activity
  FOR SELECT TO authenticated
  USING (event_type = 'player_created' AND app_private.can_view_insertion_author(client_id));

COMMIT;
