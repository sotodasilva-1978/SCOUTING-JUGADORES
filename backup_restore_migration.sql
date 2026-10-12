-- ============================================================
-- MIGRACIÓN: restauración de copias de seguridad desde la app
-- Ejecutar una vez en: Supabase Dashboard > SQL Editor > New Query
--
-- Crea la función `restore_backup_rows`, que la app usa en
-- Plataforma → Copias de seguridad → Restaurar. Escribe las filas de la
-- copia saltándose las políticas RLS (así se restaura TODO, también las
-- tablas en las que normalmente no se puede editar), pero SOLO la puede
-- usar un usuario con rol SUPERADMIN (o la service key del script local).
--
-- No cambia ninguna tabla ni ningún dato existente. Idempotente.
-- Para quitarla: DROP FUNCTION IF EXISTS public.restore_backup_rows(text, jsonb);
-- ============================================================

CREATE OR REPLACE FUNCTION public.restore_backup_rows(p_table text, p_rows jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  allowed  text[] := ARRAY[
    'clients', 'clubs', 'teams', 'categories', 'rating_weights', 'profiles',
    'players', 'matches', 'player_career_entries', 'player_contacts',
    'reports', 'videos', 'history_logs', 'client_club_visibility'
  ];
  conflict text := 'id';
  cols     text;
  updates  text;
  affected integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' AND NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE user_id = auth.uid() AND role = 'SUPERADMIN' AND coalesce(active, true)
  ) THEN
    RAISE EXCEPTION 'Solo el SUPERADMIN puede restaurar copias de seguridad'
      USING ERRCODE = '42501';
  END IF;

  IF NOT (p_table = ANY (allowed)) THEN
    RAISE EXCEPTION 'Tabla no permitida en la restauración: %', p_table;
  END IF;

  IF to_regclass('public.' || quote_ident(p_table)) IS NULL THEN
    RAISE EXCEPTION 'La tabla % no existe', p_table USING ERRCODE = '42P01';
  END IF;

  IF jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) = 0 THEN
    RETURN 0;
  END IF;

  IF p_table = 'client_club_visibility' THEN
    conflict := 'client_id, club_id';
  END IF;

  -- Solo las columnas que existen en la tabla Y vienen en la copia
  -- (columnas antiguas de la copia se ignoran; las nuevas conservan su valor).
  SELECT string_agg(quote_ident(c.column_name), ', ' ORDER BY c.ordinal_position),
         string_agg(format('%1$I = EXCLUDED.%1$I', c.column_name), ', ' ORDER BY c.ordinal_position)
           FILTER (WHERE c.column_name <> 'id')
    INTO cols, updates
  FROM information_schema.columns c
  WHERE c.table_schema = 'public'
    AND c.table_name = p_table
    AND c.is_generated = 'NEVER'
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_rows) r WHERE r ? c.column_name);

  IF cols IS NULL THEN
    RETURN 0;
  END IF;

  EXECUTE format(
    'INSERT INTO public.%1$I (%2$s)
       SELECT %2$s FROM jsonb_populate_recordset(NULL::public.%1$I, $1)
     ON CONFLICT (%3$s) DO %4$s',
    p_table, cols, conflict,
    CASE WHEN updates IS NULL THEN 'NOTHING' ELSE 'UPDATE SET ' || updates END
  ) USING p_rows;

  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$;

REVOKE ALL ON FUNCTION public.restore_backup_rows(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restore_backup_rows(text, jsonb) TO authenticated, service_role;
