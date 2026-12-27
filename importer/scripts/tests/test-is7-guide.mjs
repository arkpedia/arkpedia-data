import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildIS7Guide, choiceText } from '../sync/is7-guide.mjs';

const read = file => JSON.parse(readFileSync(new URL('../../../source/data/is-planner/' + file + '-7.json', import.meta.url)));
const guide = read('guide');
const book = read('stages');
const run = read('runs');
const choices = guide.encounters.flatMap(event => event.choices);
const choice = key => choices.find(row => row.id === 'choice_ro6_' + key);
const sourceIds = row => [row.id, ...row.variantIds ?? []];

test('IS7 covers all entry families and visible localized options, grouping repeat variants only once', () => {
  const entries = guide.encounters.flatMap(sourceIds);
  const ids = choices.flatMap(sourceIds);
  assert.equal(entries.length, new Set(entries).size);
  assert.equal(ids.length, new Set(ids).size);
  assert.ok(entries.length >= 59);
  assert.ok(ids.length >= 389);
  assert.ok(!ids.includes('choice_leave') && !ids.includes('choice_ro6_startbuff_7'));
  assert.equal(new Set(guide.encounters.map(event => event.artId).filter(Boolean)).size, 38);
  function localized(value) {
    for (const lang of ['en', 'jp', 'kr']) {
      assert.ok(value[lang]?.trim());
      assert.doesNotMatch(value[lang], /<[@$]|<\/>/);
    }
  }
  for (const event of guide.encounters) {
    localized(event.name);
    localized(event.description);
    if (event.nodeId) assert.ok(guide.nodes.some(node => node.id === event.nodeId));
    if (event.artId) assert.equal(event.art, '/content-art/integrated-strategies/cg/' + event.artId + '.webp');
    for (const row of event.choices) {
      for (const id of sourceIds(row)) {
        const family = id.slice('choice_ro6_'.length, id.lastIndexOf('_'));
        assert.ok(sourceIds(event).includes('scene_ro6_' + family + '_enter'), id);
      }
      localized(row.title);
      assert.ok(row.outcome || row.cost);
      for (const text of [row.outcome, row.cost, row.requirement].filter(Boolean)) localized(text);
    }
  }
  assert.equal(choice('normal4_20').availability, 'follow-up');
  assert.equal(choice('sacrifice2_20').availability, 'conditional');
  assert.equal(choice('sacrifice2_21').availability, 'follow-up');
  assert.equal(choice('normal2_1').requirement.en, 'Have Cage Control Device');
});

test('cost clauses preserve regional wording, numeric limits, and combat or reward warnings', () => {
  assert.equal(choice('normal2_3').cost.en, 'Lose 3 Life Points (down to a minimum of 1 Life Point)');
  assert.equal(choice('chimera2_1').cost.en, 'Lose all Originium Ingots');
  assert.equal(choice('res4_2').cost.en, 'Lose half your Life Points');
  assert.equal(choice('res4_2').outcome.jp, '行動力+5');
  assert.equal(choice('res4_2').outcome.kr, '행동력 5 획득');
  assert.match(choice('end2_1').outcome.en, /Dreadful Foe/);
  assert.equal(choice('end2_1').cost, undefined);
  assert.equal(choice('normal4_26').outcome.en, 'Receive Collectible Hound-Blood Sap');
  const uncertain = { en: 'Lose 1, gain 2', jp: '文', kr: '글' };
  assert.deepEqual(choiceText(uncertain), { outcome: uncertain });
});

test('the guide links only real route steps, artifacts, and available boss variants', () => {
  const artifacts = new Set(run.artifacts.map(row => row.id));
  const endings = new Map(run.endings.map(row => [row.id, row]));
  for (const row of choices) {
    for (const id of row.artifactIds ?? []) assert.ok(artifacts.has(id));
    for (const route of row.routes ?? []) assert.ok(endings.get(route.endingId)?.steps[route.step]);
  }
  assert.deepEqual(choice('scout_3').routes.map(link => link.kind), ['avoid', 'avoid', 'required']);
  assert.deepEqual(choice('scout_3').artifactIds, ['rogue_6_relic_final_3']);
  assert.equal(choice('bomb1_1').routes[0].kind, 'alternative');
  assert.deepEqual(choice('end3_9').artifactIds, ['rogue_6_relic_final_5']);
  assert.deepEqual(choice('end3_10').artifactIds, ['rogue_6_relic_cargo_13']);
  assert.deepEqual(guide.bosses.map(row => row.stageId), book.stages.filter(stage => stage.id.startsWith('ro6_b_')).map(stage => stage.id));
  for (const boss of guide.bosses) {
    assert.ok(boss.tip && boss.icon);
    if (boss.endingId) assert.ok(endings.has(boss.endingId));
  }
  assert.match(guide.nodes.find(row => row.id === 'BATTLE_SHOP').icon, /icon_shop\.webp$/);
  assert.equal(guide.nodes.find(row => row.id === 'BATTLE_BOSS').icon, undefined);
});

test('the importer joins localizations by ID and rejects missing translations or unknown choice families', () => {
  const nodeTypeData = Object.fromEntries(guide.nodes.map(node => [node.id, { name: node.name.en }]));
  const stages = Object.fromEntries(guide.bosses.map(boss => [boss.stageId, { specialNodeId: 'boss_example' }]));
  const details = Object.fromEntries(['en', 'jp', 'kr'].map(lang => [lang, {
    nodeTypeData, stages,
    choiceScenes: { scene_ro6_sample_enter: { id: 'scene_ro6_sample_enter', title: lang, description: 'example' } },
    choices: {
      choice_ro6_sample_1: { id: 'choice_ro6_sample_1', type: 'TRADE', title: lang, description: 'Gain <@ro6.get>1</> Hope' },
      choice_ro6_sample_2: { id: 'choice_ro6_sample_2', isHiddenChoice: true },
    },
  }]));
  const build = () => buildIS7Guide(details, run, book);
  assert.deepEqual(build().encounters[0].choices[0].title, { en: 'en', jp: 'jp', kr: 'kr' });
  details.jp.choices.choice_ro6_sample_1.title = null;
  assert.throws(build, /Missing IS7 jp.choices/);
  details.jp.choices.choice_ro6_sample_1.title = 'jp';
  details.en.choices.choice_ro6_sample_1.id = 'choice_ro6_sample2_1';
  assert.throws(build, /Unmatched IS7 choice/);
});
