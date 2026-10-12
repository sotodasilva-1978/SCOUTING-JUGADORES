-- Activity attribution visible only to SUPERADMIN users.
CREATE OR REPLACE FUNCTION public.is_scouting_superadmin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE user_id = auth.uid()
      AND role = 'SUPERADMIN'
      AND active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.can_write_scouting_activity(p_client_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE user_id = auth.uid()
      AND active = true
      AND (role = 'SUPERADMIN' OR club_id = p_client_id)
  );
$$;

REVOKE ALL ON FUNCTION public.is_scouting_superadmin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_write_scouting_activity(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_scouting_superadmin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_write_scouting_activity(UUID) TO authenticated;

CREATE TABLE IF NOT EXISTS scouting_activity (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  actor_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  actor_name TEXT NOT NULL,
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  entity_label TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_scouting_activity_client_created
  ON scouting_activity(client_id, created_at DESC);

ALTER TABLE scouting_activity ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "scouting_activity_insert_self" ON scouting_activity;
CREATE POLICY "scouting_activity_insert_self"
  ON scouting_activity FOR INSERT TO authenticated
  WITH CHECK (
    actor_user_id = auth.uid()
    AND public.can_write_scouting_activity(client_id)
  );

DROP POLICY IF EXISTS "scouting_activity_select_superadmin" ON scouting_activity;
CREATE POLICY "scouting_activity_select_superadmin"
  ON scouting_activity FOR SELECT TO authenticated
  USING (public.is_scouting_superadmin());

CREATE TABLE IF NOT EXISTS player_first_opens (
  player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  actor_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  actor_name TEXT NOT NULL,
  first_opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE player_first_opens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "player_first_opens_insert_self" ON player_first_opens;
CREATE POLICY "player_first_opens_insert_self"
  ON player_first_opens FOR INSERT TO authenticated
  WITH CHECK (
    actor_user_id = auth.uid()
    AND public.can_write_scouting_activity(client_id)
  );

DROP POLICY IF EXISTS "player_first_opens_select_superadmin" ON player_first_opens;
CREATE POLICY "player_first_opens_select_superadmin"
  ON player_first_opens FOR SELECT TO authenticated
  USING (public.is_scouting_superadmin());
