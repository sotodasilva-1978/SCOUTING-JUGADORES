import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { parseStorageReference, playerPhotoPath, storageReference } from '../src/lib/storageRefs';

test('las nuevas referencias no contienen tokens ni caducan', () => {
  const ref = storageReference('player-photos', 'cliente/jugador/foto.jpg');
  assert.equal(ref, 'storage://player-photos/cliente/jugador/foto.jpg');
  assert.deepEqual(parseStorageReference(ref), { bucket: 'player-photos', path: 'cliente/jugador/foto.jpg' });
});

test('las URLs antiguas se resuelven por ruta, sin reutilizar sus tokens', () => {
  for (const mode of ['public', 'sign', 'authenticated']) {
    assert.deepEqual(parseStorageReference(`https://project.test/storage/v1/object/${mode}/player-photos/club/foto%201.jpg?token=antiguo`, 'https://project.test'), {
      bucket: 'player-photos', path: 'club/foto 1.jpg',
    });
  }
});

test('no se envía la sesión a hosts externos y se rechazan rutas ambiguas', () => {
  assert.equal(parseStorageReference('https://external.test/storage/v1/object/public/player-photos/a.jpg', 'https://project.test'), null);
  assert.equal(parseStorageReference('data:image/png;base64,AA=='), null);
  assert.equal(parseStorageReference('https://example.test/logo.png'), null);
  assert.throws(() => parseStorageReference('storage://player-photos/a/../b.jpg'));
  assert.throws(() => parseStorageReference('storage://player-photos//b.jpg'));
});

test('las fotos mantienen su ruta, incluidos los formatos historicos', () => {
  assert.equal(playerPhotoPath('jugador', 'cliente'), 'cliente/jugador.jpg');
  for (const path of ['cliente/jugador.jpg', 'sin-club/jugador.jpg', 'cliente/jugador/foto.jpg']) {
    for (const source of [
      storageReference('player-photos', path),
      `https://project.test/storage/v1/object/sign/player-photos/${path}?token=antiguo`,
    ]) {
      assert.equal(playerPhotoPath('jugador', 'cliente', source, 'https://project.test'), path);
    }
  }
  assert.throws(() => playerPhotoPath('jugador', 'cliente', 'storage://player-photos/ajeno/jugador.jpg'));
  assert.throws(() => playerPhotoPath('jugador', 'cliente', 'storage://player-photos/cliente/otro.jpg'));
  assert.throws(() => playerPhotoPath('jugador', 'cliente', 'storage://club-logos/cliente/jugador.jpg'));
});

test('actualizar una foto cambia la version de visualizacion, nunca el nombre del objeto', () => {
  const first = storageReference('player-photos', 'cliente/jugador.jpg', 'primera');
  const second = storageReference('player-photos', 'cliente/jugador.jpg', 'segunda');
  assert.notEqual(first, second);
  assert.deepEqual(parseStorageReference(first), parseStorageReference(second));
  assert.equal(playerPhotoPath('jugador', 'cliente', second), 'cliente/jugador.jpg');
  const special = storageReference('player-photos', 'cliente/foto #1?.jpg', 'version');
  assert.equal(parseStorageReference(special)?.path, 'cliente/foto #1?.jpg');
});

test('el antiguo comando de rotacion rechaza escrituras antes de contactar con Supabase', async () => {
  await assert.rejects(() => promisify(execFile)(process.execPath, [
    '--import', 'tsx', fileURLToPath(new URL('../scripts/rotate-private-assets.ts', import.meta.url)), '--apply',
  ], {
    cwd: fileURLToPath(new URL('..', import.meta.url)), timeout: 15000,
    env: { ...process.env, VITE_SUPABASE_URL: 'https://no-contactar.invalid', SUPABASE_SERVICE_KEY: 'no-usar' },
  }), error => {
    assert.ok(error instanceof Error && 'stderr' in error);
    assert.match(String(error.stderr), /rotacion esta deshabilitada.*No se ha accedido a Supabase/);
    return true;
  });
});
