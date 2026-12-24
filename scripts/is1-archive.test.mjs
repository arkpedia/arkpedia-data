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
