import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/*
 * The Holographic Combat Matrix (client name recalRune) is a declared family of mode
 * levels: its stages are the rows of recalRuneData in crisis_v2_table, a batch from the EN
 * table where EN lists it and from the CN table otherwise, each level file from the EN
 * mirror where it has one and the CN mirror otherwise. Nothing is admitted for sitting in
 * obt/recalrune/, and the records are filed under a content of their own, named after the
 * stage id the app looks them up by, never after the story stage they recreate (7-18).
 *
 * gamedata.mjs reads ARKPEDIA_EN and ARKPEDIA_CN on first import, so the trees are set up
 * before any import of it.
 */
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'matrix-levels-'));
const en = path.join(root, 'en', 'gamedata');
const cn = path.join(root, 'cn');
const write = (file: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
};
const stage = (id: string, code: string, name: string, levelId = `Obt/Recalrune/${id}`) => ({ [id]: { stageId: id, levelId, levelCode: code, levelName: `#${name}` } });
const batch = (number: number, stages: object) => ({ [`recalRune_season_${number}`]: { seasonId: `recalRune_season_${number}`, sortId: number, startTs: number * 100, stages } });
const batch1 = (name: (code: string) => string) => batch(1, { ...stage('level_recalrune_01-01', '7-18', name('7-18')), ...stage('level_recalrune_01-02', 'LS-4', name('LS-4')) });
const enData = { seasons: batch1((code) => `English ${code}`) };
const cnData = {
  seasons: {
    ...batch1(() => '中文'),
    ...batch(2, {
      ...stage('level_recalrune_02-01', 'M8-8', '中文'),
      // Listed, but no mirror carries the file.
      ...stage('level_recalrune_02-02', '11-6', '中文'),
      // Not a Matrix level: the row points at a story level.
      ...stage('level_recalrune_02-03', 'H6-3', '中文', 'Obt/Main/level_main_06-03'),
    }),
  },
};
write(path.join(en, 'excel', 'crisis_v2_table.json'), { seasonInfoDataMap: {}, recalRuneData: enData });
write(path.join(cn, 'gamedata', 'excel', 'crisis_v2_table.json'), { seasonInfoDataMap: {}, recalRuneData: cnData });
// EN carries batch 1 (one file under another casing in CN too); CN alone carries batch 2.
write(path.join(en, 'levels', 'obt', 'recalrune', 'level_recalrune_01-01.json'), {});
write(path.join(en, 'levels', 'obt', 'recalrune', 'level_recalrune_01-02.json'), {});
const cnMatrix = path.join(cn, 'gamedata', 'levels', 'Obt', 'Recalrune');
write(path.join(cnMatrix, 'level_recalrune_01-01.json'), {});
write(path.join(cnMatrix, 'level_recalrune_02-01.json'), {});
// In the folder, in no table: must never become a stage.
write(path.join(cnMatrix, 'level_recalrune_03-01.json'), {});
write(path.join(cn, 'gamedata', 'levels', 'Obt', 'main', 'level_main_06-03.json'), {});
process.env.ARKPEDIA_EN = en;
process.env.ARKPEDIA_CN = cn;
process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));

// @ts-expect-error The stage pipeline is plain JavaScript.
const levelfiles = () => import('../stage-pipeline/lib/levelfiles.mjs');
// @ts-expect-error The stage pipeline is plain JavaScript.
const synthetic = () => import('../stage-pipeline/lib/synthetic.mjs');

type Row = { id: string; level: string; code: string | null; name: string | null; table: string; file: string; batch: { id: string; number: number } };
const brief = (rows: Row[]) => rows.map((row) => [row.id, row.batch.number, row.code, row.name, row.table, row.file]);

test('a batch comes from the EN table where EN lists it and from the CN table otherwise', async () => {
  const { matrixLevels } = await levelfiles();
  assert.deepEqual(brief(matrixLevels()), [
    ['level_recalrune_01-01', 1, '7-18', 'English 7-18', 'en', 'en'],
    ['level_recalrune_01-02', 1, 'LS-4', 'English LS-4', 'en', 'en'],
    // Batch 2: the CN table and the CN level file, and no Chinese name.
    ['level_recalrune_02-01', 2, 'M8-8', null, 'cn', 'cn'],
  ]);
});

test('without an EN batch the CN table lists it, and the EN level file still wins', async () => {
  const { matrixBatches, matrixLevels } = await levelfiles();
  const batches = matrixBatches({ tables: [['en', undefined], ['cn', cnData]] });
  assert.deepEqual(brief(matrixLevels({ batches })), [
    ['level_recalrune_01-01', 1, '7-18', null, 'cn', 'en'],
    ['level_recalrune_01-02', 1, 'LS-4', null, 'cn', 'en'],
    ['level_recalrune_02-01', 2, 'M8-8', null, 'cn', 'cn'],
  ]);
});

test('only a level the table lists and a mirror carries is admitted', async () => {
  const { matrixBatches, matrixLevels } = await levelfiles();
  const levels = matrixLevels().map((row: Row) => row.level);
  // 03-01 is in the folder and in no table; 02-02 is listed and in no mirror; 02-03 is not a Matrix level.
  assert.ok(!levels.includes('obt/recalrune/level_recalrune_03-01'));
  assert.ok(!levels.includes('obt/recalrune/level_recalrune_02-02'));
  assert.ok(!levels.some((level: string) => level.includes('main')));
  // Without CN tables only what the EN table lists arrives; with neither table, nothing.
  assert.deepEqual(matrixLevels({ batches: matrixBatches({ tables: [['en', enData], ['cn', undefined]] }) }).map((row: Row) => row.id),
    ['level_recalrune_01-01', 'level_recalrune_01-02']);
  assert.deepEqual(matrixLevels({ batches: matrixBatches({ tables: [['en', undefined], ['cn', undefined]] }) }), []);
  assert.deepEqual(matrixLevels({ find: () => null }), []);
});

test('the Matrix is its own content, one entry per batch, and a record is named after its stage id', async () => {
  const { MATRIX_KIND, MATRIX_NAME, matrixLevels } = await levelfiles();
  const { syntheticSlugs } = await synthetic();
  assert.equal(MATRIX_KIND, 'holographic_combat_matrix');
  assert.equal(MATRIX_NAME, 'Holographic Combat Matrix');
  // What contents.mjs registers: the level with no code, under the batch.
  const rows: Row[] = matrixLevels();
  const entries = new Map(rows.map((row) => [`${MATRIX_KIND} ${row.batch.id}`, { levels: new Map() }]));
  const owner = new Map(rows.map((row) => [row.level, `${MATRIX_KIND} ${row.batch.id}`]));
  // The story stages these recreate already hold the bare codes.
  const story = [{ id: 'main_07-16', slug: '7-18' }, { id: 'wk_kc_4', slug: 'ls-4' }];
  const slugs = syntheticSlugs(story, rows.map((row) => row.level), entries, owner, new Map());
  for (const row of rows) assert.equal(slugs.get(`level:${row.level}`), row.id);
  assert.equal(slugs.get('stage:main_07-16'), '7-18');
  assert.equal(slugs.get('stage:wk_kc_4'), 'ls-4');
});

test('the published records: eight stages, each with a map, enemies and where it came from', () => {
  const data = path.join(import.meta.dirname, '..', '..', 'data');
  const read = (file: string) => JSON.parse(fs.readFileSync(path.join(data, file), 'utf8'));
  const contents = read('stages-content.json');
  const excluded = read('excluded-contents.json');
  const expected: Record<string, string> = {
    'level_recalrune_01-01': '7-18', 'level_recalrune_01-02': 'LS-4',
    'level_recalrune_01-03': 'H5-1', 'level_recalrune_01-04': 'H9-2',
    'level_recalrune_02-01': 'M8-8', 'level_recalrune_02-02': '11-6',
    'level_recalrune_02-03': 'H6-3', 'level_recalrune_02-04': 'H11-1',
  };
  for (const [id, code] of Object.entries(expected)) {
    const record = read(`stages/${id}.json`);
    const number = Number(id.slice(16, 18));
    assert.equal(record.slug, id);
    assert.equal(record.id, `obt/recalrune/${id}`);
    assert.equal(record.code, code);
    assert.equal(record.stage_type, 'holographic_combat_matrix');
    assert.deepEqual([record.content.kind, record.content.id, record.content.name, record.content.label],
      ['holographic_combat_matrix', `recalRune_season_${number}`, 'Holographic Combat Matrix', `Batch #${number}`]);
    assert.deepEqual(contents[record.content.id], record.content);
    // Kept out of the stage list, where 7-18 would read as a second copy of the story stage.
    assert.ok(excluded[record.content.id]);
    // Which mirror and table is today's state of the mirrors, not a rule: EN takes over
    // a batch when it carries it. Only that each is named is held here.
    const mirror = record.source_servers.level;
    assert.ok(['en', 'cn'].includes(mirror) && ['en', 'cn'].includes(record.source_servers.table));
    // The name is the EN table's or nothing.
    if (record.source_servers.table !== 'en') assert.equal(record.name, null);
    assert.ok(record.battle.max_life > 0 && record.enemies.total > 0);
    const geometry = read(`stage-geometry/${record.geometry}.json`);
    assert.equal(record.geometry, id);
    assert.ok(geometry.rows > 0 && geometry.cols > 0 && geometry.waves.length > 0);
    // A map read from the CN client says so; an EN one carries no source.
    assert.equal(geometry.source, mirror === 'cn' ? 'cn' : undefined);
    // No Chinese reaches a record: CN-only enemy names are replaced or dropped.
    assert.doesNotMatch(JSON.stringify(record) + JSON.stringify(geometry), /[㐀-鿿]/);
  }
  // The story stage keeps its own record under its own code.
  assert.equal(read('stages/7-18.json').stage_type, 'main');
});
