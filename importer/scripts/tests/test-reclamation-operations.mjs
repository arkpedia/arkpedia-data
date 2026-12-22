import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { operations, operationMetadata } from '../stage-pipeline/lib/reclamation.mjs';

const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));

test('V3 maps keep shared parents, the client layout and unknown pool boundaries', () => {
  const stages = ['a', 'b', 'c'].map(stageId => ({ stageId, code: stageId, name: 'Stage ' + stageId }));
  const topic = {
    stageData: stages, mainMapData: { nodes: {}, zones: {} },
    storyStageData: { a: { subStageIdList: ['', 'one', ''] } },
    exploreStageData: { b: { subStagePoolId: 'mine' }, c: { subStagePoolId: 'missing' } },
    randomMapPool: { mine: { elements: { one: {} } } },
    subStageData: { one: { subStageId: 'one', levelId: 'Obt/Sandbox/One', mapPreviewId: 'preview' } },
  };
  const table = { basicInfo: { next: { topicName: 'Next', topicTemplate: 'SANDBOX_V3', topicStartTime: 123 } },
    detail: { SANDBOX_V3: { next: topic } } };
  const result = operations(table);
  assert.deepEqual(result.next.stages.map(s => s.slots), [['', 'one', ''], ['one'], []]);
  assert.equal(result.next.previews.one, 'preview');
  assert.equal(operationMetadata(result).get('obt/sandbox/one').name, 'Stage a');
  assert.throws(() => operations({ basicInfo: {} }, result), /regress/);
  topic.storyStageData.a.subStageIdList = ['bad'];
  assert.throws(() => operations(table), /Invalid Reclamation map/);
});

test('Relaunch Anchor indexes every sublevel and its playable geometry without losing Tales Within the Sand', () => {
  const topic = read('data/ra-operations.json').sandbox_2;
  assert.ok(topic.stages.length >= 29);
  assert.ok(Object.keys(topic.maps).length >= 171);
  const index = read('public/stages-index.json');
  assert.ok(index.filter(s => s.contentId === 'sandbox_1').length >= 106);
  const rows = new Map(index.filter(s => s.contentId === 'sandbox_2').map(s => [s.code, s.slug]));
  const links = new Set(topic.stages.flatMap(s => s.slots));
  for (const [key, level] of Object.entries(topic.maps)) {
    assert.ok(links.has(key));
    const row = read(`data/stages/${rows.get(key)}.json`);
    assert.equal(row.id, level);
    assert.equal(row.reclamationSublevel, key);
    const map = read(`data/stage-geometry/${row.geometry}.json`);
    assert.ok(map.tileGrid.length && map.tileGrid.every(r => r.length === map.cols));
  }
});

test('every enemy fielded by a V3 wave links to a handbook record and back to its map', () => {
  const topics = read('data/ra-operations.json');
  const appearances = read('data/enemy-stage-appearances.json');
  const index = new Map(read('public/enemies-index.json').map(enemy => [enemy.slug, enemy]));
  for (const row of read('public/stages-index.json').filter(stage => Object.hasOwn(topics, stage.contentId))) {
    const { enemies } = read(`data/stages/${row.slug}.json`);
    // The level also configures props and unused enemies. Only declared waves
    // create enemy links on stage pages, including conditional waves.
    for (const ranks of [enemies?.by_rank, enemies?.conditional?.by_rank]) {
      for (const { slug } of Object.values(ranks ?? {}).flat()) {
        assert.ok(index.get(slug)?.appears_in.includes(row.contentId), slug);
        const group = appearances.enemies[slug]?.find(([id]) => appearances.contents[id][1] === row.contentId);
        assert.ok(group?.slice(1).some(id => {
          const [code, stageSlug] = appearances.stages[id];
          return (stageSlug ?? code.toLowerCase()) === row.slug;
        }), `${slug} must link to ${row.slug}`);
      }
    }
  }
});
