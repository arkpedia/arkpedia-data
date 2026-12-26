import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { newestSeason, startedSeason, strongholdSeasons } from '../lib/stronghold-season.mjs';
import { buildStrongholdSeason, englishFor, parseStacks, strip } from '../build/build-stronghold-season.mjs';
import { officialLines } from '../build/stronghold-official-lines.mjs';

const block = (extra = {}) => ({ bondInfoDict: { yanShip: { bondId: 'yanShip', name: 'Yan', desc: 'x' } }, ...extra });
const day = iso => Date.parse(iso) / 1000;

// Global's shape until now, and the versioned one CN moved to with Regulation.
const seasonal = {
  basicInfo: { act2autochess: { name: 'Stronghold Protocol: Alliance', startTime: day('2026-08-20'), endTime: day('2026-10-01') } },
  activity: { AUTOCHESS_SEASON: { act2autochess: block() }, AUTOCHESS_VERIFY1: { act1vautochess: block() } },
};
const versioned = {
  basicInfo: { act3autochess: { name: '卫戍协议:规程', startTime: day('2026-11-08'), endTime: day('2099-09-08') } },
  autoChessData: { versionInfoDict: { V3_1: { startTime: day('2026-11-08') }, V3_1_1: { startTime: day('2026-12-01') } } },
  activity: { AUTOCHESS: { act3autochess: { V3_1_1: block({ v: 2 }), V3_1: block({ v: 1 }) } } },
};

test('both table shapes are read, and the test event is not a season', () => {
  assert.deepEqual(strongholdSeasons(seasonal).map(s => [s.id, s.version]), [['act2autochess', null]]);
  assert.deepEqual(strongholdSeasons(versioned).map(s => [s.id, s.version]), [['act3autochess', 'V3_1'], ['act3autochess', 'V3_1_1']]);
  // A seasonal block nested once more under its own id is no version.
  const nested = { activity: { AUTOCHESS_SEASON: { act2autochess: { act2autochess: block() } } } };
  assert.equal(strongholdSeasons(nested)[0].version, null);
});

test('Global moves to a season only once it has started there', () => {
  const both = { ...versioned, basicInfo: { ...seasonal.basicInfo, ...versioned.basicInfo }, activity: { ...seasonal.activity, ...versioned.activity } };
  assert.equal(startedSeason(both, day('2026-10-15')).id, 'act2autochess');
  assert.equal(startedSeason(both, day('2026-11-20')).version, 'V3_1');
  assert.equal(startedSeason(both, day('2026-12-21')).version, 'V3_1_1');
  assert.equal(startedSeason(seasonal, day('2026-01-01')), null);
  assert.equal(newestSeason(both).version, 'V3_1_1');
});

test('CN English: official lines first, provisional ones flag the row, the rest stay and are reported', () => {
  const { say, missing } = englishFor('cn', { official: { 甲: 'A' }, lines: { 乙: 'B' } });
  const used = {};
  assert.equal(say('甲\n乙\n丙', used), 'A\nB\n丙');
  assert.deepEqual(used, { provisional: true, untranslated: true });
  assert.deepEqual([...missing], ['丙']);
  const global = englishFor('en');
  const none = {};
  assert.equal(global.say('Already English', none), 'Already English');
  assert.deepEqual(none, {});
  assert.equal(strip('【坚不可摧】\\n<@autochess.dgreen>被动效果</>：<@ba.vup>40</>点'), '【坚不可摧】\n被动效果：40点');
});

test('stack sentences in the English the records use', () => {
  assert.deepEqual(parseStacks('<When Rest Phase ends> +3 stacks to active [Leithanien] and [Precision] Alliances'),
    [{ n: 3, trigger: 'rest-end', cadence: 'round', targets: ['Leithanien', 'Precision'] }]);
  assert.deepEqual(parseStacks('<In battle> On skill activation, +3 stacks to own active Alliance(s) (Can stack up to 6x every round)'),
    [{ n: 3, trigger: 'battle', cadence: 'battle', targets: ['own'] }]);
  assert.deepEqual(parseStacks('<On the first manual refresh of a round> +1 stack to active Add-on Alliances'),
    [{ n: 1, trigger: 'refresh', cadence: 'round', targets: ['add-on'] }]);
  assert.deepEqual(parseStacks('<In battle> When defeated, summons the rightmost [Kazimierz] or [Raid] Operator on Bench and adds +6 stacks to active Alliance(s) of self and the summoned Operator'),
    [{ n: 6, trigger: 'battle', cadence: 'battle', targets: ['own', 'summoned'] }]);
});

/** A small CN Regulation season, shaped as the client ships it. */
function cnSeason() {
  const data = {
    bondInfoDict: {
      yanShip: { bondId: 'yanShip', name: '炎', desc: '【炎】干员攻击力提升', activeCount: 3 },
      ursusShip: { bondId: 'ursusShip', name: '乌萨斯', desc: '新盟约', activeCount: 3 },
    },
    charShopChessDatas: {
      c1a: { chessLevel: 2, charId: 'char_1', goldenChessId: 'c1b', isHidden: false },
      c2a: { chessLevel: 6, charId: 'char_cn_only', goldenChessId: 'c2b', isHidden: false },
      diy: { chessLevel: 6, charId: null, isHidden: false },
    },
    charChessDataDict: {
      c1a: { bondIds: ['yanShip'], garrisonIds: ['g1'] },
      c1b: { bondIds: ['yanShip'], garrisonIds: ['g2'] },
      c2a: { bondIds: ['ursusShip'], garrisonIds: [] },
      c2b: { bondIds: ['ursusShip'], garrisonIds: {} },
    },
    garrisonDataDict: {
      g1: { garrisonDesc: '<获得时>【炎】层数+2', eventTypeDesc: '一次性' },
      g2: { garrisonDesc: '<获得时>【炎】层数+4', eventTypeDesc: '一次性' },
    },
    trapShopChessDatas: { i1: { itemType: 'EQUIP', itemLevel: 1 } },
    trapChessDataDict: { i1: { charId: 'trap_1041_acarm041', effectId: 'e_i1', purchasePrice: 1, upgradeChessId: null } },
    effectInfoDataDict: {
      e_i1: { effectType: 'EQUIP', effectName: '炎国短刀', effectDesc: '攻击力+10%' },
      d1: { effectType: 'BUFF_GAIN', effectName: '补给', effectDesc: '获得装备', effectDecoIconId: 'icon_team_buff' },
    },
    bandDataListDict: {
      band_yan2: { sortId: 1, totalHp: 23, bandDesc: '【黑白相易】\\n拖拽使用', relateBondList: ['yanShip'], inactiveModeIdList: ['mode_fast'] },
      band_new: { sortId: 2, totalHp: 30, bandDesc: '【新】', relateBondList: null, inactiveModeIdList: {} },
    },
    shopCharChessInfoData: { 2: [{ isGolden: false, purchasePrice: 3, chessSoldPrice: 1 }] },
    enemyInfoDict: {},
    modeDataDict: {
      mode_normal: { modeId: 'mode_normal', name: '险境模拟', modeType: 'MULTI', modeDifficulty: 'NORMAL', sortId: 2, activeBondIdList: ['yanShip', 'ursusShip'] },
      mode_fast: { modeId: 'mode_fast', name: '极速模拟', modeType: 'SINGLE', modeDifficulty: 'FAST', sortId: 1, activeBondIdList: ['yanShip'] },
    },
    modeGroupDataDict: { GROUP_FAST: { groupType: 'GROUP_FAST', modeIds: ['mode_fast'] }, GROUP_OFFSEASON: { groupType: 'GROUP_OFFSEASON', modeIds: [] } },
    battleDataDict: { mode_normal: { 14: [{ bossId: 'boss_1', levelId: 'L1' }] } },
    bossInfoDict: { boss_1: { weight: 10, isHidingBoss: false, bloodDataDict: { mode_normal: 1040160, mode_fast: 1 } } },
  };
  return { id: 'act3autochess', version: 'V3_1_1', name: '卫戍协议:规程', start: day('2026-12-01'), data };
}

test('a CN season builds with names by id, provisional English, modes and per-mode boss HP', () => {
  const tables = {
    activity: { autoChessData: { bondInfoDict: { yanShip: { bondType: 'SEASON' }, ursusShip: { bondType: 'SEASON' } }, bandDataDict: { band_yan2: { bandName: '望', bandIconId: 'icon_wang' }, band_new: { bandName: '新人' } } } },
    characters: { char_1: { name: '某甲', profession: 'SNIPER', phases: [{ rangeId: 'r' }] }, char_cn_only: { name: '某乙', profession: 'MEDIC', phases: [] }, char_wang: { name: '望' } },
    ranges: { r: { grids: [{ col: 3 }] } },
    handbook: { boss: { name: '首领', enemyIndex: 'B1', enemyLevel: 'BOSS' } },
    levelEnemies: () => ['boss'],
  };
  const english = {
    activity: { activity: { AUTOCHESS_SEASON: { act2autochess: { bondInfoDict: { yanShip: { name: 'Yan' } } } } } },
    characters: { char_1: { name: 'Alpha' }, char_wang: { name: 'Wang' } },
    handbook: { boss: { name: 'The Boss' } },
  };
  const provisional = {
    names: { alliances: { ursusShip: 'Ursus' }, season: { '卫戍协议:规程': 'Stronghold Protocol: Regulation' } },
    official: { '<获得时>【炎】层数+2': '<When obtained> +2 stacks to [Yan] Alliance', 炎国短刀: 'Yanese Dagger' },
    lines: { '<获得时>【炎】层数+4': '<When obtained> +4 stacks to [Yan] Alliance', '【黑白相易】': '[Black and White Swap]' },
  };
  const { records, missing, unnamed } = buildStrongholdSeason({
    client: 'cn', season: cnSeason(), tables, english, accountMap: { char_cn_only: { name: 'Beta' } }, provisional,
    kept: { operators: [{ operator: 'Alpha', role: ['Economy'] }] },
  });
  assert.deepEqual(records.alliances.map(a => a.alliance), ['Ursus', 'Yan']);
  const alpha = records.stronghold_operators.find(o => o.operator === 'Alpha');
  assert.equal(alpha.base_attribute, '<When obtained> +2 stacks to [Yan] Alliance');
  assert.equal(alpha.provisional, true, 'the promoted line was provisional');
  assert.deepEqual(alpha.role, ['Economy']);
  assert.deepEqual(alpha.stacks, [{ n: 2, trigger: 'obtained', cadence: 'once', targets: ['Yan'] }]);
  assert.equal(alpha.hits_air, true);
  assert.ok(records.stronghold_operators.some(o => o.operator === 'Beta'), 'a CN-only operator takes the site\'s name');
  assert.equal(records.stronghold_operators.length, 2, 'the roster seats are left out');
  assert.equal(records.items[0].gameId, 'acarm041');
  assert.equal(records.alliances.find(a => a.alliance === 'Yan').gameId, 'yanShip');
  assert.equal(records.strategies[0].gameId, 'band_yan2');
  assert.equal(records.strategies[0].artId, 'band_wang');
  assert.equal(records.items[0].name, 'Yanese Dagger');
  assert.equal(records.items[0].icon, '/stronghold-items/acarm041.webp');
  const wang = records.strategies.find(s => s.leader === 'Wang');
  assert.deepEqual([wang.alliances, wang.inactive_modes, wang.warning], [['Yan'], ['mode_fast'], null]);
  assert.equal(records.strategies.find(s => s.leader !== 'Wang').inactive_modes, undefined);
  assert.deepEqual(records.modes.map(m => [m.id, m.alliances, m.groups]), [['mode_fast', ['Yan'], ['GROUP_FAST']], ['mode_normal', ['Yan', 'Ursus'], undefined]]);
  assert.deepEqual(records.bosses[0].hp, { standard: 1040160, perilous: null, ultimate: null, training: null });
  assert.equal(records.bosses[0].name, 'The Boss');
  assert.equal(records.tactical_decisions[0].affects, 'Team');
  assert.deepEqual(records.season, { client: 'cn', id: 'act3autochess', version: 'V3_1_1', name: 'Stronghold Protocol: Regulation', start: '2026-12-01T00:00:00.000Z', provisional: true });
  assert.ok(missing.includes('新盟约'));
  assert.ok(unnamed.some(name => name.includes('band_new')));
});

test('Global wording for a CN line comes from the same ids in a season both clients played', () => {
  const season = (bond, garrison) => ({ activity: { AUTOCHESS_SEASON: { act2autochess: {
    bondInfoDict: { yanShip: { name: bond.name, desc: bond.desc } },
    garrisonDataDict: { g1: { garrisonDesc: garrison, eventTypeDesc: '' } },
  } } } });
  const cn = season({ name: '炎', desc: '一\n二' }, '<获得时>甲\n<售出时>乙\n<@ba.vdown>红</>');
  const en = season({ name: 'Yan', desc: 'One' }, '<When obtained> A\n<When sold> B\n<@ba.vdown>Red</>');
  const lines = officialLines(cn, en);
  assert.deepEqual(lines, { 炎: 'Yan', '<获得时>甲': '<When obtained> A', '<售出时>乙': '<When sold> B', 红: 'Red' });
});

test('versioned equipment, borrow and pool limits, and actual rounds are read from the client', () => {
  const season = cnSeason();
  const { data } = season;
  data.constData = { borrowCount: 30 };
  data.trapChessDataDict.i1.giveBondId = 'yanShip';
  data.trapShopChessDatas.i2 = { itemType: 'EQUIP', itemLevel: 6 };
  data.trapChessDataDict.i2 = { charId: 'trap_1073_acarm073', canGiveBond: true, effectId: 'e_i2' };
  data.effectInfoDataDict.e_i2 = { effectName: 'Damazti Isomorph' };
  data.modeDataDict.mode_fast.activeBondIdList.push('oldShip');
  data.battleDataDict.mode_fast = { 9: [{ bossId: 'boss_1' }] };
  data.bossInfoDict.boss_1.bloodDataDict.unavailable = 100;
  const { records } = buildStrongholdSeason({
    season, client: 'cn',
    tables: {
      activity: { autoChessData: { constData: { specialEnemyNum: 3, specialEnemyNumSingle: 2 } } },
      characters: {}, handbook: {}, ranges: {},
    },
    english: { activity: { activity: { AUTOCHESS_SEASON: { earlier: block({
      bondInfoDict: { yanShip: { name: 'Yan' }, oldShip: { name: 'Historical' } },
    }) } } } },
  });
  assert.equal(records.season.borrowCount, 30);
  assert.equal(records.items[0].alliance, 'Yan');
  assert.equal(records.items[0].can_give_bond, undefined);
  assert.equal(records.items[1].can_give_bond, true);
  assert.equal(records.items[1].alliance, undefined);
  assert.deepEqual(records.modes.map(m => m.pool_count), [2, 3]);
  assert.deepEqual(records.modes[0].alliances, ['Yan', 'Historical']);
  assert.deepEqual(records.bosses[0].round_by_mode, { mode_normal: 14, mode_fast: 9 });
});

test('Regulation portraits cover enemy groups and hidden bosses, preferring the handbook when available', () => {
  const season = cnSeason();
  season.data.enemyInfoDict = { group: ['enemy_9031_acrefd'] };
  const tables = {
    activity: {}, characters: {}, ranges: {},
    handbook: {
      enemy_9035_acspider_2: { enemyIndex: 'SP29', enemyLevel: 'BOSS', name: 'Cocoon' },
      enemy_9031_acrefd: { enemyIndex: 'SP21', name: 'Mirror Wave' },
    },
    levelEnemies: () => ['enemy_9035_acspider_2'],
  };
  const build = enemiesIndex => buildStrongholdSeason({ client: 'en', season, tables, enemiesIndex }).records;
  const fallback = build([]);
  assert.equal(fallback.bosses[0].icon, '/enemies-icons/OpFor Cocoon.webp');
  assert.equal(fallback.stronghold_enemies[0].enemies[0].icon, '/enemies-icons/OpFor Mirror Wave.webp');
  const indexed = build([{ index: 'SP29', icon: '/indexed.webp' }]);
  assert.equal(indexed.bosses[0].icon, '/indexed.webp');
});

test('the provisional table keeps its official lines apart and every CN set row is marked', () => {
  const config = JSON.parse(fs.readFileSync('config/stronghold-provisional-en.json', 'utf8'));
  assert.ok(Object.keys(config.official).length > 1000);
  for (const [cn, en] of Object.entries({ ...config.official, ...config.lines })) assert.notEqual(cn, en);
  const dir = 'data/gamemodes/stronghold-next';
  // The nightly writes the CN set; before its first run there is nothing to read.
  if (!fs.existsSync(`${dir}/season.json`)) return;
  const season = JSON.parse(fs.readFileSync(`${dir}/season.json`, 'utf8'));
  assert.equal(season.client, 'cn');
  assert.equal(season.provisional, true);
  for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.json'))) {
    const content = fs.readFileSync(`${dir}/${file}`, 'utf8');
    assert.doesNotMatch(content, /\p{Script=Han}|\{showtag_|"untranslated": true/u, file);
  }
  if (season.id !== 'act3autochess' || season.version !== 'V3_1_1') return;
  const operators = JSON.parse(fs.readFileSync(`${dir}/stronghold_operators.json`, 'utf8'));
  const nearl = operators.find(o => o.operator === 'Nearl the Radiant Knight');
  for (const stacks of [nearl.stacks, nearl.stacks_promoted]) {
    assert.deepEqual(stacks.map(s => s.targets), [['own', 'summoned']]);
  }
  const santalla = operators.find(o => o.operator === 'Santalla');
  assert.deepEqual(santalla.stacks.map(s => [s.n, s.trigger]), [[3, 'rest-end'], [3, 'rest-start']]);
  assert.equal(santalla.promoted_attribute.split('\n').length, 2);
  const warfarin = operators.find(o => o.operator === 'Warfarin');
  assert.match(warfarin.base_attribute, /start of battle.*1 tile ahead.*skill activation/);
  assert.deepEqual(warfarin.stacks, [{ n: 1, trigger: 'skill', cadence: 'battle', targets: ['ahead'] }]);
  assert.ok(operators.flatMap(o => [...o.stacks, ...o.stacks_promoted]).every(s => s.trigger !== 'unknown'));
  const alliances = JSON.parse(fs.readFileSync(`${dir}/alliances.json`, 'utf8'));
  assert.deepEqual(alliances.filter(a => a.noStack).map(a => a.gameId).sort(), ['emptyShip', 'maniShip', 'soloShip', 'suntShip']);
  const effect = id => alliances.find(a => a.gameId === id).effect;
  assert.match(effect('kjeragShip'), /<With 6 .*every 25 seconds.*Cold/);
  assert.match(effect('siracusaShip'), /<With 6 .*Invisibility.*3%.*Fear for 3 seconds.*10 seconds/);
});

test('the nightly builds the CN season after both table checkouts', () => {
  const run = fs.readFileSync('scripts/content/run-imports.sh', 'utf8');
  assert.match(run, /^stage stronghold-next --needs upstream-cn,upstream-en -- node scripts\/build\/build-stronghold-season\.mjs --client cn$/m);
  assert.ok(JSON.parse(fs.readFileSync('config/import-stages.json', 'utf8')).stages.includes('stronghold-next'));
  assert.match(run, /^stage stronghold-global --needs upstream-en,enemy-index -- node scripts\/build\/build-stronghold-season\.mjs --client en$/m);
  assert.ok(run.indexOf('stage stronghold-global ') < run.indexOf('stage official-stronghold-text '));
});
