import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createClient } from '@supabase/supabase-js';
import {
  appendTacticalDictation, clampPitchPosition, createMatchAnalysis, createTacticalBoard,
  readMatchAnalysis, TACTICAL_FORMATIONS,
} from '../src/lib/matchAnalysis';
import { saveMatchAnalysis } from '../src/lib/saveMatchAnalysis';
import { analystImageName } from '../src/lib/analystImage';

test('el JPG usa un nombre legible y seguro con equipo y fecha', () => {
  assert.equal(analystImageName('U.D. Santa Mariña / Juvenil', '2026-10-24T20:00:00Z'),
    'AS-PRO-SCOUT-U-D-Santa-Marina-Juvenil-2026-10-24.jpg');
  assert.equal(analystImageName(' ⚽ ', '2026-10-24'), 'AS-PRO-SCOUT-equipo-2026-10-24.jpg');
  assert.ok(analystImageName('A'.repeat(300), '2026-10-24').length < 120);
});

test('todos los sistemas tienen 11 u 8 fichas sin dorsales y posiciones dentro del campo', () => {
  for (const format of ['F11', 'F8'] as const) {
    for (const formation of TACTICAL_FORMATIONS[format]) {
      const board = createTacticalBoard(format, formation);
      assert.equal(board.players.length, format === 'F11' ? 11 : 8);
      assert.equal(new Set(board.players.map(player => player.id)).size, board.players.length);
      for (const player of board.players) {
        assert.ok(!/\d/.test(player.label));
        assert.deepEqual(clampPitchPosition(player.x, player.y), { x: player.x, y: player.y });
        assert.equal(player.important, false);
      }
    }
  }
  assert.throws(() => createTacticalBoard('F8', '4-3-3'));
});

test('los roles corresponden a cada sistema, con anchura, profundidad y distancias realistas', () => {
  const expected = {
    F11: {
      '4-3-3': ['POR', 'LI', 'DFC', 'DFC', 'LD', 'MC', 'MCD', 'MC', 'EI', 'DC', 'ED'],
      '4-4-2': ['POR', 'LI', 'DFC', 'DFC', 'LD', 'MI', 'MC', 'MC', 'MD', 'DC', 'DC'],
      '4-2-3-1': ['POR', 'LI', 'DFC', 'DFC', 'LD', 'MCD', 'MCD', 'EI', 'MCO', 'ED', 'DC'],
      '4-1-4-1': ['POR', 'LI', 'DFC', 'DFC', 'LD', 'MCD', 'MI', 'MC', 'MC', 'MD', 'DC'],
      '3-5-2': ['POR', 'DFC', 'DFC', 'DFC', 'CAI', 'MC', 'MCD', 'MC', 'CAD', 'DC', 'DC'],
      '3-4-3': ['POR', 'DFC', 'DFC', 'DFC', 'CAI', 'MC', 'MC', 'CAD', 'EI', 'DC', 'ED'],
      '5-3-2': ['POR', 'CAI', 'DFC', 'DFC', 'DFC', 'CAD', 'MC', 'MCD', 'MC', 'DC', 'DC'],
      '5-4-1': ['POR', 'CAI', 'DFC', 'DFC', 'DFC', 'CAD', 'MI', 'MC', 'MC', 'MD', 'DC'],
    },
    F8: {
      '3-3-1': ['POR', 'LI', 'DFC', 'LD', 'MI', 'MC', 'MD', 'DC'],
      '3-2-2': ['POR', 'LI', 'DFC', 'LD', 'MC', 'MC', 'DC', 'DC'],
      '2-3-2': ['POR', 'DFC', 'DFC', 'MI', 'MC', 'MD', 'DC', 'DC'],
      '2-4-1': ['POR', 'DFC', 'DFC', 'MI', 'MC', 'MC', 'MD', 'DC'],
      '3-1-3': ['POR', 'LI', 'DFC', 'LD', 'MCD', 'EI', 'DC', 'ED'],
    },
  };
  for (const format of ['F11', 'F8'] as const) {
    for (const formation of TACTICAL_FORMATIONS[format]) {
      const { players } = createTacticalBoard(format, formation);
      assert.deepEqual(players.map(player => player.label), Reflect.get(expected[format], formation));
      for (const player of players) {
        if (['LI', 'LD', 'CAI', 'CAD'].includes(player.label)) {
          const central = players.find(item => item.label === 'DFC')!;
          assert.ok(player.y < central.y, 'laterales y carrileros deben estar por delante de los centrales');
          assert.ok(player.x < 25 || player.x > 75);
        }
        for (const other of players) {
          if (other.id === player.id) continue;
          const distanceAtSmallPitch = Math.hypot((player.x - other.x) * 2.8, (player.y - other.y) * 4.12);
          assert.ok(distanceAtSmallPitch > 33, `${format} ${formation}: las fichas de 28 px no deben solaparse`);
        }
      }
      const dm = players.filter(player => player.label === 'MCD');
      for (const player of dm) {
        for (const attacker of players.filter(item => ['MC', 'MCO', 'DC', 'EI', 'ED'].includes(item.label))) {
          assert.ok(player.y > attacker.y, 'el pivote queda por detras del ataque');
        }
      }
    }
  }
});

test('cada equipo y sistema es independiente y conserva nombres, destacados y posiciones al recargar', () => {
  const analysis = createMatchAnalysis();
  analysis.home.base.players[1] = { ...analysis.home.base.players[1], label: 'Extremo peligroso', x: 24, y: 42, important: true };
  analysis.home.notes.attack = '- Ataca por fuera.';
  assert.equal(analysis.away.notes.attack, '');
  assert.equal(analysis.home.variant.players[1].important, false);
  assert.equal(analysis.away.base.players[1].important, false);
  assert.deepEqual(readMatchAnalysis(JSON.parse(JSON.stringify(analysis))), analysis);
  assert.deepEqual(readMatchAnalysis({}), createMatchAnalysis());
  assert.deepEqual(readMatchAnalysis(undefined), createMatchAnalysis());
});

test('un analisis desconocido o corrupto se rechaza sin sobrescribirlo', () => {
  for (const invalid of [{ version: 2 }, [], 'texto', { version: 1, home: {} }]) {
    assert.throws(() => readMatchAnalysis(invalid), /formato no válido/);
  }
  const data = createMatchAnalysis();
  data.home.base.players[0].x = NaN;
  assert.throws(() => readMatchAnalysis(data));
  data.home.base.players[0].x = 50;
  data.away.variant.players.pop();
  assert.throws(() => readMatchAnalysis(data));
});

test('el arrastre queda acotado al campo', () => {
  assert.deepEqual(clampPitchPosition(-200, 500), { x: 8, y: 94 });
  assert.deepEqual(clampPitchPosition(500, -200), { x: 92, y: 6 });
});

test('el dictado añade cada frase con guion en su propia linea, conservando el texto anterior', () => {
  assert.equal(
    appendTacticalDictation('- Bloque medio.', 'presiona arriba. deja espacio detrás! vigilar al extremo'),
    '- Bloque medio.\n- Presiona arriba.\n- Deja espacio detrás.\n- Vigilar al extremo.'
  );
  assert.equal(appendTacticalDictation('Nota manual', ''), 'Nota manual');
  assert.equal(appendTacticalDictation('', '- salida corta\n- juega por dentro'), '- Salida corta.\n- Juega por dentro.');
});

test('la migracion es idempotente y preserva partidos, permisos y el analisis guardado', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE public.matches (id text PRIMARY KEY, home_team text NOT NULL);
      INSERT INTO public.matches VALUES ('match-1', 'LOCAL');
      ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
      CREATE POLICY test_policy ON public.matches FOR SELECT USING (true);
    `);
    const sql = await readFile(new URL('../match_analysis_migration.sql', import.meta.url), 'utf8');
    await db.exec(sql);
    assert.deepEqual((await db.query('SELECT tactical_analysis FROM matches')).rows, [{ tactical_analysis: {} }]);
    const analysis = createMatchAnalysis();
    analysis.away.notes.observations = '- Rival peligroso.';
    await db.query('UPDATE matches SET tactical_analysis = $1::jsonb WHERE id = $2', [JSON.stringify(analysis), 'match-1']);
    await db.exec(sql);
    const result = await db.query<{ home_team: string; tactical_analysis: unknown }>('SELECT home_team, tactical_analysis FROM matches');
    assert.equal(result.rows[0].home_team, 'LOCAL');
    assert.deepEqual(readMatchAnalysis(result.rows[0].tactical_analysis), analysis);
    assert.equal((await db.query('SELECT policyname FROM pg_policies WHERE tablename = $1', ['matches'])).rows.length, 1);
    const security = await db.query<{ relrowsecurity: boolean }>("SELECT relrowsecurity FROM pg_class WHERE oid = 'public.matches'::regclass");
    assert.equal(security.rows[0].relrowsecurity, true);
  } finally { await db.close(); }
});

test('el cliente Supabase escribe solo el analisis del partido y lo relee antes de confirmar exito', async () => {
  const analysis = createMatchAnalysis();
  analysis.home.base.players[1].important = true;
  analysis.away.notes.observations = '- Referencia del rival.';
  const requests: { method: string; path: string; body?: unknown }[] = [];
  const reordered = { away: analysis.away, version: 1, home: analysis.home };
  const client = createClient('https://supabase.invalid', 'test-public-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      requests.push({ method: init?.method || 'GET', path: url.pathname + url.search, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(init?.method === 'PATCH'
        ? { id: 'match-test', tactical_analysis: analysis }
        : { tactical_analysis: reordered }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    } },
  });
  const result = await saveMatchAnalysis(client, 'match-test', analysis);
  assert.equal(result.id, 'match-test');
  assert.deepEqual(requests.map(request => request.method), ['PATCH', 'GET']);
  assert.deepEqual(requests[0].body, { tactical_analysis: analysis });
  assert.ok(requests.every(request => new URL(request.path, 'https://supabase.invalid').searchParams.get('id') === 'eq.match-test'));
  assert.equal(new URL(requests[1].path, 'https://supabase.invalid').searchParams.get('select'), 'tactical_analysis');
});

test('el guardado no simula exito ante falta de columna, permisos, partido invisible, fallo de lectura o divergencia', async () => {
  const scenarios = [
    { code: 'PGRST204', status: 400, expected: /Falta habilitar/ },
    { code: '42501', status: 403, expected: /No se pudo guardar/ },
    { code: 'PGRST116', status: 406, expected: /No se pudo guardar/ },
    { code: 'read-error', status: 403, expected: /no se pudo verificar/ },
    { code: 'mismatch', status: 200, expected: /no coincide/ },
    { code: 'mismatch-shape', status: 200, expected: /no coincide/ },
  ];
  for (const scenario of scenarios) {
    const analysis = createMatchAnalysis();
    let count = 0;
    const client = createClient('https://supabase.invalid', 'test-public-key', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: async () => {
        count++;
        const readCase = scenario.code === 'read-error' || scenario.code.startsWith('mismatch');
        const success = readCase && count === 1;
        const malformed = { ...analysis, home: { ...analysis.home, base: {
          ...analysis.home.base, players: { ...analysis.home.base.players },
        } } };
        const body = success ? { id: 'match-test', tactical_analysis: analysis }
          : scenario.code === 'mismatch' ? { tactical_analysis: {} }
            : scenario.code === 'mismatch-shape' ? { tactical_analysis: malformed }
            : { code: scenario.code, message: 'Error controlado de prueba' };
        return new Response(JSON.stringify(body), { status: success ? 200 : scenario.status, headers: { 'Content-Type': 'application/json' } });
      } },
    });
    await assert.rejects(saveMatchAnalysis(client, 'match-test', analysis), scenario.expected);
    assert.equal(count, scenario.code === 'read-error' || scenario.code.startsWith('mismatch') ? 2 : 1);
  }
});
