import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Player } from '../src/types';
import { filterAndSortPlayers, type PlayerListFilters } from '../src/lib/playerListFilter';

const base: PlayerListFilters = {
  ownershipFilter: 'ALL', searchTerm: '', statusFilter: 'ALL', posFilter: 'ALL',
  catFilter: 'ALL', clubFilter: 'ALL', ratingFilter: 'ALL', sortConfig: null,
};
const players = [2010, 2011, 2012, 2013, null].map((birth_year, i) => ({ id: String(i), full_name: `P${i}`, birth_year })) as unknown as Player[];
const years = (filters: Partial<PlayerListFilters>) =>
  filterAndSortPlayers(players, { ...base, ...filters }, []).map(p => p.birth_year);

test('birth year range filters inclusively and excludes players without year', () => {
  assert.deepEqual(years({ birthYearFrom: '2011', birthYearTo: '2012' }), [2011, 2012]);
  assert.deepEqual(years({ birthYearFrom: '2012' }), [2012, 2013]);
  assert.deepEqual(years({ birthYearTo: '2010' }), [2010]);
});

test('birth year range accepts reversed bounds and ALL means no filter', () => {
  assert.deepEqual(years({ birthYearFrom: '2013', birthYearTo: '2012' }), [2012, 2013]);
  assert.equal(years({ birthYearFrom: 'ALL', birthYearTo: 'ALL' }).length, 5);
});
