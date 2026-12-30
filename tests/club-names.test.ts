import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalogClubNames, formatClubName, normalizeClubName, resolveCatalogClubName } from '../src/lib/clubNames';

test('catalog names use uppercase, keep full names and discard empty/duplicate labels', () => {
  assert.deepEqual(catalogClubNames([
    'Arenas de Alcabre', ' ARENAS   DE ALCABRE ', 'S.C.D. ATLANTIDA MATAMA', '', '  ',
    'U.D. Santa Mari\u00f1a', 'ud santa marina',
  ]), ['ARENAS DE ALCABRE', 'S.C.D. ATLANTIDA MATAMA', 'U.D. SANTA MARI\u00d1A']);
});

test('only the catalog supplies suggestions, not historic match or player names', () => {
  const names = catalogClubNames(['S.C.D. ATLANTIDA MATAMA', 'ARENAS DE ALCABRE']);
  assert.equal(names.includes('ATLANTIDA MATAMA'), false);
  assert.equal(names.includes('MOLEDO CF'), false);
  assert.equal(resolveCatalogClubName('ATLANTIDA MATAMA', names), null);
});

test('resolve spelling variants to the exact catalog label without guessing a different club', () => {
  const names = catalogClubNames(['U.D. Santa Mari\u00f1a', 'S.C.D. ATLANTIDA MATAMA']);
  assert.equal(resolveCatalogClubName('ud santa marina', names), 'U.D. SANTA MARI\u00d1A');
  assert.equal(resolveCatalogClubName('scd atlantida matama', names), 'S.C.D. ATLANTIDA MATAMA');
  assert.equal(resolveCatalogClubName('Santa Marina B', names), null);
});

test('new names preserve accents and normalization remains compatible with stored names', () => {
  assert.equal(formatClubName('  pe\u00f1a  deportiva  '), 'PE\u00d1A DEPORTIVA');
  assert.equal(normalizeClubName('U.D. Santa Mari\u00f1a'), 'UD SANTA MARINA');
});
