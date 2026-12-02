import test from 'node:test';
import assert from 'node:assert/strict';
import { dedupeRoutes, encodeGeometry } from '../stage-pipeline/lib/encode.mjs';

const route = (row) => ({ motion: 'walk', start: { row, col: 0 }, end: { row, col: 9 }, checkpoints: [], waits: [] });

test('deduplicating routes renumbers the conditional spawns with the waves', () => {
  const geo = {
    routes: [route(1), route(1), route(2), route(1), route(3)],
    waves: [{ spawns: [{ route: 2 }] }],
    conditional_spawns: [{ route: 4 }, { route: 3 }, { route: 2 }, { route: null }],
  };
  const routes = dedupeRoutes(geo);
  assert.equal(routes.length, 3);
  assert.deepEqual(geo.waves[0].spawns, [{ route: 1 }]);
  // Each still walks the route body it named in the level file.
  assert.deepEqual(geo.conditional_spawns.map((spawn) => spawn.route), [2, 0, 1, null]);
  assert.deepEqual(routes[geo.conditional_spawns[0].route], route(3));
});

test('the written conditional file carries the renumbered routes', () => {
  const built = {
    rows: 1, cols: 1, tiles: [],
    routes: [route(1), route(1), route(2)],
    waves: [],
    conditional_spawns: [{ enemy: 'A', enemy_id: 'enemy_a', count: 1, time: 0, route: 2, wave: 0, fragment: 0, source: 'wave', condition: { hidden_group: 'g' } }],
  };
  const { geometry, conditional } = encodeGeometry('sample', built);
  assert.equal(geometry.routes.length, 2);
  assert.equal(conditional[0].route, 1);
});
