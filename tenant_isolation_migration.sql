-- Aplicar SOLO con autorizacion, despues de las migraciones funcionales.
-- No volver a ejecutar scripts historicos de permisos tras esta migracion.
BEGIN;

-- Las altas administrativas crean el perfil validado despues del usuario Auth.
-- El trigger historico creaba perfiles incompletos, sin cliente.
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
GRANT USAGE ON SCHEMA app_private TO authenticated, service_role;

CREATE OR REPLACE FUNCTION app_private.is_superadmin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles
    WHERE user_id = auth.uid() AND active IS TRUE AND role = 'SUPERADMIN');
$$;

CREATE OR REPLACE FUNCTION app_private.actor_client()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT club_id FROM public.profiles
  WHERE user_id = auth.uid() AND active IS TRUE;
$$;

CREATE OR REPLACE FUNCTION app_private.can_access_tenant(target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT app_private.is_superadmin()
    OR (target IS NOT NULL AND target = app_private.actor_client());
$$;

CREATE OR REPLACE FUNCTION app_private.can_manage_tenant(target uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT app_private.is_superadmin() OR EXISTS (
    SELECT 1 FROM public.profiles WHERE user_id = auth.uid()
      AND active IS TRUE AND role = 'ADMIN' AND club_id = target);
$$;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS category_ids text[];
UPDATE public.profiles SET category_ids = CASE
  WHEN role = 'ENTREN' AND NULLIF(category_id, '') IS NOT NULL THEN ARRAY[category_id]
  ELSE ARRAY[]::text[] END
WHERE category_ids IS NULL;
ALTER TABLE public.profiles ALTER COLUMN category_ids SET DEFAULT '{}';
ALTER TABLE public.profiles ALTER COLUMN category_ids SET NOT NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS can_print boolean DEFAULT false;
ALTER TABLE public.clubs ADD COLUMN IF NOT EXISTS location text;
ALTER TABLE public.clubs ADD COLUMN IF NOT EXISTS province text;
ALTER TABLE public.clubs ADD COLUMN IF NOT EXISTS autonomous_community text;
ALTER TABLE public.clubs ADD COLUMN IF NOT EXISTS country text;
ALTER TABLE public.clubs ADD COLUMN IF NOT EXISTS ref_code text;
ALTER TABLE public.clubs ADD COLUMN IF NOT EXISTS ref_seq integer;
ALTER TABLE public.teams ADD COLUMN IF NOT EXISTS owner_club_id uuid REFERENCES public.clients(id);
ALTER TABLE public.teams ALTER COLUMN owner_club_id SET DEFAULT app_private.actor_client();

-- Solo se infiere la propiedad de equipos usados por un unico cliente.
UPDATE public.teams t SET owner_club_id = (
  SELECT (array_agg(DISTINCT p.owner_club_id))[1] FROM public.players p
  WHERE p.current_team_id = t.id AND p.owner_club_id IS NOT NULL
  HAVING count(DISTINCT p.owner_club_id) = 1
) WHERE t.owner_club_id IS NULL;

DO $$
DECLARE target text; invalid_owner boolean;
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles WHERE user_id IS NULL)
     OR EXISTS (SELECT 1 FROM public.profiles GROUP BY user_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Aislamiento: hay perfiles sin usuario o duplicados. Reconciliar antes de aplicar.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles p WHERE p.role <> 'SUPERADMIN'
    AND NOT EXISTS (SELECT 1 FROM public.clients c WHERE c.id = p.club_id))
     OR EXISTS (SELECT 1 FROM public.players p
    WHERE NOT EXISTS (SELECT 1 FROM public.clients c WHERE c.id = p.owner_club_id))
     OR EXISTS (SELECT 1 FROM public.matches m
    WHERE NOT EXISTS (SELECT 1 FROM public.clients c WHERE c.id = m.owner_club_id)) THEN
    RAISE EXCEPTION 'Aislamiento: perfiles, jugadores o partidos sin cliente valido. No se asignan automaticamente.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.teams t WHERE t.owner_club_id IS NULL)
     OR EXISTS (SELECT 1 FROM public.players p JOIN public.teams t ON t.id = p.current_team_id
       WHERE t.owner_club_id IS DISTINCT FROM p.owner_club_id) THEN
    RAISE EXCEPTION 'Aislamiento: equipos sin propietario o compartidos. Separar por cliente y actualizar current_team_id antes de aplicar.';
  END IF;
  FOREACH target IN ARRAY ARRAY['categories','rating_weights'] LOOP
    IF to_regclass('public.' || target) IS NOT NULL THEN
      EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I x
        WHERE NOT EXISTS (SELECT 1 FROM public.clients c WHERE c.id = x.club_id))', target)
        INTO invalid_owner;
      IF invalid_owner THEN
        RAISE EXCEPTION 'Aislamiento: categorias o pesos usan un club del catalogo, no un cliente. Reconciliar club_id antes de aplicar.';
      END IF;
    END IF;
  END LOOP;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS tenant_profiles_user_unique ON public.profiles(user_id);
ALTER TABLE public.profiles ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS tenant_profiles_client_required;
ALTER TABLE public.profiles ADD CONSTRAINT tenant_profiles_client_required
  CHECK (role = 'SUPERADMIN' OR club_id IS NOT NULL);
ALTER TABLE public.players ALTER COLUMN owner_club_id SET NOT NULL;
ALTER TABLE public.matches ALTER COLUMN owner_club_id SET NOT NULL;
ALTER TABLE public.teams ALTER COLUMN owner_club_id SET NOT NULL;
ALTER TABLE IF EXISTS public.categories ALTER COLUMN club_id SET NOT NULL;
ALTER TABLE IF EXISTS public.rating_weights ALTER COLUMN club_id SET NOT NULL;

-- En estos dos campos "club_id" identifica al cliente, NO al catalogo.
DO $$
DECLARE t text; fk record;
BEGIN
  FOREACH t IN ARRAY ARRAY['profiles', 'categories', 'rating_weights'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    FOR fk IN SELECT c.conname FROM pg_catalog.pg_constraint c
      JOIN pg_catalog.pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
      WHERE c.conrelid = ('public.' || t)::regclass
        AND c.contype = 'f' AND a.attname = 'club_id'
    LOOP
      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', t, fk.conname);
    END LOOP;
    EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (club_id) REFERENCES public.clients(id)',
      t, 'tenant_' || t || '_client_fk');
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.trainer_can_access_category(
  player_owner uuid, player_birth_year integer, player_birth_date date
)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE actor public.profiles%ROWTYPE; age integer; category text;
BEGIN
  SELECT * INTO actor FROM public.profiles WHERE user_id = auth.uid() AND active IS TRUE;
  IF actor.id IS NULL THEN RETURN false; END IF;
  IF actor.role = 'SUPERADMIN' THEN RETURN true; END IF;
  IF player_owner IS NULL OR actor.club_id IS DISTINCT FROM player_owner THEN RETURN false; END IF;
  IF actor.role <> 'ENTREN' THEN RETURN true; END IF;
  IF COALESCE(player_birth_year, EXTRACT(YEAR FROM player_birth_date)::integer, 0) = 0 THEN RETURN false; END IF;
  age := EXTRACT(YEAR FROM timezone('Europe/Madrid', now()))::integer
    - COALESCE(player_birth_year, EXTRACT(YEAR FROM player_birth_date)::integer);
  category := CASE WHEN age >= 19 THEN 'SENIOR' WHEN age >= 16 THEN 'JUVENIL'
    WHEN age >= 14 THEN 'CADETE' WHEN age >= 12 THEN 'INFANTIL'
    WHEN age >= 10 THEN 'ALEVÍN' WHEN age >= 8 THEN 'BENJAMÍN'
    WHEN age >= 6 THEN 'PRE-BENJAMÍN' ELSE 'MINIS' END;
  RETURN category = ANY(actor.category_ids);
END;
$$;

CREATE OR REPLACE FUNCTION public.trainer_can_access_player(target_player uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.players p WHERE p.id = target_player
    AND public.trainer_can_access_category(p.owner_club_id, p.birth_year, p.birth_date));
$$;

CREATE OR REPLACE FUNCTION app_private.guard_profile()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role'
     OR (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin')) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF app_private.is_superadmin() THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'Crear usuarios mediante admin-create-user, no mediante la API de perfiles.' USING ERRCODE = '42501';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'La identidad del perfil es inmutable.' USING ERRCODE = '42501';
  END IF;
  IF NOT app_private.is_superadmin() THEN
    IF NOT app_private.can_manage_tenant(OLD.club_id)
       OR NEW.club_id IS DISTINCT FROM OLD.club_id
       OR OLD.role = 'SUPERADMIN' OR NEW.role = 'SUPERADMIN' THEN
      RAISE EXCEPTION 'Solo puedes gestionar perfiles de tu cliente, sin reasignarlos.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_trainer_category_assignment ON public.profiles;
DROP TRIGGER IF EXISTS tenant_guard_profile ON public.profiles;
CREATE TRIGGER tenant_guard_profile BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION app_private.guard_profile();

CREATE OR REPLACE FUNCTION app_private.guard_client()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE field text; value text;
BEGIN
  IF COALESCE(auth.role(), '') = 'service_role'
     OR (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin'))
     OR app_private.is_superadmin() THEN RETURN NEW; END IF;
  FOREACH field IN ARRAY ARRAY['logo_url','background_image_url'] LOOP
    value := to_jsonb(NEW)->>field;
    IF value IS DISTINCT FROM (to_jsonb(OLD)->>field)
       AND (value LIKE 'storage://%' OR value LIKE '%/storage/v1/object/%')
       AND value NOT LIKE 'storage://client-assets/' || OLD.id::text || '/%' THEN
      RAISE EXCEPTION 'No puedes reasignar archivos de Storage desde la configuracion del cliente.' USING ERRCODE = '42501';
    END IF;
  END LOOP;
  IF (to_jsonb(NEW) - ARRAY['name','current_season','logo_url','background_image_url',
       'primary_color','secondary_color','tertiary_color','location','updated_at'])
     IS DISTINCT FROM
     (to_jsonb(OLD) - ARRAY['name','current_season','logo_url','background_image_url',
       'primary_color','secondary_color','tertiary_color','location','updated_at']) THEN
    RAISE EXCEPTION 'Solo la plataforma puede cambiar el plan, los pagos o la identidad del cliente.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS tenant_guard_client ON public.clients;
CREATE TRIGGER tenant_guard_client BEFORE UPDATE ON public.clients
FOR EACH ROW EXECUTE FUNCTION app_private.guard_client();

-- Integridad entre clientes, incluso cuando escribe un SUPERADMIN.
CREATE OR REPLACE FUNCTION app_private.check_relations(row_data jsonb, previous_data jsonb DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE tenant uuid; player uuid; linked uuid; item uuid;
BEGIN
  player := (row_data->>'player_id')::uuid;
  IF player IS NOT NULL THEN
    SELECT owner_club_id INTO tenant FROM public.players WHERE id = player;
    IF tenant IS NULL THEN RAISE EXCEPTION 'Jugador sin cliente valido.' USING ERRCODE = '23514'; END IF;
  ELSIF row_data ? 'player_id' THEN
    RAISE EXCEPTION 'La fila debe pertenecer a un jugador.' USING ERRCODE = '23514';
  ELSE
    tenant := COALESCE((row_data->>'owner_club_id')::uuid, (row_data->>'client_id')::uuid);
  END IF;
  IF row_data ? 'client_id' AND player IS NOT NULL
     AND (row_data->>'client_id')::uuid IS DISTINCT FROM tenant THEN
    RAISE EXCEPTION 'El jugador y la actividad pertenecen a clientes distintos.' USING ERRCODE = '23514';
  END IF;
  linked := (row_data->>'match_id')::uuid;
  IF linked IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.matches m WHERE m.id = linked AND m.owner_club_id = tenant
  ) THEN RAISE EXCEPTION 'El partido pertenece a otro cliente.' USING ERRCODE = '23514'; END IF;
  linked := (row_data->>'report_id')::uuid;
  IF linked IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.reports r WHERE r.id = linked AND r.player_id = player
      AND ((row_data->>'match_id') IS NULL OR r.match_id IS NULL OR r.match_id = (row_data->>'match_id')::uuid)
  ) THEN RAISE EXCEPTION 'El informe no corresponde al jugador o partido.' USING ERRCODE = '23514'; END IF;
  linked := (row_data->>'current_team_id')::uuid;
  IF linked IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.teams t WHERE t.id = linked AND t.owner_club_id = tenant
  ) THEN RAISE EXCEPTION 'El equipo pertenece a otro cliente.' USING ERRCODE = '23514'; END IF;
  IF row_data ? 'observed_players_ids' THEN
    FOR item IN SELECT jsonb_array_elements_text(COALESCE(NULLIF(row_data->'observed_players_ids', 'null'::jsonb), '[]'))::uuid LOOP
      IF NOT EXISTS (SELECT 1 FROM public.players p WHERE p.id = item AND p.owner_club_id = tenant) THEN
        IF NOT EXISTS (SELECT 1 FROM public.players p WHERE p.id = item)
          AND previous_data->'id' = row_data->'id'
          AND previous_data->'owner_club_id' = row_data->'owner_club_id'
          AND COALESCE(previous_data->'observed_players_ids','[]') @> jsonb_build_array(item) THEN
          CONTINUE;
        END IF;
        RAISE EXCEPTION 'El partido contiene jugadores de otro cliente.' USING ERRCODE = '23514';
      END IF;
    END LOOP;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.guard_relations()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE row_data jsonb := to_jsonb(NEW); old_data jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN old_data := to_jsonb(OLD); END IF;
  IF TG_OP = 'UPDATE' AND COALESCE(auth.role(), '') <> 'service_role'
     AND NOT (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin')) THEN
    IF row_data->'id' IS DISTINCT FROM old_data->'id'
       OR row_data->'owner_club_id' IS DISTINCT FROM old_data->'owner_club_id'
       OR (TG_TABLE_NAME IN ('categories','rating_weights','client_club_visibility')
         AND COALESCE(row_data->'client_id', row_data->'club_id')
           IS DISTINCT FROM COALESCE(old_data->'client_id', old_data->'club_id')) THEN
      RAISE EXCEPTION 'No se puede cambiar la identidad o el cliente propietario.' USING ERRCODE = '42501';
    END IF;
  END IF;
  PERFORM app_private.check_relations(row_data, old_data);
  RETURN NEW;
END;
$$;

-- Revisar tambien relaciones antiguas: un error revierte toda la migracion.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['players','matches','reports','videos','history_logs',
    'player_contacts','player_career_entries','player_first_opens','teams',
    'categories','rating_weights','client_club_visibility'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS tenant_guard_relations ON public.%I', t);
      EXECUTE format('CREATE TRIGGER tenant_guard_relations BEFORE INSERT OR UPDATE ON public.%I
        FOR EACH ROW EXECUTE FUNCTION app_private.guard_relations()', t);
      EXECUTE format('SELECT app_private.check_relations(to_jsonb(r),to_jsonb(r)) FROM public.%I r', t);
    END IF;
  END LOOP;
END;
$$;

-- Eliminar todas las politicas anteriores, no solo las de nombre conocido.
DO $$
DECLARE t text; p record; scope text; write_scope text; all_columns text;
BEGIN
  FOREACH t IN ARRAY ARRAY['clients','clubs','profiles','players','matches','teams',
    'categories','rating_weights','reports','videos','history_logs','player_contacts',
    'player_career_entries','client_club_visibility','scouting_activity','player_first_opens'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    FOR p IN SELECT policyname FROM pg_catalog.pg_policies WHERE schemaname = 'public' AND tablename = t LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t);
    END LOOP;
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    SELECT string_agg(quote_ident(column_name), ', ') INTO all_columns
      FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t;
    EXECUTE format('REVOKE ALL (%s) ON public.%I FROM PUBLIC, anon, authenticated', all_columns, t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
    scope := CASE
      WHEN t = 'clubs' THEN 'app_private.actor_client() IS NOT NULL OR app_private.is_superadmin()'
      WHEN t = 'profiles' THEN '(user_id = auth.uid() OR app_private.can_access_tenant(club_id))'
      WHEN t = 'clients' THEN 'app_private.can_access_tenant(id)'
      WHEN t = 'players' THEN 'public.trainer_can_access_category(owner_club_id, birth_year, birth_date)'
      WHEN t IN ('matches','teams') THEN 'app_private.can_access_tenant(owner_club_id)'
      WHEN t IN ('categories','rating_weights') THEN 'app_private.can_access_tenant(club_id)'
      WHEN t = 'client_club_visibility' THEN 'app_private.can_access_tenant(client_id)'
      WHEN t IN ('scouting_activity','player_first_opens') THEN 'app_private.is_superadmin()'
      ELSE 'public.trainer_can_access_player(player_id)' END;
    write_scope := CASE
      WHEN t = 'profiles' THEN 'app_private.can_manage_tenant(club_id)'
      WHEN t = 'clients' THEN 'app_private.can_manage_tenant(id)'
      WHEN t IN ('categories','rating_weights') THEN 'app_private.can_manage_tenant(club_id)'
      WHEN t IN ('scouting_activity','player_first_opens') THEN
        'actor_user_id = auth.uid() AND app_private.can_access_tenant(client_id)'
      ELSE scope END;
    EXECUTE format('CREATE POLICY tenant_read ON public.%I FOR SELECT TO authenticated USING (%s)', t, scope);
    IF t = 'clients' THEN
      EXECUTE 'CREATE POLICY tenant_insert ON public.clients FOR INSERT TO authenticated WITH CHECK (app_private.is_superadmin())';
      EXECUTE 'CREATE POLICY tenant_delete ON public.clients FOR DELETE TO authenticated USING (app_private.is_superadmin())';
    ELSE
      EXECUTE format('CREATE POLICY tenant_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (%s)', t, write_scope);
      IF t = 'clubs' THEN
        EXECUTE 'CREATE POLICY tenant_delete ON public.clubs FOR DELETE TO authenticated USING (app_private.is_superadmin())';
      ELSIF t NOT IN ('scouting_activity','player_first_opens') THEN
        EXECUTE format('CREATE POLICY tenant_delete ON public.%I FOR DELETE TO authenticated USING (%s)', t, write_scope);
      END IF;
    END IF;
    IF t NOT IN ('scouting_activity','player_first_opens') THEN
      EXECUTE format('CREATE POLICY tenant_update ON public.%I FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)',
        t, write_scope, write_scope);
    END IF;
    -- Una futura politica permisiva no debe volver a abrir otro cliente.
    EXECUTE format('CREATE POLICY tenant_boundary ON public.%I AS RESTRICTIVE FOR ALL TO PUBLIC
      USING (%s) WITH CHECK (%s)', t,
      CASE WHEN t IN ('scouting_activity','player_first_opens') THEN
        'app_private.can_access_tenant(client_id)' ELSE scope END,
      CASE WHEN t IN ('scouting_activity','player_first_opens') THEN write_scope ELSE scope END);
  END LOOP;
END;
$$;

-- Las columnas antiguas de suscripcion/marca de "clubs" no son catalogo.
-- Se conservan, pero no se exponen a las cuentas de la aplicacion.
DO $$
DECLARE columns text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ') INTO columns
  FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'clubs'
    AND column_name = ANY(ARRAY['id','name','current_season','logo_url','location',
      'province','autonomous_community','country','ref_code','ref_seq','created_at','updated_at']);
  REVOKE ALL ON public.clubs FROM authenticated;
  EXECUTE format('GRANT SELECT (%s), INSERT (%s), UPDATE (%s) ON public.clubs TO authenticated',
    columns, columns, columns);
  GRANT DELETE ON public.clubs TO authenticated;
END;
$$;

CREATE OR REPLACE FUNCTION app_private.asset_matches(reference text, bucket text, object_name text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT COALESCE(split_part(split_part(reference, '?', 1), '#', 1) = 'storage://' || bucket || '/' || object_name
    OR (reference ~ '/storage/v1/object/(public|sign|authenticated)/'
      AND right(split_part(split_part(reference, '?', 1), '#', 1),
        length('/' || bucket || '/' || object_name)) = '/' || bucket || '/' || object_name), false);
$$;

CREATE OR REPLACE FUNCTION app_private.can_access_object(bucket text, object_name text, writing boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE parts text[] := string_to_array(object_name, '/');
BEGIN
  IF app_private.is_superadmin() THEN RETURN true; END IF;
  IF app_private.actor_client() IS NULL THEN RETURN false; END IF;
  IF bucket = 'player-photos' THEN
    RETURN EXISTS (SELECT 1 FROM public.players p
      WHERE public.trainer_can_access_category(p.owner_club_id, p.birth_year, p.birth_date)
        AND (object_name LIKE p.owner_club_id::text || '/' || p.id::text || '/%'
          OR object_name = p.owner_club_id::text || '/' || p.id::text || '.jpg'
          OR object_name = 'sin-club/' || p.id::text || '.jpg'));
  END IF;
  IF bucket = 'client-assets' THEN
    RETURN parts[1] = app_private.actor_client()::text
      AND (NOT writing OR app_private.can_manage_tenant(app_private.actor_client()));
  END IF;
  -- Los buckets historicos mezclaban escudos del catalogo y marca privada.
  IF EXISTS (SELECT 1 FROM public.clients c
    WHERE app_private.asset_matches(c.logo_url, bucket, object_name)
       OR app_private.asset_matches(c.background_image_url, bucket, object_name)) THEN
    RETURN NOT writing
      AND NOT EXISTS (SELECT 1 FROM public.clients c WHERE c.id <> app_private.actor_client()
        AND (app_private.asset_matches(c.logo_url, bucket, object_name)
          OR app_private.asset_matches(c.background_image_url, bucket, object_name)))
      AND EXISTS (SELECT 1 FROM public.clients c WHERE c.id = app_private.actor_client()
        AND ((bucket = 'club-logos' AND app_private.asset_matches(c.logo_url, bucket, object_name))
          OR (bucket = 'imagenes-ayuda' AND app_private.asset_matches(c.background_image_url, bucket, object_name))));
  END IF;
  IF bucket = 'club-logos' THEN
    RETURN EXISTS (SELECT 1 FROM public.clubs c
      WHERE object_name = c.id::text || '.png'
        OR (app_private.asset_matches(c.logo_url, bucket, object_name)
          AND object_name ~ ('^' || c.id::text || '-[0-9]+[.]png$')));
  END IF;
  RETURN false;
END;
$$;

INSERT INTO storage.buckets (id, name, public)
VALUES ('player-photos','player-photos',false)
ON CONFLICT (id) DO UPDATE SET public = false;
-- Conservar los enlaces publicos de marca ya publicados, por decision expresa.
-- Las politicas siguen limitando listado/escrituras; el GET publico es una excepcion.
INSERT INTO storage.buckets (id, name, public)
VALUES ('club-logos','club-logos',false), ('imagenes-ayuda','imagenes-ayuda',false)
ON CONFLICT (id) DO NOTHING;
UPDATE storage.buckets SET public = false WHERE id = 'client-assets' AND public IS TRUE;
DO $$
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid='storage.objects'::regclass) THEN
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  END IF;
END;
$$;
DROP POLICY IF EXISTS tenant_storage_boundary ON storage.objects;
CREATE POLICY tenant_storage_boundary ON storage.objects AS RESTRICTIVE FOR ALL TO PUBLIC
USING (bucket_id NOT IN ('player-photos','club-logos','imagenes-ayuda','client-assets')
  OR app_private.can_access_object(bucket_id, name, false))
WITH CHECK (bucket_id NOT IN ('player-photos','club-logos','imagenes-ayuda','client-assets')
  OR app_private.can_access_object(bucket_id, name, true));

-- Politicas por operacion: las anteriores pueden existir, pero la frontera
-- restrictiva se aplica tambien a UPDATE/DELETE (no solo a WITH CHECK).
DROP POLICY IF EXISTS tenant_storage_read ON storage.objects;
CREATE POLICY tenant_storage_read ON storage.objects FOR SELECT TO authenticated
USING (bucket_id IN ('player-photos','club-logos','imagenes-ayuda','client-assets')
  AND app_private.can_access_object(bucket_id, name, false));
DROP POLICY IF EXISTS tenant_storage_insert ON storage.objects;
CREATE POLICY tenant_storage_insert ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id IN ('player-photos','club-logos','imagenes-ayuda','client-assets')
  AND app_private.can_access_object(bucket_id, name, true));
DROP POLICY IF EXISTS tenant_storage_update ON storage.objects;
CREATE POLICY tenant_storage_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO PUBLIC
USING (bucket_id NOT IN ('player-photos','club-logos','imagenes-ayuda','client-assets')
  OR app_private.can_access_object(bucket_id, name, true));
DROP POLICY IF EXISTS tenant_storage_update_allow ON storage.objects;
CREATE POLICY tenant_storage_update_allow ON storage.objects FOR UPDATE TO authenticated
USING (app_private.can_access_object(bucket_id, name, true))
WITH CHECK (app_private.can_access_object(bucket_id, name, true));
DROP POLICY IF EXISTS tenant_storage_delete ON storage.objects;
CREATE POLICY tenant_storage_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO PUBLIC
USING (bucket_id NOT IN ('player-photos','club-logos','imagenes-ayuda','client-assets')
  OR app_private.can_access_object(bucket_id, name, true));
DROP POLICY IF EXISTS tenant_storage_delete_allow ON storage.objects;
CREATE POLICY tenant_storage_delete_allow ON storage.objects FOR DELETE TO authenticated
USING (app_private.can_access_object(bucket_id, name, true));

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app_private FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app_private TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.trainer_can_access_category(uuid,integer,date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.trainer_can_access_player(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trainer_can_access_category(uuid,integer,date) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.trainer_can_access_player(uuid) TO authenticated, service_role;

CREATE INDEX IF NOT EXISTS tenant_players_owner ON public.players(owner_club_id);
CREATE INDEX IF NOT EXISTS tenant_matches_owner ON public.matches(owner_club_id);
CREATE INDEX IF NOT EXISTS tenant_teams_owner ON public.teams(owner_club_id);
CREATE INDEX IF NOT EXISTS tenant_profiles_client ON public.profiles(club_id);

DO $$
DECLARE sequence_name text;
BEGIN
  FOREACH sequence_name IN ARRAY ARRAY['players_ref_seq','clubs_ref_seq'] LOOP
    IF to_regclass('public.' || sequence_name) IS NOT NULL THEN
      EXECUTE format('GRANT USAGE ON SEQUENCE public.%I TO authenticated', sequence_name);
    END IF;
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
