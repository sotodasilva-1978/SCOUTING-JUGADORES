import test from 'node:test';
import assert from 'node:assert/strict';
import { buildImportPreview, buildWorkbookPreview, normalizeFoot, normalizePosition, parseBirthDate, playerDedupeKey } from '../src/lib/playerImport.ts';
import { getOwnClubNames, isOwnClubName, matchesOwnership } from '../src/lib/ownPlayers.ts';
import { categoryFromTeamLabel, getPlayerCategory, getPlayerCategoryLabel } from '../src/lib/playerCategory.ts';

test('identifica jugadores propios por el club y sus alias', () => {
  const own = getOwnClubNames({ name: 'U.D. SANTA MARIÑA' });
  assert.ok(isOwnClubName('U.D. Santa Mariña', own));
  assert.ok(isOwnClubName('UD SANTA MARINA B', own));
  assert.ok(isOwnClubName('Cabral', own));
  assert.ok(isOwnClubName('C.D. CABRAL', own));
  assert.ok(!isOwnClubName('Cabralense', own));
  assert.ok(!isOwnClubName('Coruxo CF', own));
  assert.ok(!isOwnClubName('', own));
  assert.ok(matchesOwnership({ club_name: 'Coruxo CF' }, 'EXTERNAL', own));
  assert.ok(!matchesOwnership({ club_name: 'Cabral' }, 'EXTERNAL', own));
  assert.deepEqual(getOwnClubNames({ name: 'Coruxo CF' }), ['CORUXO CF']);
});

test('interpreta fechas, posiciones y pie en formatos habituales', () => {
  assert.deepEqual(parseBirthDate('07/03/2012'), { date: '2012-03-07', year: 2012 });
  assert.deepEqual(parseBirthDate(new Date(Date.UTC(2011, 0, 15))), { date: '2011-01-15', year: 2011 });
  assert.deepEqual(parseBirthDate(2010), { date: null, year: 2010 });
  assert.deepEqual(parseBirthDate(40909), { date: '2012-01-01', year: 2012 });
  assert.deepEqual(parseBirthDate('31/02/2012'), { date: null, year: null });
  assert.equal(normalizePosition('Portero'), 'POR');
  assert.equal(normalizePosition('Lateral Izquierdo'), 'LI');
  assert.equal(normalizePosition('Delantero centro'), 'DC');
  assert.equal(normalizeFoot('Zurdo'), 'LEFT');
  assert.equal(normalizeFoot('D'), 'RIGHT');
  assert.equal(normalizeFoot('ambos'), 'BOTH');
});

test('construye la vista previa detectando cabeceras, club por defecto y duplicados', () => {
  const rows = [
    ['PLANTILLA INFANTIL', null, null, null, null],
    ['Apellidos', 'Nombre', 'F. Nacimiento', 'Posición', 'Equipo'],
    ['García López', 'PABLO', '07/03/2012', 'Portero', null],
    ['Pérez', 'Iván', '2012', 'Extremo derecho', 'Cabral'],
    [null, null, null, null, null],
    ['Sin nombre', null, '2012', 'MC', null],
    ['García López', 'Pablo', '07/03/2012', 'POR', null],
    ['Ruiz', 'Hugo', '2011', 'DC', null],
  ];
  const existing = new Set([playerDedupeKey('Hugo Ruiz', 2011)]);
  const preview = buildImportPreview(rows, 'U.D. Santa Mariña', existing);

  assert.equal(preview.sheets[0].headerRowNumber, 2);
  assert.equal(preview.rows.length, 5);
  const [pablo, ivan, sinNombre, pabloDup, hugo] = preview.rows;
  assert.equal(pablo.player?.full_name, 'Pablo García López');
  assert.equal(pablo.player?.last_name, 'García López');
  assert.equal(pablo.player?.club_name, 'U.D. SANTA MARIÑA');
  assert.equal(pablo.player?.main_position, 'POR');
  assert.equal(pablo.player?.birth_date, '2012-03-07');
  assert.equal(ivan.player?.club_name, 'CABRAL');
  assert.equal(ivan.player?.birth_year, 2012);
  assert.equal(sinNombre.player, null);
  assert.deepEqual(sinNombre.errors, ['Falta el nombre']);
  assert.ok(pabloDup.duplicate);
  assert.ok(hugo.duplicate);
});

test('acepta "Apellidos, Nombre" en una sola columna', () => {
  const preview = buildImportPreview([['Jugador', 'Dorsal'], ['Souto Varela, Martín', 9]], 'Cabral');
  const player = preview.rows[0].player;
  assert.equal(player?.first_name, 'Martín');
  assert.equal(player?.last_name, 'Souto Varela');
  assert.equal(player?.full_name, 'Martín Souto Varela');
  assert.equal(player?.usual_number, '9');
});

test('importa varias hojas tomando club y equipo del título "CLUB _ EQUIPO"', () => {
  const header = ['Nombre', 'Apellidos', 'Número de teléfono', 'Ciudad', 'Nacionalidad', 'Fecha de nacimiento'];
  const preview = buildWorkbookPreview([
    { sheet: 'CADETE A', data: [
      ['U.D. SANTA MARIÑA _ Cadete A', null, null, null, null, null],
      header,
      ['Pedro', 'Sanchez Alfonso', '\u200e649365789\u202c', 'vigo', 'es', '2012-05-21'],
    ] },
    { sheet: 'CABRAL AB', data: [
      ['C.D Cabral _ Alevin B', null, null, null, null, null],
      header,
      ['Eduardo', 'Blanco', 664033069, null, null, '1976-06-16'],
    ] },
    { sheet: 'CADETE B', data: [
      ['U.D. SANTA MARIÑA _ Cadete B', null, null, null, null, null],
      header,
      ['Pedro', 'Sanchez Alfonso', 649365789, null, null, '2012-05-21'],
    ] },
  ], 'U.D. SANTA MARIÑA');

  const [pedro, eduardo, pedroDup] = preview.rows;
  assert.equal(pedro.team, 'Cadete A');
  assert.equal(pedro.player?.category_id, 'Cadete A / Cadete B');
  assert.equal(pedro.player?.club_name, 'U.D. SANTA MARIÑA');
  assert.equal(pedro.player?.contact_own, '649365789');
  assert.equal(pedro.player?.contact_tutor1, null);
  assert.equal(pedro.player?.area, 'Vigo');
  assert.equal(pedro.player?.nationality, 'España');
  assert.equal(eduardo.player?.club_name, 'C.D CABRAL');
  assert.equal(eduardo.player?.birth_year, null);
  assert.equal(eduardo.player?.birth_date, null);
  assert.match(eduardo.warnings.join(), /descartada.*SENIOR.*ALEVÍN/);
  assert.equal(eduardo.player?.contact_own, null);
  assert.equal(eduardo.player?.contact_tutor1, '664033069');
  assert.ok(pedroDup.duplicate);
  assert.equal(pedroDup.duplicateOf, 'Cadete A');
});

test('un juvenil que juega en el Senior se guarda con su categoría por edad', () => {
  const juvenilYear = new Date().getFullYear() - 18;
  const preview = buildWorkbookPreview([{ sheet: 'SENIOR', data: [
    ['U.D. SANTA MARIÑA _ Senior', null, null],
    ['Nombre', 'Apellidos', 'Fecha de nacimiento'],
    ['Antón', 'Álvarez Rodríguez', `${juvenilYear}-01-25`],
    ['Adrián', 'Díez Martínez', '2002-06-27'],
  ] }], 'U.D. SANTA MARIÑA');
  assert.equal(preview.rows[0].player?.category_id, 'Juvenil');
  assert.equal(preview.rows[1].player?.category_id, 'Senior');
});

test('muestra el equipo del club como categoría y, sin fecha, deduce la categoría del equipo', () => {
  assert.equal(getPlayerCategoryLabel({ category_id: 'Xuvenil A', birth_year: undefined, birth_date: undefined }), 'Xuvenil A');
  assert.equal(getPlayerCategory({ category_id: 'Xuvenil A', birth_year: undefined, birth_date: undefined }), 'JUVENIL');
  assert.equal(getPlayerCategoryLabel({ category_id: 'cat-senior', birth_year: undefined, birth_date: undefined }), 'SIN REGISTRO');
  assert.equal(categoryFromTeamLabel('Prebenxamín B'), 'PRE-BENJAMÍN');
  assert.equal(categoryFromTeamLabel('F-SALA'), 'MINIS');
});
