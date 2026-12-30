import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const A = id(1), B = id(2), CLUB = id(3);
const ADMIN_A = id(11), SCOUT_A = id(12), ADMIN_B = id(13), SUPER = id(14);
const TRAINER = id(15), INACTIVE = id(16), UNASSIGNED = id(17);
const PA = id(21), PB = id(22), YOUNG_A = id(23), MA = id(31), MB = id(32);
const TA = id(41), TB = id(42), RA = id(51), RB = id(52);
const unchangedTables = ['clients','clubs','players','matches','reports','videos','history_logs',
  'player_contacts','player_career_entries','storage.objects'];
const originalRows = new Map<string, Record<string, unknown>[]>();
const qualified = (table: string) => table.includes('.') ? table : `public.${table}`;
const portableLegacySql = (sql: string) => sql
  .replaceAll('CREATE EXTENSION IF NOT EXISTS "uuid-ossp";', '')
  .replaceAll('uuid_generate_v4()', 'gen_random_uuid()');

async function asUser(user: string | null, sql: string) {
  await db.exec('BEGIN');
  try {
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true),
      set_config('request.jwt.claim.role', $2, true)`, [user || '', user ? 'authenticated' : 'anon']);
    await db.exec(`SET LOCAL ROLE ${user ? 'authenticated' : 'anon'}`);
    return await db.query<Record<string, unknown>>(sql);
  } finally {
    // Ninguna prueba persiste escrituras ni depende del orden de las demas.
    await db.exec('ROLLBACK');
  }
}

async function denied(user: string | null, sql: string) {
  await assert.rejects(() => asUser(user, sql), /permission denied|row-level security|cliente|perfil|identidad|propietario|plataforma|jugador|partido|informe|usuarios|SUPERADMIN/i);
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.role', true), '') $$;
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role;
    CREATE TABLE public.clients (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, current_season text,
      logo_url text, background_image_url text, primary_color text, secondary_color text, tertiary_color text,
      location text, plan_type text DEFAULT 'premium', subscription_status text DEFAULT 'active',
      monthly_fee numeric, payment_log jsonb, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
    );
    CREATE SCHEMA storage;
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean);
    CREATE TABLE storage.objects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text REFERENCES storage.buckets(id),
      name text NOT NULL, metadata jsonb
    );
    GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
    GRANT ALL ON ALL TABLES IN SCHEMA storage TO anon, authenticated, service_role;
  `);
  const base = portableLegacySql(await readFile(new URL('../supabase_schema.sql', import.meta.url), 'utf8'));
  await db.exec(base);
  await db.exec(`ALTER TABLE profiles DROP CONSTRAINT profiles_role_check;
    ALTER TABLE profiles DROP CONSTRAINT profiles_club_id_fkey;
    ALTER TABLE categories DROP CONSTRAINT categories_club_id_fkey;
    ALTER TABLE rating_weights DROP CONSTRAINT rating_weights_club_id_fkey;
    ALTER TABLE clubs ADD COLUMN monthly_fee numeric;
    INSERT INTO clients(id,name) VALUES ('${A}','Cliente A'),('${B}','Cliente B');
    INSERT INTO clubs(id,name,current_season,monthly_fee) VALUES ('${CLUB}','Catalogo compartido','2026/27',999);
    INSERT INTO auth.users(id) VALUES ${[ADMIN_A, SCOUT_A, ADMIN_B, SUPER, TRAINER, INACTIVE, UNASSIGNED].map(u => `('${u}')`).join(',')};
    INSERT INTO profiles(user_id,full_name,email,role,club_id,active,category_ids) VALUES
      ('${ADMIN_A}','Admin A','admina@test.invalid','ADMIN','${A}',true,'{}'),
      ('${SCOUT_A}','Scout A','scouta@test.invalid','SCOUT','${A}',true,'{}'),
      ('${ADMIN_B}','Admin B','adminb@test.invalid','ADMIN','${B}',true,'{}'),
      ('${SUPER}','Plataforma','super@test.invalid','SUPERADMIN',NULL,true,'{}'),
      ('${TRAINER}','Entrenador','trainer@test.invalid','ENTREN','${A}',true,'{SENIOR}'),
      ('${INACTIVE}','Inactivo','inactive@test.invalid','ADMIN','${A}',false,'{}');
    INSERT INTO teams(id,name,club_name,category_id,season) VALUES
      ('${TA}','Equipo A','Catalogo compartido','SENIOR','2026/27'),
      ('${TB}','Equipo B','Catalogo compartido','SENIOR','2026/27');
    INSERT INTO players(id,owner_club_id,club_id,first_name,full_name,main_position,dominant_foot,status,birth_year,current_team_id) VALUES
      ('${PA}','${A}','${CLUB}','A','Jugador A','GK','RIGHT','NEW',2000,'${TA}'),
      ('${PB}','${B}','${CLUB}','B','Jugador B','GK','RIGHT','NEW',2000,'${TB}'),
      ('${YOUNG_A}','${A}','${CLUB}','Joven','Joven A','GK','RIGHT','NEW',EXTRACT(YEAR FROM now())::int-10,'${TA}');
    INSERT INTO matches(id,owner_club_id,date,home_team,away_team,competition,observed_players_ids) VALUES
      ('${MA}','${A}',now(),'Local','Visitante','Liga',ARRAY['${PA}','${id(999)}']::uuid[]),
      ('${MB}','${B}',now(),'Local','Visitante','Liga',ARRAY['${PB}']::uuid[]);
    INSERT INTO reports(id,player_id,match_id,report_date,recommendation,match_rating) VALUES
      ('${RA}','${PA}','${MA}',current_date,'Seguir',3),
      ('${RB}','${PB}','${MB}',current_date,'Seguir',3);
    INSERT INTO categories(id,club_id,name,season) VALUES
      ('${id(61)}','${A}','Senior','2026/27'),('${id(62)}','${B}','Senior','2026/27');
    INSERT INTO rating_weights(club_id) VALUES ('${A}'),('${B}');
    INSERT INTO client_club_visibility(client_id,club_id) VALUES ('${A}','${CLUB}'),('${B}','${CLUB}');
    INSERT INTO videos(id,player_id,match_id,report_id,url,platform,title) VALUES
      ('${id(71)}','${PA}','${MA}','${RA}','https://example.test/a','web','Video A'),
      ('${id(72)}','${PB}','${MB}','${RB}','https://example.test/b','web','Video B');
    INSERT INTO history_logs(player_id,field) VALUES ('${PA}','nombre'),('${PB}','nombre');
  `);
  await db.exec(portableLegacySql(await readFile(new URL('../player_contacts_migration.sql', import.meta.url), 'utf8')));
  await db.exec(await readFile(new URL('../scouting_activity_migration.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../backup_restore_migration.sql', import.meta.url), 'utf8'));
  await db.exec(`INSERT INTO player_contacts(player_id,contact_type,note) VALUES
    ('${PA}','Tutor','Privado A'),('${PB}','Tutor','Privado B');
    INSERT INTO player_career_entries(player_id,club_name_snapshot,season,team_name,category,competition) VALUES
    ('${PA}','Catalogo','2026/27','Equipo A','SENIOR','Liga'),('${PB}','Catalogo','2026/27','Equipo B','SENIOR','Liga');
    INSERT INTO player_first_opens(player_id,client_id,actor_user_id,actor_name) VALUES
    ('${PA}','${A}','${SCOUT_A}','Scout A'),('${PB}','${B}','${ADMIN_B}','Admin B');
    INSERT INTO scouting_activity(client_id,actor_user_id,actor_name,event_type,entity_type,entity_id,entity_label) VALUES
    ('${A}','${SCOUT_A}','Scout A','player_created','jugador','${PA}','Jugador A');
    INSERT INTO storage.buckets VALUES
      ('player-photos','player-photos',true),('club-logos','club-logos',true),('imagenes-ayuda','imagenes-ayuda',true);
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE POLICY legacy_open_storage ON storage.objects FOR ALL USING (true) WITH CHECK (true);
    INSERT INTO storage.objects(bucket_id,name) VALUES
      ('player-photos','${A}/${PA}.jpg'),('player-photos','${B}/${PB}.jpg'),
      ('player-photos','${A}/${YOUNG_A}.jpg'),('club-logos','${CLUB}.png'),
      ('club-logos','cliente-b-100.jpg'),('imagenes-ayuda','cliente-b-bg-100.jpg');
    UPDATE clients SET logo_url='https://project.test/storage/v1/object/public/club-logos/cliente-b-100.jpg',
      background_image_url='https://project.test/storage/v1/object/public/imagenes-ayuda/cliente-b-bg-100.jpg' WHERE id='${B}';
  `);
  const migration = await readFile(new URL('../tenant_isolation_migration.sql', import.meta.url), 'utf8');
  await db.exec(`CREATE FUNCTION public.reject_migration_data_write() RETURNS trigger LANGUAGE plpgsql AS
    $$ BEGIN RAISE EXCEPTION 'La migracion no debe reescribir datos ni archivos existentes'; END $$`);
  for (const table of unchangedTables) {
    originalRows.set(table, (await db.query<Record<string, unknown>>(`SELECT * FROM ${qualified(table)} ORDER BY id`)).rows);
    await db.exec(`CREATE TRIGGER reject_migration_data_write BEFORE INSERT OR UPDATE OR DELETE ON ${qualified(table)}
      FOR EACH ROW EXECUTE FUNCTION public.reject_migration_data_write()`);
  }
  await db.exec(migration);
  // Tambien debe poder aplicarse una segunda vez sin abrir permisos.
  await db.exec(migration);
  for (const table of unchangedTables) {
    await db.exec(`DROP TRIGGER reject_migration_data_write ON ${qualified(table)}`);
  }
  await db.exec('DROP FUNCTION public.reject_migration_data_write()');
  const authorMigration = await readFile(new URL('../insertion_author_permission_migration.sql', import.meta.url), 'utf8');
  await db.exec(authorMigration);
  await db.exec(authorMigration);
});

after(() => db.close());

for (const [table, column, value, count] of [
  ['clients', 'id', A, 1], ['players', 'owner_club_id', A, 2],
  ['matches', 'owner_club_id', A, 1], ['teams', 'owner_club_id', A, 1],
  ['categories', 'club_id', A, 1], ['rating_weights', 'club_id', A, 1],
  ['client_club_visibility', 'client_id', A, 1], ['reports', 'player_id', PA, 1],
  ['videos', 'player_id', PA, 1], ['history_logs', 'player_id', PA, 1],
  ['player_contacts', 'player_id', PA, 1], ['player_career_entries', 'player_id', PA, 1],
] as const) {
  for (const [label, actor, owner, expected] of [
    ['A', SCOUT_A, value, count], ['B', ADMIN_B, value === A ? B : PB, 1],
  ] as const) {
    test(`${table}: consulta directa sin filtro solo devuelve datos del cliente ${label}`, async () => {
      const result = await asUser(actor, `SELECT * FROM public.${table}`);
      assert.equal(result.rows.length, expected);
      assert.ok(result.rows.every(row => row[column] === owner));
    });
  }
}

test('la migracion conserva datos, referencias y objetos sin reescribirlos', async () => {
  for (const table of unchangedTables) {
    const original = originalRows.get(table)!;
    const columns = original.length ? Object.keys(original[0]).map(column => `"${column}"`).join(',') : '*';
    assert.deepEqual((await db.query(`SELECT ${columns} FROM ${qualified(table)} ORDER BY id`)).rows, original);
  }
});

test('el catalogo se comparte, pero no sus antiguas columnas privadas', async () => {
  for (const user of [SCOUT_A, ADMIN_B, SUPER]) {
    const result = await asUser(user, 'SELECT id,name FROM clubs');
    assert.equal(result.rows.length, 1);
  }
  await denied(SCOUT_A, 'SELECT monthly_fee FROM clubs');
  await denied(SCOUT_A, 'SELECT * FROM clubs');
  await denied(SCOUT_A, `UPDATE clubs SET monthly_fee=1 WHERE id='${CLUB}'`);
});

test('anonimos, cuentas sin perfil e inactivos no acceden a datos privados', async () => {
  await denied(null, 'SELECT * FROM players');
  for (const user of [INACTIVE, UNASSIGNED]) {
    for (const table of ['players','reports','clients','teams','matches']) {
      assert.equal((await asUser(user, `SELECT * FROM ${table}`)).rows.length, 0);
    }
  }
});

test('los perfiles ajenos y el SUPERADMIN no son visibles para clientes', async () => {
  const result = await asUser(SCOUT_A, 'SELECT * FROM profiles');
  assert.equal(result.rows.length, 4);
  assert.ok(result.rows.every(row => row.club_id === A));
  assert.equal((await asUser(ADMIN_B, 'SELECT * FROM profiles')).rows.length, 1);
});

test('nadie del cliente puede reasignarse identidad, cliente o SUPERADMIN', async () => {
  await denied(ADMIN_A, `UPDATE profiles SET user_id='${UNASSIGNED}' WHERE user_id='${SCOUT_A}'`);
  await denied(ADMIN_A, `UPDATE profiles SET club_id='${B}' WHERE user_id='${SCOUT_A}'`);
  await denied(ADMIN_A, `UPDATE profiles SET role='SUPERADMIN' WHERE user_id='${SCOUT_A}'`);
  const noRows = await asUser(SCOUT_A, `UPDATE profiles SET role='ADMIN' WHERE user_id='${SCOUT_A}' RETURNING id`);
  assert.equal(noRows.rows.length, 0);
  const noSuper = await asUser(ADMIN_A, `UPDATE profiles SET user_id='${SCOUT_A}' WHERE user_id='${SUPER}' RETURNING id`);
  assert.equal(noSuper.rows.length, 0);
});

test('un usuario eliminado no puede recrearse ni activar su propio perfil', async () => {
  await denied(UNASSIGNED, `INSERT INTO profiles(user_id,full_name,email,role,club_id)
    VALUES ('${UNASSIGNED}','Intruso','new@test.invalid','SCOUT','${A}')`);
  const result = await asUser(INACTIVE, `UPDATE profiles SET active=true WHERE user_id='${INACTIVE}' RETURNING id`);
  assert.equal(result.rows.length, 0);
});

test('el administrador puede gestionar su propio cliente, pero no su plan', async () => {
  const result = await asUser(ADMIN_A, `UPDATE profiles SET can_print=true WHERE user_id='${SCOUT_A}' RETURNING id`);
  assert.equal(result.rows.length, 1);
  assert.equal((await asUser(ADMIN_A, `UPDATE clients SET name='Nuevo' WHERE id='${A}' RETURNING id`)).rows.length, 1);
  await denied(ADMIN_A, `UPDATE clients SET plan_type='premium',monthly_fee=0 WHERE id='${A}'`);
});

test('las escrituras ajenas, las transferencias y las relaciones cruzadas se rechazan', async () => {
  assert.equal((await asUser(ADMIN_A, `UPDATE players SET full_name='Ataque' WHERE id='${PB}' RETURNING id`)).rows.length, 0);
  assert.equal((await asUser(ADMIN_A, `DELETE FROM reports WHERE id='${RB}' RETURNING id`)).rows.length, 0);
  await denied(ADMIN_A, `UPDATE players SET owner_club_id='${B}' WHERE id='${PA}'`);
  await denied(ADMIN_A, `UPDATE players SET current_team_id='${TB}' WHERE id='${PA}'`);
  await denied(ADMIN_A, `UPDATE reports SET match_id='${MB}' WHERE id='${RA}'`);
  await denied(ADMIN_A, `UPDATE videos SET report_id='${RB}' WHERE player_id='${PA}'`);
  await denied(ADMIN_A, `UPDATE matches SET observed_players_ids=ARRAY['${PB}']::uuid[] WHERE id='${MA}'`);
  await denied(ADMIN_A, `INSERT INTO reports(player_id,report_date,recommendation,match_rating)
    VALUES ('${PB}',current_date,'Ataque',3)`);
});

test('los datos propios siguen pudiendo crearse, actualizarse y borrarse', async () => {
  assert.equal((await asUser(SCOUT_A, `UPDATE players SET full_name='Nombre A' WHERE id='${PA}' RETURNING id`)).rows.length, 1);
  assert.equal((await asUser(SCOUT_A, `DELETE FROM player_contacts WHERE player_id='${PA}' RETURNING id`)).rows.length, 1);
  assert.equal((await asUser(SCOUT_A, `INSERT INTO reports(player_id,match_id,report_date,recommendation,match_rating)
    VALUES ('${PA}','${MA}',current_date,'Seguir',4) RETURNING id`)).rows.length, 1);
});

test('los jugadores historicos ya eliminados no obligan a borrar referencias ni permiten anadir nuevas', async () => {
  assert.equal((await asUser(ADMIN_A, `UPDATE matches SET competition='Liga actualizada'
    WHERE id='${MA}' RETURNING id`)).rows.length, 1);
  await denied(ADMIN_A, `UPDATE matches SET observed_players_ids=ARRAY['${PA}','${id(998)}']::uuid[] WHERE id='${MA}'`);
  await denied(ADMIN_A, `INSERT INTO matches(owner_club_id,date,home_team,away_team,competition,observed_players_ids)
    VALUES ('${A}',now(),'Local','Visitante','Liga',ARRAY['${id(999)}']::uuid[])`);
});

test('entrenadores: categoria y cliente se comprueban tambien en la API y en fotos', async () => {
  assert.deepEqual((await asUser(TRAINER, 'SELECT id FROM players')).rows.map(row => row.id), [PA]);
  const photos = await asUser(TRAINER, `SELECT name FROM storage.objects WHERE bucket_id='player-photos'`);
  assert.deepEqual(photos.rows.map(row => row.name), [`${A}/${PA}.jpg`]);
  await denied(TRAINER, `INSERT INTO player_contacts(player_id,contact_type,note) VALUES ('${YOUNG_A}','Tutor','No permitido')`);
});

test('actividad privada solo visible para SUPERADMIN, sin atribuciones cruzadas', async () => {
  assert.equal((await asUser(SCOUT_A, 'SELECT * FROM scouting_activity')).rows.length, 0);
  assert.equal((await asUser(SCOUT_A, 'SELECT * FROM player_first_opens')).rows.length, 0);
  assert.equal((await asUser(SUPER, 'SELECT * FROM player_first_opens')).rows.length, 2);
  await denied(SCOUT_A, `INSERT INTO player_first_opens(player_id,client_id,actor_user_id,actor_name)
    VALUES ('${YOUNG_A}','${B}','${SCOUT_A}','Scout A')`);
});

test('autor del alta: solo usuarios autorizados por SUPERADMIN y solo de su cliente', async () => {
  const createdQuery = `SELECT actor_name FROM scouting_activity WHERE event_type='player_created'`;
  assert.equal((await asUser(ADMIN_A, createdQuery)).rows.length, 0);
  await denied(ADMIN_A, `UPDATE profiles SET can_view_insertion_author=true WHERE user_id='${ADMIN_A}'`);
  await denied(ADMIN_A, `UPDATE profiles SET can_view_insertion_author=true WHERE user_id='${SCOUT_A}'`);
  assert.equal((await asUser(SUPER, `UPDATE profiles SET can_view_insertion_author=true
    WHERE user_id='${SCOUT_A}' RETURNING id`)).rows.length, 1);
  await db.exec(`UPDATE profiles SET can_view_insertion_author=true WHERE user_id IN ('${SCOUT_A}','${ADMIN_B}','${INACTIVE}')`);
  try {
    assert.deepEqual((await asUser(SCOUT_A, createdQuery)).rows, [{ actor_name: 'Scout A' }]);
    assert.equal((await asUser(ADMIN_A, createdQuery)).rows.length, 0);
    assert.equal((await asUser(ADMIN_B, createdQuery)).rows.length, 0);
    assert.equal((await asUser(INACTIVE, createdQuery)).rows.length, 0);
    assert.equal((await asUser(SCOUT_A, 'SELECT * FROM player_first_opens')).rows.length, 0);
  } finally {
    await db.exec('UPDATE profiles SET can_view_insertion_author=false');
  }
});

test('Storage mantiene la frontera aunque exista una politica antigua abierta', async () => {
  assert.equal((await asUser(SCOUT_A, `SELECT * FROM storage.objects WHERE name='${B}/${PB}.jpg'`)).rows.length, 0);
  assert.equal((await asUser(SCOUT_A, `SELECT * FROM storage.objects WHERE name='${CLUB}.png'`)).rows.length, 1);
  assert.equal((await asUser(SCOUT_A, `SELECT * FROM storage.objects WHERE name='cliente-b-100.jpg'`)).rows.length, 0);
  assert.equal((await asUser(ADMIN_B, `SELECT * FROM storage.objects WHERE name='cliente-b-100.jpg'`)).rows.length, 1);
  await denied(SCOUT_A, `INSERT INTO storage.objects(bucket_id,name) VALUES ('player-photos','${B}/${PB}/ataque.jpg')`);
  assert.equal((await asUser(SCOUT_A, `UPDATE storage.objects SET metadata='{"actualizada":true}'
    WHERE bucket_id='player-photos' AND name='${A}/${PA}.jpg' RETURNING name`)).rows.length, 1);
  assert.equal((await asUser(SCOUT_A, `INSERT INTO storage.objects(bucket_id,name)
    VALUES ('player-photos','sin-club/${PA}.jpg') RETURNING name`)).rows.length, 1);
  await denied(SCOUT_A, `INSERT INTO storage.objects(bucket_id,name) VALUES ('player-photos','sin-club/${PB}.jpg')`);
  await denied(SCOUT_A, `UPDATE storage.objects SET name='${B}/${PB}.jpg' WHERE name='${A}/${PA}.jpg'`);
  assert.equal((await asUser(SCOUT_A, `DELETE FROM storage.objects WHERE name='${B}/${PB}.jpg' RETURNING id`)).rows.length, 0);
  assert.equal((await asUser(ADMIN_B, `DELETE FROM storage.objects WHERE name='cliente-b-100.jpg' RETURNING id`)).rows.length, 0);
  assert.equal((await asUser(SCOUT_A, `INSERT INTO storage.objects(bucket_id,name) VALUES ('player-photos','${A}/${PA}/nueva.jpg') RETURNING id`)).rows.length, 1);
});

test('las fotos son privadas y se conservan los enlaces publicos de marca existentes', async () => {
  const buckets = await db.query<{ id: string; public: boolean }>('SELECT id,public FROM storage.buckets');
  assert.equal(buckets.rows.length, 3);
  assert.equal(buckets.rows.find(row => row.id === 'player-photos')?.public, false);
  assert.equal(buckets.rows.find(row => row.id === 'club-logos')?.public, true);
  assert.equal(buckets.rows.find(row => row.id === 'imagenes-ayuda')?.public, true);
});

test('no se puede usar una referencia de foto propia para abrir archivos ajenos', async () => {
  await db.exec('BEGIN');
  try {
    await db.exec(`UPDATE players SET avatar_url='https://project.test/storage/v1/object/public/player-photos/${B}/${PB}.jpg' WHERE id='${PA}'`);
    await db.query(`SELECT set_config('request.jwt.claim.sub', $1, true),
      set_config('request.jwt.claim.role', 'authenticated', true)`, [SCOUT_A]);
    await db.exec('SET LOCAL ROLE authenticated');
    assert.equal((await db.query(`SELECT * FROM storage.objects WHERE name='${B}/${PB}.jpg'`)).rows.length, 0);
  } finally { await db.exec('ROLLBACK'); }
});

test('un cliente no puede apropiarse de un escudo privado de otro mediante su configuracion', async () => {
  await denied(ADMIN_A, `UPDATE clients SET logo_url='https://project.test/storage/v1/object/public/club-logos/cliente-b-100.jpg' WHERE id='${A}'`);
});

test('las marcas antiguas siguen siendo accesibles aunque el cliente cambie de nombre', async () => {
  await db.exec(`UPDATE clients SET name='Cliente renombrado' WHERE id='${B}'`);
  try {
    assert.equal((await asUser(ADMIN_B, `SELECT name FROM storage.objects WHERE name='cliente-b-100.jpg'`)).rows.length, 1);
    assert.equal((await asUser(SCOUT_A, `SELECT name FROM storage.objects WHERE name='cliente-b-100.jpg'`)).rows.length, 0);
  } finally { await db.exec(`UPDATE clients SET name='Cliente B' WHERE id='${B}'`); }
});

test('un enlace externo con el mismo sufijo no se convierte en permiso de Storage', async () => {
  assert.equal((await asUser(ADMIN_A, `UPDATE clients
    SET logo_url='https://externo.test/club-logos/cliente-b-100.jpg' WHERE id='${A}' RETURNING id`)).rows.length, 1);
  assert.equal((await asUser(ADMIN_A, `SELECT app_private.asset_matches(
    'https://externo.test/club-logos/cliente-b-100.jpg','club-logos','cliente-b-100.jpg') AS allowed`)).rows[0].allowed, false);
});

test('el escudo fechado del catalogo puede actualizarse en su misma ruta', async () => {
  await db.exec(`UPDATE clubs SET logo_url='storage://club-logos/${CLUB}-100.png#v=nueva' WHERE id='${CLUB}'`);
  try {
    assert.equal((await asUser(SCOUT_A, `INSERT INTO storage.objects(bucket_id,name)
      VALUES ('club-logos','${CLUB}-100.png') RETURNING name`)).rows[0].name, `${CLUB}-100.png`);
  } finally { await db.exec(`UPDATE clubs SET logo_url=NULL WHERE id='${CLUB}'`); }
});

test('marcar una imagen privada como escudo del catalogo no la comparte', async () => {
  await db.exec(`UPDATE clubs SET logo_url='https://project.test/storage/v1/object/public/club-logos/cliente-b-100.jpg' WHERE id='${CLUB}'`);
  try {
    assert.equal((await asUser(SCOUT_A, `SELECT * FROM storage.objects WHERE name='cliente-b-100.jpg'`)).rows.length, 0);
    assert.equal((await asUser(ADMIN_B, `SELECT * FROM storage.objects WHERE name='cliente-b-100.jpg'`)).rows.length, 1);
  } finally { await db.exec(`UPDATE clubs SET logo_url=NULL WHERE id='${CLUB}'`); }
});

test('referencias antiguas ambiguas no conceden acceso a ningun cliente', async () => {
  await db.exec(`UPDATE clients SET logo_url='https://project.test/storage/v1/object/public/club-logos/cliente-b-100.jpg' WHERE id='${A}'`);
  try {
    for (const actor of [ADMIN_A, ADMIN_B]) {
      assert.equal((await asUser(actor, `SELECT * FROM storage.objects WHERE name='cliente-b-100.jpg'`)).rows.length, 0);
    }
  } finally { await db.exec(`UPDATE clients SET logo_url=NULL WHERE id='${A}'`); }
});

test('una politica permisiva posterior no elimina la frontera entre clientes', async () => {
  await db.exec('CREATE POLICY regression_open ON players FOR ALL USING (true) WITH CHECK (true)');
  try {
    assert.equal((await asUser(SCOUT_A, 'SELECT * FROM players')).rows.length, 2);
    assert.equal((await asUser(ADMIN_B, 'SELECT * FROM players')).rows.length, 1);
  } finally { await db.exec('DROP POLICY regression_open ON players'); }
});

test('la restauracion elevada se deniega a clientes y admite SUPERADMIN', async () => {
  await denied(ADMIN_A, `SELECT restore_backup_rows('players','[]')`);
  assert.equal((await asUser(SUPER, `SELECT restore_backup_rows('players','[]') AS count`)).rows[0].count, 0);
  assert.equal((await asUser(SUPER, 'SELECT * FROM players')).rows.length, 3);
  assert.equal((await asUser(SUPER, 'SELECT * FROM clients')).rows.length, 2);
});

test('el verificador de metadatos acepta el esquema protegido', async () => {
  await db.exec(await readFile(new URL('../scripts/verify-tenant-isolation.sql', import.meta.url), 'utf8'));
});

test('la migracion aborta atomicamente ante propiedad antigua ambigua', async () => {
  await db.exec(`UPDATE teams SET owner_club_id='${B}' WHERE id='${TA}'`);
  try {
    const migration = await readFile(new URL('../tenant_isolation_migration.sql', import.meta.url), 'utf8');
    await assert.rejects(() => db.exec(migration), /equipos sin propietario o compartidos/i);
    await db.exec('ROLLBACK');
    const result = await db.query<{ owner_club_id: string }>(`SELECT owner_club_id FROM teams WHERE id='${TA}'`);
    assert.equal(result.rows[0].owner_club_id, B);
    assert.equal((await asUser(SCOUT_A, 'SELECT * FROM players')).rows.length, 2);
  } finally {
    await db.exec('ROLLBACK');
    await db.exec(`UPDATE teams SET owner_club_id='${A}' WHERE id='${TA}'`);
  }
});

test('la migracion admite el esquema publicado sin tablas opcionales, sin crearlas', async () => {
  await db.exec('DROP TABLE public.categories; DROP TABLE public.history_logs');
  const migration = await readFile(new URL('../tenant_isolation_migration.sql', import.meta.url), 'utf8');
  await db.exec(migration);
  await db.exec(migration);
  const optional = await db.query(`SELECT to_regclass('public.categories') AS categories,
    to_regclass('public.history_logs') AS history_logs`);
  assert.deepEqual(optional.rows[0], { categories: null, history_logs: null });
  assert.equal((await asUser(SCOUT_A, 'SELECT * FROM players')).rows.length, 2);
  assert.equal((await asUser(ADMIN_B, 'SELECT * FROM players')).rows.length, 1);
  await db.exec(await readFile(new URL('../scripts/verify-tenant-isolation.sql', import.meta.url), 'utf8'));
});

test('las categorias historicas del entrenador se conservan al incorporar category_ids', async () => {
  await db.exec(`ALTER TABLE profiles DROP COLUMN category_ids;
    UPDATE profiles SET category_id='SENIOR' WHERE user_id='${TRAINER}'`);
  const migration = await readFile(new URL('../tenant_isolation_migration.sql', import.meta.url), 'utf8');
  await db.exec(migration);
  assert.deepEqual((await asUser(TRAINER, 'SELECT id FROM players')).rows.map(row => row.id), [PA]);
  assert.deepEqual((await db.query<{ category_ids: string[] }>(
    `SELECT category_ids FROM profiles WHERE user_id='${TRAINER}'`)).rows[0].category_ids, ['SENIOR']);
});
