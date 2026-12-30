import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  careerStatAvailability,
  careerTeamDisplay,
  isLaPreferenteSyncDue,
  normalizeLaPreferenteUrl,
  parseLaPreferentePlayer,
  planCareerSync,
} from '../src/lib/lapreferente.ts';

const row = (season: string | null, teamId: string, pos: string, team: string, comp: string, stats: string[] | null) => `
<tr class="size12" style="background-color:#E0E0E0">
  ${season ? `<td onClick="x" rowspan="1"><span style="font-weight:bold">${season}</span></td>` : ''}
  <td style="width:27px"><img src="e.png" onClick="window.location='index.php?IDequipo=${teamId}&temp_equipo=1'"></td>
  <td>${pos}</td>
  <td onClick="y" class="efectoHover">
    <p>${team}
    <p>${comp}</p>
  </td><td></td>
  ${stats ? stats.map(s => `<td >${s}</td>`).join('') : '<td  colspan="10">No hay datos disponibles</td>'}
</tr>`;

const html = `<html><head><title>Jugador Prueba - Club Ejemplo :: Fútbol</title></head><body>
<table><tr><th>Trayectoria como Jugador</th></tr>
${row('2026/2027', '100', '11º', 'Club de Ejemplo Cadete', 'Preferente - Grupo 3', ['12', '12', '12', '1.054', '10', '0', '0', '5', '1', '6'])}
${row('2025/2026', '200', '2º', 'Club Ejemplo B Cadete', 'Tercera Gr.2', ['26', '26', '23', '1.917', '13', '1', '0', '18', '4', '4'])}
${row(null, '300', '-', 'Club Ejemplo Infantil', '', null)}
<tr class="totales"><th colspan="5">TOTALES:</th></tr></table></body></html>`;

const parsed = parseLaPreferentePlayer(html, 'https://www.lapreferente.com/J999/club/jugador.html');

test('lee la trayectoria con temporadas agrupadas, miles y filas sin datos', () => {
  assert.equal(parsed.name, 'Jugador Prueba');
  assert.equal(parsed.playerId, '999');
  assert.deepEqual(parsed.seasons.map(s => [s.season, s.teamId, s.team]), [
    ['2026/2027', '100', 'Club de Ejemplo Cadete'],
    ['2025/2026', '200', 'Club Ejemplo B Cadete'],
    ['2025/2026', '300', 'Club Ejemplo Infantil'],
  ]);
  const current = parsed.seasons[0];
  assert.equal(current.teamPosition, '11º');
  assert.deepEqual(
    [current.called, current.played, current.started, current.minutes, current.goals, current.yellowCards, current.redCards, current.won, current.drawn, current.lost],
    [12, 12, 12, 1054, 10, 0, 0, 5, 1, 6],
  );
  assert.equal(parsed.seasons[2].hasData, false);
  assert.equal(parsed.seasons[2].played, 0);
});

test('solo acepta fichas de jugador de lapreferente.com', () => {
  assert.equal(normalizeLaPreferenteUrl('lapreferente.com/J1/x.html'), null);
  assert.equal(normalizeLaPreferenteUrl('https://evil.com/?u=https://www.lapreferente.com/J1/x.html'), null);
  assert.equal(normalizeLaPreferenteUrl('https://www.lapreferente.com/E123/equipo.html'), null);
  assert.equal(normalizeLaPreferenteUrl(' https://lapreferente.com/J632126/a/b.html?x=1 '), 'https://www.lapreferente.com/J632126/a/b.html');
  assert.equal(normalizeLaPreferenteUrl('https://www.lapreferente.com/J683499C28609/ed-salvaterra/pablo-perez.html'), 'https://www.lapreferente.com/J683499/ed-salvaterra/pablo-perez.html');
});

test('primera sincronización importa todo y enlaza el club; después solo la temporada actual', () => {
  const clubs = [{ id: 'c1', name: 'CLUB EJEMPLO F.C.' }];
  const first = planCareerSync(parsed, [], clubs, true);
  assert.equal(first.inserts.length, 3);
  assert.ok(first.inserts.every(p => p.club_id === 'c1'));
  assert.deepEqual(first.inserts.map(p => p.category), ['CADETE', 'CADETE', 'INFANTIL']);

  const existing = first.inserts.map((p, i) => ({ id: `r${i}`, season: p.season, team_name: p.team_name, external_ref: p.external_ref }));
  const weekly = planCareerSync(parsed, existing, clubs, false);
  assert.equal(weekly.currentSeason, '2026/2027');
  assert.equal(weekly.inserts.length, 0);
  assert.deepEqual(weekly.updates.map(u => u.id), ['r0']);
});

test('reutiliza una fila manual equivalente en vez de duplicarla', () => {
  const manual = [{ id: 'm1', season: '2025/2026', team_name: 'club ejemplo b cadete', external_ref: null }];
  const plan = planCareerSync(parsed, manual, [], true);
  assert.deepEqual(plan.updates.map(u => u.id), ['m1']);
  assert.equal(plan.inserts.length, 2);
});

test('la trayectoria no repite categoría ni club y conserva la letra del equipo', () => {
  const club = 'RACING CASTRELOS F.C.';
  assert.deepEqual(careerTeamDisplay('Rácing de Castrelos Cadete', club), { club, letter: '', team: '' });
  assert.deepEqual(careerTeamDisplay('Rácing Castrelos B Cadete', club), { club, letter: 'B', team: '' });
  assert.deepEqual(careerTeamDisplay('Cadete A', club), { club, letter: 'A', team: '' });
  assert.deepEqual(careerTeamDisplay('Escola DSF B Infantil', club), { club, letter: '', team: 'Escola DSF B' });
  assert.deepEqual(careerTeamDisplay('Coruxo C Juvenil', ''), { club: 'Coruxo', letter: 'C', team: '' });
});

test('minutos y goles sin computar (infantil rotativo, fútbol 8) se marcan como no disponibles', () => {
  assert.deepEqual(careerStatAvailability({ category: 'INFANTIL', matches_played: 23, minutes_played: 0, goals: 1 }), { minutes: false, goals: true });
  assert.deepEqual(careerStatAvailability({ category: 'ALEVÍN', matches_played: 20, minutes_played: 0, goals: 0 }), { minutes: false, goals: false });
  assert.deepEqual(careerStatAvailability({ category: 'CADETE', matches_played: 12, minutes_played: 1054, goals: 0 }), { minutes: true, goals: true });
  assert.deepEqual(careerStatAvailability({ category: 'BENJAMIN', matches_played: 0, minutes_played: 0, goals: 0 }), { minutes: true, goals: true });
});

test('toca actualizar si no se sincronizó desde el último lunes', () => {
  const wednesday = new Date(2026, 11, 30, 12);
  assert.equal(isLaPreferenteSyncDue(null, wednesday), true);
  assert.equal(isLaPreferenteSyncDue(new Date(2026, 11, 28, 9).toISOString(), wednesday), false);
  assert.equal(isLaPreferenteSyncDue(new Date(2026, 11, 27, 23).toISOString(), wednesday), true);
});
