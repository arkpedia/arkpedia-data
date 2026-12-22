import assert from 'node:assert/strict';
import { test } from 'node:test';
import { archiveLevels, buildMatrix } from '../stage-pipeline/lib/matrix.mjs';
import { matrixLevels } from '../stage-pipeline/lib/levelfiles.mjs';

const lock = {
  repositories: { 'PuppiizSunniiz/ArknightsGameData_YoStar': { commit: 'global-pin' } },
  cnTables: { repository: 'cn/mirror', commit: 'cn-pin', folder: 'zh_CN/gamedata' },
};

function client(locale, numbers) {
  const seasons = {};
  for (const n of numbers) {
    const seasonId = 'recalRune_season_' + n;
    const stageId = 'level_recalrune_0' + n + '-01';
    const stage = {
      stageId, levelId: 'Obt/Recalrune/' + stageId, levelCode: '7-18', levelName: '#' + locale + n,
      sourceName: 'Origin', sourceType: 'Story', fixedRuneSeriesName: 'Series', levelDesc: 'A\\n<B>',
      runes: { base: {
        runeId: 'base', essential: true, score: 0, sortId: 0,
        packedRune: {
          mutexGroupKey: 'base', description: '<@recalrune.nag>' + locale + '</> <Enemy>',
          runes: [{ key: 'char_attribute_mul', selector: { professionMask: 'MEDIC', buildableMask: 'RANGED' },
            blackboard: [{ key: 'atk', value: 2, valueStr: null }] }],
        },
      } },
    };
    seasons[seasonId] = { seasonId, sortId: n, startTs: locale === 'CN' ? n : n + 10, stages: { [stageId]: stage } };
  }
  return { seasons, constData: { unlockLevelIds: ['hard_05-01'] } };
}

test('a new CN Matrix batch appears, then switches archive and stage data together when Global lists it', () => {
  const cn = client('CN', [3, 1, 2]);
  const previous = buildMatrix({ cn, en: client('EN', [1, 2]), lock });
  assert.deepEqual(previous.batches.map(b => b.official), [true, true, false]);
  assert.equal(previous.batches[2].stages[0].name, null);
  assert.equal(previous.batches[2].stages[0].indicators[0].description, null);
  const archive = buildMatrix({ cn, en: client('EN', [1, 2, 3]), lock, previous });
  const batch = archive.batches[2];
  assert.equal(batch.official, true);
  assert.equal(batch.startTs, 13);
  const stage = batch.stages[0];
  assert.equal(stage.name, 'EN3');
  assert.equal(stage.originalName, 'CN3');
  assert.equal(stage.description, 'A\n<B>');
  assert.equal(stage.indicators[0].description, 'EN <Enemy>');
  assert.equal(stage.indicators[0].originalDescription, 'CN <Enemy>');
  assert.deepEqual(stage.indicators[0].effects[0].selector, { professionMask: 8, buildableMask: 2 });
  assert.deepEqual(stage.indicators[0].effects[0].blackboard, [{ key: 'atk', value: 2 }]);
  const row = matrixLevels({ batches: archiveLevels(archive), find: () => ({ source: 'cn' }) })[2];
  assert.deepEqual([row.table, row.file, row.name], ['en', 'cn', stage.name]);
  assert.match(archive.englishSource, /\/blob\/global-pin\/en_US\/gamedata\/excel\/crisis_v2_table.json$/);
  assert.match(archive.source, /\/blob\/cn-pin\/zh_CN\//);
});

test('reject partial, missing or regressed Matrix tables before replacing published records', () => {
  const cn = client('CN', [1, 2]);
  const en = client('EN', [1, 2]);
  const previous = buildMatrix({ cn, en, lock });
  assert.throws(() => buildMatrix({ cn, lock, previous }), /Missing Matrix seasons/);
  assert.throws(() => buildMatrix({ cn, en: client('EN', [1]), lock, previous }), /regress/);
  const stage = en.seasons.recalRune_season_2.stages['level_recalrune_02-01'];
  stage.runes.base.packedRune.description = '';
  assert.throws(() => buildMatrix({ cn, en, lock, previous }), /Missing Matrix indicator/);
  stage.runes = {};
  assert.throws(() => buildMatrix({ cn, en, lock, previous }), /Incomplete Matrix indicators/);
  en.seasons.recalRune_season_2.stages = {};
  assert.throws(() => buildMatrix({ cn, en, lock, previous }), /Incomplete Matrix batch/);
});
