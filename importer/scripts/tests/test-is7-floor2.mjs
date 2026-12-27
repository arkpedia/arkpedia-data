import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { movementArtifacts, parseLayouts } from '../sync/is7-floor2.mjs';

const data = file => JSON.parse(readFileSync(new URL('../../../source/data/' + file, import.meta.url)));
const snapshot = file => readFileSync(new URL('../../config/is7-floor2/' + file, import.meta.url), 'utf8');
const { layouts, artifacts, source, width, height } = data('is-planner/guide-7.json').floor2;
const charts = snapshot('references/layouts.md');
const hash = text => createHash('sha256').update(text).digest('hex');

test('the exact geometry snapshot, pinned source link and both rights notices survive import', () => {
  assert.equal(hash(charts), '6b11ceb32e53c77c0eaae9e57d9954426ae9457b16e3dcb1af686b9b22ee5a3a');
  assert.match(source.url, /104e3315cf50bc081bb3b1713d972e5539d0635c/);
  assert.match(source.credit, /unverified on Global/);
  assert.equal(source.license, snapshot('LICENSE'));
  assert.equal(source.notice, snapshot('references/LICENSE.md'));
  assert.equal(hash(source.license), 'a31e42e958e1ed068ffefb47c4e945ce65d6a0c711fceb12036c2c5e6e1d1e34');
  assert.equal(hash(source.notice), '45c84c2d224fb43167441a2f0f216373c13b9ef289a6821cf8c817aad2c9a92f');
  assert.deepEqual(parseLayouts(charts), layouts);
});

test('all ten observed start and exit pairs are connected without inventing edges or filling holes', () => {
  assert.deepEqual([width, height], [5, 4]);
  assert.deepEqual(layouts.map(l => [l.start, ...l.exits, l.nodes.length, l.edges.length]), [
    [0, 17, 9, 17, 19], [1, 16, 4, 20, 21], [6, 17, 9, 20, 23], [2, 0, 14, 19, 20],
    [7, 5, 19, 19, 22], [17, 5, 2, 18, 19], [4, 11, 18, 19, 20], [14, 10, 1, 17, 18],
    [19, 0, 4, 19, 20], [19, 2, 9, 16, 17],
  ]);
  for (const layout of layouts) {
    const visited = new Set([layout.start]);
    for (const current of visited) {
      for (const edge of layout.edges) if (edge.includes(current)) edge.forEach(n => visited.add(n));
    }
    assert.deepEqual([...visited].sort((a, b) => a - b), layout.nodes);
    assert.ok(layout.exits.every(exit => visited.has(exit)));
  }
  const seventh = layouts[6];
  assert.ok(!seventh.edges.some(edge => edge.includes(5) && edge.includes(10)));
  assert.deepEqual(seventh.edges.filter(edge => edge.includes(14)).flat().filter(n => n !== 14), [9]);
  // Check every vertical link enumerated in the community errata.
  for (const [id, lower] of [[2, 4], [3, 9], [4, 14], [5, 5], [5, 7], [6, 5], [6, 2], [9, 0], [9, 4], [10, 2], [10, 9]]) {
    assert.ok(layouts[id - 1].edges.some(edge => edge.includes(lower) && edge.includes(lower + 5)));
  }
});

test('corrupt chart input fails instead of presenting impossible routes', () => {
  for (const bad of [
    charts.replace('2,3 / 4,1', '2,3 / 2,3'),
    charts.replace('(0,3)-(1,3)', '(1,3)-(2,3)'),
    charts.replace('(0,3)-(1,3)', '(0,3)-(1,2)'),
    charts.replace('(0,3)-(1,3)', '(5,3)-(4,3)'),
    charts.replace('(0,3)-(1,3)', ''),
    charts.replace('(3,2)-(3,1)', '(1,0)-(1,1)').replace('(0,2)-(0,1)', '(2,0)-(2,1)'),
  ]) assert.throws(() => parseLayouts(bad), /Floor 2/);
});

test('all twelve Global movement Artifacts preserve targeting, offsets, costs, uses and icon paths', () => {
  const relics = new Set(data('is-planner/runs-7.json').artifacts.map(item => item.id));
  const files = new Set(data('assets/public-asset-index.json').files);
  assert.deepEqual(artifacts.map(row => row.uses), [1, 1, 3, 1, 2, 2, 1, 1, 1, 2, 3, 1]);
  assert.deepEqual(artifacts.map(row => row.energyCost), [1, 1, 1, 0, 1, 1, 0, 0, 1, 1, 1, 0]);
  assert.deepEqual(artifacts.map(row => row.offsets?.length ?? null), [8, 8, 8, 12, 12, 12, null, null, null, null, null, 8]);
  for (const row of artifacts) {
    assert.ok(!relics.has(row.id) && files.has(row.icon.slice(1)));
    assert.equal(row.random, row.id.endsWith('_07'));
    assert.equal(row.expires, /_(04|07)$/.test(row.id));
    assert.equal(row.energyGain, row.id.endsWith('_12') ? 3 : 0);
    assert.ok(!row.offsets?.some(([x,y]) => !x && !y));
  }
  assert.ok(artifacts[0].offsets.every(([x,y]) => x * y === 0));
  assert.ok(artifacts[1].offsets.some(([x,y]) => x === 1 && y === -1));
  assert.deepEqual(artifacts[6].targets, ['EVENTS', 'EMPTY']);
  assert.deepEqual(artifacts[8].targets, ['EVENTS', 'EMPTY']);
  assert.deepEqual(artifacts[9].targets, ['BATTLE_SHOP', 'SCRAP_SHOP']);
  assert.throws(() => movementArtifacts({ moveScrapData: {} }, {}, files), /roster/);
});

test('Global main areas retain per-layout dimensions, starts, roads and the right kind of goal', async () => {
  const { buildMainAreas, parseMainAreas } = await import('../sync/is7-floor2.mjs');
  const snapshotText = snapshot('references/main-areas.json');
  assert.equal(hash(snapshotText), '0652d0524da492fa722e2e882741edc66938e5c179fd74beb3a255ed8b00f185');
  const rows = JSON.parse(snapshotText);
  const { floorLayouts: main, floorLayoutSource: credit } = data('is-planner/guide-7.json');
  assert.deepEqual(main, parseMainAreas(rows, 'Bestia Aristócrata'));
  assert.ok(credit.url.includes('104e3315cf50bc081bb3b1713d972e5539d0635c'));
  assert.ok(credit.observationsUrl.includes('b81965ba78918d8d6effb0e5006dc3c9b2e617c9'));
  assert.deepEqual(Object.keys(main), ['1', '3', '4', '5', '6']);
  assert.deepEqual(main[1].map(l => l.start), [5, 6, 7]);
  assert.deepEqual(main[3].map(l => l.start), [14, 14, 8, 22, 3, 4, 25, 32, 5, 20]);
  assert.deepEqual(main[4].map(l => l.start), [0, 1, 3, 11, 12, 20, 28, 29, 37, 30]);
  assert.deepEqual(main[5].map(l => l.start), [30, 42, 42, 42, 23, 34, 5, 33, 7, 9]);
  assert.deepEqual(main[5].map(l => l.width), [10, 10, 10, 10, 10, 10, 10, 9, 10, 10]);
  assert.deepEqual(main[6].map(l => [l.label, l.start, ...l.bosses]), [['Bestia Aristócrata', 12, 15]]);
  assert.equal(Object.values(main).flat().reduce((total, l) => total + l.edges.length, 0), 1188);
  for (const l of Object.values(main).flat()) {
    if ([3,5,6].includes(l.floor)) {
      assert.equal(l.bosses.length, 1);
      assert.deepEqual(l.exits, []);
    } else assert.ok(l.exits.length && !l.bosses);
  }
  assert.throws(() => buildMainAreas({ zones: {}, endings: {} }), /third ending/);
  assert.throws(() => parseMainAreas(rows.slice(1)), /Unexpected/);
  assert.throws(() => parseMainAreas(rows.slice(0, -1)), /Incomplete/);
  for (const change of [{ start: '0,0' }, { targets: ['4,2','4,2'] }, { edges: '4,0-0,1' }, { edges: '0,0-5,0' }]) {
    assert.throws(() => parseMainAreas([{ ...rows[0], ...change }, ...rows.slice(1)]), /floor 1/);
  }
});
