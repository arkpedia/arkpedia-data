import assert from 'node:assert/strict';
import { test } from 'node:test';
import { temporaryOperators } from '../sync/sync-temporary-operators.mjs';
test('the importer joins only non-obtainable recruits and backups, once per ID', () => {
  const reserve = {
    name: 'Reserve Operator - Melee', isNotObtainable: true, rarity: 'TIER_3',
    profession: 'PIONEER', subProfessionId: 'pioneer', description: 'Blocks 2 enemies',
    position: 'MELEE', phases: [], skills: {}, talents: {},
  };
  const rows = temporaryOperators({
    handbook: {}, ranges: {},
    characters: { a: reserve, b: { ...reserve, isNotObtainable: false }, c: reserve, d: reserve },
    branches: { pioneer: { subProfessionName: 'Pioneer' } },
    topics: { rogue: {
      recruitTickets: {
        single: { professionList: ['WARRIOR'], extraCharIds: ['a', 'b'] },
        multi: { professionList: ['WARRIOR', 'TANK'], extraCharIds: ['a'] },
      },
      items: { a: { type: 'CHARACTER', id: 'a' } },
    } },
    activities: { activity: {
      MULTIPLAY_V3: {}, ACT_FOOTBALL: {},
      AUTOCHESS: { season: { version: { bondInfoDict: {}, charShopChessDatas: {
        one: { backupCharId: 'c' }, two: { backupCharId: 'b' },
      } } } },
    } },
  });
  assert.deepEqual(rows.map(row => row.id), ['a', 'c']);
  assert.deepEqual(rows[0].vouchers, ['Guard']);
  assert.equal(rows[1].mode, 'Stronghold Protocol');
});
