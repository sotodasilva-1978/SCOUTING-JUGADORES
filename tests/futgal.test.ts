import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchFutgalPlayer, normalizeFutgalUrl, parseFutgalPlayer } from '../src/lib/futgal.ts';

const URL_OK = 'https://www.futgal.es/pnfg/NPcd/NFG_EstadisticasJugador?cod_primaria=5000274&jugador=12674785&codacta=1463461';

const table = (heading: string, rows: [string, string][]) => `
<table width=150 class=table cellpadding=3> <thead> <tr> <th colspan=2> ${heading} </th> </tr> </thead>
${rows.map(([label, value]) => `<tr> <td>${label}</td> <td width=20 align=center bgcolor="#CCCCCC">${value}</td> </tr>`).join('')}
</table>`;

const html = `<html><body>
<h4><i class="fa fa-user" aria-hidden=true></i> BOUZADA BALADO, DARIO</h4> <h5><strong>Equipo:</strong> CHAPELA C.F.&nbsp;</h5>
<div style="width:100%;text-align:center; "> <br><b>INFANTIL - 2&ordf; FUTGAL,&nbsp;VIGO</b><br> <span class=font-red><strong>Temporada 2026-2027</strong></span> </div>
${table('Partidos', [['Convocados', '13'], ['Titular', '12'], ['Suplente', '1'], ['Jugados', '13']])}
${table('Sanciones', [['Total', '2'], ['Tarjeta amarilla', '1'], ['Doble tarjeta amarilla', '1'], ['Tarjeta roja', '0']])}
${table('Goles', [['Total', '5'], ['Goles por partido', '0.4']])}
</body></html>`;

// Lo que devuelve Futgal cuando el enlace no lleva codacta.
const emptyHtml = `<h4><i class="fa fa-user"></i> BOUZADA BALADO, DARIO</h4> <h5><strong>Equipo:</strong> ,&nbsp;</h5>
<br><b></b><br> <span class=font-red><strong>Temporada </strong></span>${table('Partidos', [['Convocados', '0']])}`;

test('normaliza el enlace y exige jugador y codacta', () => {
  assert.equal(
    normalizeFutgalUrl('https://futgal.es/pnfg/NPcd/NFG_EstadisticasJugador?cod_primaria=5000274&jugador=12674785&codacta=1463461&nueva_ventana='),
    URL_OK,
  );
  assert.equal(normalizeFutgalUrl('https://www.futgal.es/pnfg/NPcd/NFG_EstadisticasJugador?cod_primaria=5000274&jugador=12674785'), null);
  assert.equal(normalizeFutgalUrl('https://evil.example/pnfg/NPcd/NFG_EstadisticasJugador?jugador=1&codacta=2'), null);
  assert.equal(normalizeFutgalUrl('no es una url'), null);
});

test('lee las estadísticas de la ficha', () => {
  const stats = parseFutgalPlayer(html, URL_OK);
  assert.deepEqual(
    { ...stats, url: undefined },
    {
      playerId: '12674785', actaId: '1463461', url: undefined,
      name: 'BOUZADA BALADO, DARIO', team: 'CHAPELA C.F.', competition: 'INFANTIL - 2ª FUTGAL, VIGO', season: '2026/2027',
      called: 13, started: 12, bench: 1, played: 13, yellowCards: 1, doubleYellowCards: 1, redCards: 0, goals: 5,
    },
  );
});

test('avisa cuando la ficha viene vacía por faltar el acta', () => {
  assert.throws(() => parseFutgalPlayer(emptyHtml, URL_OK), /codacta/);
});

test('descarga la ficha reenviando la cookie de sesión tras la redirección a NLogin', async () => {
  const calls: { url: string; cookie: string | undefined }[] = [];
  const fakeFetch = (async (input: string, init: RequestInit) => {
    const cookie = (init.headers as Record<string, string>).Cookie;
    calls.push({ url: input, cookie });
    if (!cookie) {
      return new Response(null, { status: 302, headers: { Location: '/pnfg/NLogin', 'Set-Cookie': 'JSESSIONID=ABC; Path=/pnfg; HttpOnly' } });
    }
    if (input.endsWith('/NLogin')) return new Response(null, { status: 302, headers: { Location: URL_OK } });
    return new Response(Buffer.from(html, 'latin1'), { status: 200, headers: { 'Content-Type': 'text/html;charset=ISO-8859-15' } });
  }) as unknown as typeof fetch;

  const stats = await fetchFutgalPlayer(URL_OK, fakeFetch);
  assert.equal(stats.goals, 5);
  assert.deepEqual(calls.map(c => [c.url.replace('https://www.futgal.es', ''), c.cookie]), [
    [URL_OK.replace('https://www.futgal.es', ''), undefined],
    ['/pnfg/NLogin', 'JSESSIONID=ABC'],
    [URL_OK.replace('https://www.futgal.es', ''), 'JSESSIONID=ABC'],
  ]);
});
