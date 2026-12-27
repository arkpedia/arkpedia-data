import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { temporaryOperators } from '../sync/sync-temporary-operators.mjs';

const read = file => JSON.parse(fs.readFileSync('data/' + file, 'utf8'));
const operators = read('temporary-operators.json');
const get = id => operators.find(row => row.id === id);

test('temporary records are disjoint from collectible IDs and have published art', () => {
  assert.deepEqual(operators.map(row => row.id), read('operator-import-report.json').excludedStatIds);
  const collectible = new Set(fs.readdirSync('data').filter(dir => /^operators-\dstar$/.test(dir))
    .flatMap(dir => fs.readdirSync('data/' + dir).filter(file => file.endsWith('.json'))
      .map(file => read(dir + '/' + file).internalName)));
  const files = new Set(read('assets/public-asset-index.json').files);
  for (const row of operators) {
    assert(!collectible.has(row.id), row.id);
    assert(files.has('profile-portraits/' + row.id + '_1.webp'), row.id);
    assert(row.phases.length > 0);
    assert.equal(typeof row.trait, 'string');
    for (const skill of row.skills) assert(files.has('profile-skills/' + skill.id + '.webp'), skill.id);
    for (const item of [...row.skills, ...row.talents]) {
      assert(item.name && item.description, row.id);
      assert.doesNotMatch(item.description, /<[@$/]|[{}]/);
    }
  }
});

test('IS ticket classes remain distinct from the actual reserve class', () => {
  const melee = get('char_504_rguard');
  assert.equal(melee.profession, 'Vanguard');
  assert.deepEqual(melee.vouchers, ['Guard', 'Specialist', 'Vanguard']);
  assert.deepEqual(get('char_505_rcast').vouchers, ['Caster', 'Supporter']);
  assert.equal(get('char_506_rmedic').profession, 'Medic');
  assert.equal(operators.filter(row => row.vouchers).length, 5);
  assert.equal(get('char_601_cguard').mode, 'Stronghold Protocol');
  assert.equal(get('char_601_cguard').profession, 'Guard');
});

test('the two Sharp kits keep their own skills, stats and maximum ranks', () => {
  const [original, backup] = operators.filter(row => row.name === 'Sharp');
  assert.deepEqual([original.rarity, backup.rarity], [5, 6]);
  assert.equal(original.phases.at(-1).atk, 957);
  assert.equal(original.skills[0].rank, 'M3');
  assert.equal(original.skills[0].description, "DEF reduces to 0, Max HP +50%, each Attack's ATK increases to 300%");
  assert.deepEqual(backup.skills.map(skill => skill.name), ['Swiftblade', 'Drawing Sword', 'To The Bitter End']);
  assert.equal(backup.talents.length, 2);
  assert.equal(get('char_510_amedic').talents[0].description, 'Targets healed by this unit gain +3 SP');
});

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

test('detail pages have both stat endpoints, deployable base ranges and complete skill and talent ranks', () => {
  const { ranges } = JSON.parse(fs.readFileSync('public/operator-deploy.json', 'utf8'));
  for (const row of operators) {
    assert(row.tags.length && row.tags.every(Boolean));
    for (const phase of row.phases) {
      assert.equal(phase.start.elite, phase.elite);
      assert.equal(phase.start.level, 1);
      assert(phase.level > phase.start.level);
      assert(ranges[phase.rangeId]?.length, row.id);
      for (const key of ['hp', 'atk', 'def', 'res', 'cost', 'redeploy', 'block', 'interval']) {
        assert(Number.isFinite(phase[key]) && Number.isFinite(phase.start[key]), row.id + ' ' + key);
      }
    }
    for (const skill of row.skills) {
      assert.equal(skill.levels.length, skill.rank === 'M3' ? 10 : 7);
      assert.equal(skill.levels.at(-1).description, skill.description);
      skill.levels.forEach((level, i) => {
        assert.equal(level.level, i < 7 ? i + 1 : null);
        assert.equal(level.mastery, i < 7 ? null : i - 6);
        assert.doesNotMatch(level.description, /<[@$/]|[{}]/);
      });
    }
    for (const talent of row.talents) {
      assert.equal(talent.levels.at(-1).description, talent.description);
      for (const level of talent.levels) {
        assert(row.phases[level.elite]?.level >= level.level && level.level >= 1);
        assert(level.name && level.description);
      }
    }
  }
  assert.equal(get('char_508_aguard').phases[0].start.atk, 436);
  assert.deepEqual(get('char_508_aguard').talents[0].levels.map(level => level.elite), [1, 2]);
});

test('each skill grid follows its own rank and form, including Touch at M3', () => {
  const touch = get('char_510_amedic').skillRanges[1];
  assert.deepEqual(touch.changesAt, ['M3']);
  assert.equal(touch.grids[touch.levelRangeIds[8]].cols, 5);
  assert.equal(touch.grids[touch.levelRangeIds[9]].cols, 6);
  const backup = get('char_613_acmedc');
  assert.deepEqual(Object.keys(backup.skillRanges), ['2', '3']);
  for (const row of operators) {
    for (const [slot, change] of Object.entries(row.skillRanges ?? {})) {
      const skill = row.skills[Number(slot) - 1];
      assert.equal(change.skillName, skill.name);
      assert.equal(change.levelRangeIds.length, skill.levels.length);
      assert(change.levelRangeIds.every(id => change.grids[id]?.opCell.length === 2));
    }
  }
});

test('handbook profiles and archives belong to the original character ID only', () => {
  const dossiers = operators.filter(row => row.review);
  assert.deepEqual(dossiers.map(row => row.id), [
    'char_508_aguard', 'char_509_acast', 'char_510_amedic', 'char_511_asnipe', 'char_513_apionr',
  ]);
  for (const row of dossiers) {
    assert.equal(row.basicInfo['Code Name'], row.name);
    assert(row.physicalExam['Physical Strength'] && row.review.official);
    assert.deepEqual(row.files.map(file => file.section), ['Clinical Analysis', 'Archive File 1']);
    assert(row.files.every(file => file.description && !file.unlock));
  }
  assert.equal(get('char_609_acguad').files, undefined);
});
