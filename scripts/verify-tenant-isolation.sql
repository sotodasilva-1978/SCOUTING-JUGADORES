-- Solo lectura de metadatos. Ejecutar despues de la migracion, con autorizacion.
-- Un resultado correcto NO sustituye las pruebas REST/Storage con dos clientes.
SELECT t.schemaname, t.tablename, c.relrowsecurity AS rls, c.relforcerowsecurity AS force_rls
FROM pg_catalog.pg_tables t
JOIN pg_catalog.pg_class c ON c.oid = format('%I.%I', t.schemaname, t.tablename)::regclass
WHERE t.schemaname IN ('public','storage') ORDER BY 1,2;

SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_catalog.pg_policies WHERE schemaname IN ('public','storage')
ORDER BY schemaname, tablename, policyname;

SELECT table_schema, table_name, grantee, privilege_type
FROM information_schema.table_privileges
WHERE table_schema IN ('public','storage') AND grantee IN ('PUBLIC','anon','authenticated')
ORDER BY 1,2,3,4;

SELECT table_name, column_name, grantee, privilege_type
FROM information_schema.column_privileges
WHERE table_schema = 'public' AND table_name = 'clubs'
  AND grantee IN ('PUBLIC','anon','authenticated') ORDER BY 1,2,3,4;

SELECT n.nspname AS schema, p.proname, pg_catalog.pg_get_function_identity_arguments(p.oid) AS arguments,
  p.prosecdef AS security_definer, p.proconfig AS settings,
  has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
  has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute
FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public','app_private') AND p.prosecdef ORDER BY 1,2;

-- Las vistas de propietario pueden saltarse RLS: revisar todas las expuestas.
SELECT n.nspname AS schema, c.relname, c.reloptions
FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('v','m') ORDER BY 1,2;

SELECT id, public FROM storage.buckets ORDER BY id;

DO $$
DECLARE target text; known text[] := ARRAY['clients','clubs','profiles','players','matches','teams',
  'categories','rating_weights','reports','videos','history_logs','player_contacts',
  'player_career_entries','client_club_visibility','scouting_activity','player_first_opens'];
BEGIN
  FOREACH target IN ARRAY known LOOP
    IF to_regclass('public.' || target) IS NULL THEN CONTINUE; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class c
      WHERE c.oid = ('public.' || target)::regclass AND c.relrowsecurity AND c.relforcerowsecurity)
      OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies
        WHERE schemaname='public' AND tablename=target AND policyname='tenant_boundary' AND permissive='RESTRICTIVE') THEN
      RAISE EXCEPTION 'Falta frontera RLS en %', target;
    END IF;
    IF has_table_privilege('anon', 'public.' || target, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') THEN
      RAISE EXCEPTION 'El rol anon conserva privilegios de tabla en %', target;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM storage.buckets
    WHERE id IN ('player-photos','client-assets') AND public) THEN
    RAISE EXCEPTION 'Hay buckets de datos publicos.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class
      WHERE oid='storage.objects'::regclass AND relrowsecurity)
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies
      WHERE schemaname='storage' AND tablename='objects'
        AND policyname='tenant_storage_boundary' AND permissive='RESTRICTIVE')
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies
      WHERE schemaname='storage' AND tablename='objects'
        AND policyname='tenant_storage_update' AND permissive='RESTRICTIVE')
    OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies
      WHERE schemaname='storage' AND tablename='objects'
        AND policyname='tenant_storage_delete' AND permissive='RESTRICTIVE') THEN
    RAISE EXCEPTION 'Falta frontera RLS en Storage.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid='auth.users'::regclass AND tgname='on_auth_user_created' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'Sigue activo el alta historica de perfiles incompletos.';
  END IF;
  IF has_schema_privilege('authenticated','public','CREATE')
     OR has_schema_privilege('anon','public','CREATE') THEN
    RAISE EXCEPTION 'Una cuenta de aplicacion puede crear objetos en el esquema public.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_tables t WHERE schemaname='public'
      AND NOT tablename = ANY(known)
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_depend d
        WHERE d.objid = ('public.' || quote_ident(t.tablename))::regclass AND d.deptype='e')) THEN
    RAISE EXCEPTION 'Hay tablas publicas adicionales: revisarlas antes de certificar el aislamiento.';
  END IF;
END;
$$;

-- Excepciones deliberadas al acceso autenticado: enlaces de marca publicos y
-- enlaces firmados historicos se conservan. No certificar privacidad de su GET.
SELECT id AS bucket_with_existing_public_links FROM storage.buckets
WHERE id IN ('club-logos','imagenes-ayuda') AND public;
