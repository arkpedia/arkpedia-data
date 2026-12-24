import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = name => JSON.parse(readFileSync(new URL(`../source/data/is-planner/${name}.json`, import.meta.url)));
const archive = read('is1-archive');
const { stages, endings, relics, squads } = archive;

test('Global adventure closed before reward redemption and stays outside planner topics', () => {
  assert.equal(archive.title, "Ceobe's Fungimist");
  assert.equal(archive.noticeUrl, 'https://www.arknights.global/news/431');
  assert.equal(archive.adventureStart, '2021-02-25T10:00:00-07:00');
  assert.equal(archive.adventureEnd, '2021-03-18T03:59:00-07:00');
  assert.equal(archive.rewardsEnd, '2021-03-25T03:59:00-07:00');
  assert.ok(read('themes').themes.every(theme => theme.id > 1));
  assert.match(archive.sourceUrl, /\/en_US\/gamedata\/excel\/roguelike_table\.json$/);
  assert.doesNotMatch(JSON.stringify(archive), /<@|<\/>|\p{Script=Han}/u);
});

test('32 distinct stages with exactly 21 linked emergency conditions', () => {
  assert.equal(stages.length, 32);
  assert.equal(new Set(stages.map(row => row.levelId)).size, 32);
  const ids = new Set();
  for (const stage of stages) {
    assert.ok(stage.name && stage.description);
    assert.match(stage.levelId, /^Activities\/ACT12D6\/level_rogue_/);
    ids.add(stage.id);
    if (stage.code !== 'ISW-NO') {
      assert.equal(stage.emergency, null);
      continue;
    }
    const variant = stage.emergency;
    assert.equal(variant.id, stage.id.replace('ro_n_', 'ro_e_'));
    assert.equal(variant.levelId, stage.levelId);
    assert.match(variant.description, /^Emergency Op Condition: .+/);
    ids.add(variant.id);
  }
  assert.equal(ids.size, 53);
  assert.equal(stages.filter(stage => stage.code === 'ISW-DF').length, 6);
});

test('starting squads stay separate from numbered relics and hidden unlocks stay hidden', () => {
  assert.equal(squads.length, 8);
  assert.equal(relics.length, 182);
  for (const [i, squad] of squads.entries()) {
    assert.equal(squad.id, `relic_b${i + 1}`);
    assert.equal(squad.rarity, 'BORN');
    assert.ok(squad.name && squad.usage);
  }
  for (const [i, relic] of relics.entries()) {
    assert.equal(relic.id, `relic_${i + 1}`);
    assert.equal(relic.sortId, i + 1);
    assert.ok(relic.name && relic.usage && relic.rarity !== 'BORN');
  }
  assert.equal(relics.filter(row => row.unlockCondDesc === '？？？').length, 13);
});

test('ending requirements resolve to historical relics', () => {
  assert.deepEqual(endings.map(({ name, unlockItemId }) =>
    [name, unlockItemId && relics.find(row => row.id === unlockItemId)?.name]), [
    ['Dust of Dreams', null],
    ['Perplexed Traveller', 'Bloodstained Flyer'],
    ['Return to the Wilds', '“Hand Gun”'],
  ]);
});

const theme = read('theme-1');
const book = read('stages-1');
const runs = read('runs-1');

test('historical maps resolve every cell and preserve enemy stats and emergency rules', () => {
  assert.equal(theme.name, archive.title);
  assert.equal(theme.noticeUrl, archive.noticeUrl);
  assert.equal(theme.sourceUrl, archive.sourceUrl);
  assert.equal(theme.id, 1);
  assert.equal(book.season, 1);
  assert.deepEqual(book.difficulties.map(row => row.level), [-1, 0, 1]);
  assert.deepEqual(book.stages.map(row => row.id), stages.map(row => 'is1_' + row.id));
  const enemyIds = new Set();
  for (const [i, stage] of book.stages.entries()) {
    const [variant] = stage.variants;
    assert.ok(variant.noRecord && variant.enemies.length && variant.map.length);
    assert.equal(variant.emergency, stages[i].emergency?.description);
    assert.equal(Boolean(variant.runes), Boolean(variant.emergency));
    for (const row of variant.map) {
      assert.equal(row.length, variant.map[0].length);
      for (const tile of row) assert.ok(variant.tileKinds[tile].k.startsWith('tile_'));
    }
    for (const enemy of variant.enemies) {
      assert.ok(enemy.base.hp > 0 && enemy.icon && enemy.count > 0);
      enemyIds.add(enemy.id);
    }
  }
  assert.equal(enemyIds.size, 94);
  const [sea] = book.stages.find(row => row.name === 'Sea of Fire').variants;
  assert.ok(sea.enemies.some(row => row.id === 'enemy_1024_mortar_2' && row.form === 'emergency'));
  const [last] = book.stages.find(row => row.name === 'Avoid Dangerous Roads').variants;
  assert.equal(last.tileKinds.tile_defup_high.build, 'ranged');
  assert.equal(last.tileKinds.tile_defup.build, 'melee');
});

test('saved run choices use separate IDs, linked ending items and scoped effects', () => {
  assert.equal(runs.season, 1);
  for (const [rows, originals] of [[runs.squads, squads], [runs.artifacts, relics], [runs.endings, endings]]) {
    assert.deepEqual(rows.map(row => row.id), originals.map(row => 'is1_' + row.id));
  }
  for (const ending of runs.endings) {
    assert.equal(ending.steps.length, ending.stepItems.length);
    for (const item of ending.stepItems.flat()) assert.ok(runs.artifacts.some(row => row.id === item.id));
  }
  const relic = n => runs.artifacts.find(row => row.id === 'is1_relic_' + n);
  assert.equal(relic(71).effects[0].selector.deploymentType, 'melee');
  assert.equal(relic(104).effects[0].selector.professionMask, 512);
  assert.deepEqual(relic(180).effects[1].selector.enemyRanks, ['BOSS']);
  assert.equal(relic(150).effects, undefined);
  assert.equal(relic(168).partial, true);
  assert.equal(runs.squads[3].partial, true);
});

test('historical icons and both ending scenes resolve by original game ID', () => {
  const files = new Set(read('../assets/public-asset-index').files);
  const root = '/content-art/integrated-strategies/is1/';
  const rows = [...runs.artifacts, ...runs.squads];
  for (const { id, icon } of rows) assert.equal(icon, root + id.slice('is1_'.length) + '.webp');
  const scenes = runs.endings.map(row => row.art);
  assert.deepEqual(scenes, ['common', 'common', '3'].map(key => root + 'ro_ending_' + key + '.webp'));
  const paths = new Set([...rows.map(row => row.icon), ...scenes]);
  assert.equal(paths.size, 192);
  for (const path of paths) assert.ok(files.has(path.slice(1)), path);
});
