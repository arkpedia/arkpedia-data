import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/*
 * An Integrated Strategies theme the CN roguelike_topic_table has and the EN one does not
 * (IS7, rogue_6, in 2026-12) is a declared family of CN-only stages, like the Battleplan
 * season CN runs ahead (test-cn-battleplan-levels.ts) and the Holographic Combat Matrix
 * (test-matrix-levels.ts). A level is admitted only because that theme's CN stage rows list
 * it and a mirror carries it. Its records keep the CN client's text until Global ships the
 * theme, and that text reaches no other stage. Once the EN table lists the theme, the EN
 * tables take over with nothing to remove.
 *
 * gamedata.mjs reads ARKPEDIA_EN and ARKPEDIA_CN on first import, so the trees are set up
 * before any import of it.
 */
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-is-topic-levels-'));
const en = path.join(root, 'en', 'gamedata');
const cn = path.join(root, 'cn');
const write = (file: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
};
const row = (id: string, levelId: string, name: string, extra: object = {}) => ({
  [id]: { id, levelId, levelReplaceIds: {}, code: 'ISW-NO', name, description: `${name}的描述\\n第二行`, ...extra },
});
const rogue5 = {
  topics: { rogue_5: { id: 'rogue_5', name: "Sui's Garden of Grotesqueries", sort: 5 } },
  details: { rogue_5: { stages: row('ro5_n_1_1', 'Obt/Roguelike/RO5/level_rogue5_1-1', 'Whack-A-Mus') } },
};
const enTable = { topics: { ...rogue5.topics }, details: { ...rogue5.details } };
const cnTable = {
  topics: { ...rogue5.topics, rogue_6: { id: 'rogue_6', name: '沉沦者的黑流树海', sort: 6 } },
  details: {
    // The CN row of a theme Global has: its Chinese must never reach a record.
    rogue_5: { stages: row('ro5_n_1_1', 'Obt/Roguelike/RO5/level_rogue5_1-1', '打地鼠') },
    rogue_6: {
      stages: {
        ...row('ro6_n_1_1', 'Obt/Roguelike/RO6/level_rogue6_1-1', '猎犬病原',
          { levelReplaceIds: ['Obt/Roguelike/RO6/dlc1/level_rogue6_1-1_dlc1'] }),
        // Two rows of one level (the normal and the emergency cut) are one stage.
        ...row('ro6_e_1_1', 'Obt/Roguelike/RO6/level_rogue6_1-1', '猎犬病原'),
        // Listed, but no mirror carries the file.
        ...row('ro6_n_1_2', 'Obt/Roguelike/RO6/level_rogue6_1-2', '遗忘时间'),
      },
    },
  },
};
write(path.join(en, 'excel', 'roguelike_topic_table.json'), enTable);
for (const table of ['activity_table', 'sandbox_perm_table', 'sandbox_table', 'crisis_table', 'crisis_v2_table']) {
  write(path.join(en, 'excel', `${table}.json`), {});
}
write(path.join(en, 'excel', 'enemy_handbook_table.json'), {
  enemyData: { enemy_1007_slime: { name: 'Originium Slug', enemyIndex: 'SLG', enemyLevel: 'NORMAL' } },
});
write(path.join(cn, 'gamedata', 'excel', 'roguelike_topic_table.json'), cnTable);
write(path.join(cn, 'gamedata', 'excel', 'enemy_handbook_table.json'), {
  enemyData: {
    enemy_1007_slime: { name: '源石虫', enemyIndex: 'SLG', enemyLevel: 'NORMAL' },
    enemy_2145_cadejo: { name: '卡德霍，黑流之源', enemyIndex: 'CDJ', enemyLevel: 'BOSS' },
  },
});
// Kengxxiao's shape: {enemies: [{Key, Value}]}.
write(path.join(cn, 'gamedata', 'levels', 'enemydata', 'enemy_database.json'), {
  enemies: [
    { Key: 'enemy_2145_cadejo', Value: [{ level: 0, enemyData: { name: { m_defined: true, m_value: '卡德霍，黑流之源' } } }] },
    { Key: 'enemy_2146_cadesd_2', Value: [{ level: 0, enemyData: { name: { m_defined: true, m_value: '痛楚化身2' } } }] },
  ],
});
const ro6 = path.join(cn, 'gamedata', 'levels', 'Obt', 'Roguelike', 'RO6');
write(path.join(ro6, 'level_rogue6_1-1.json'), {});
write(path.join(ro6, 'dlc1', 'level_rogue6_1-1_dlc1.json'), {});
// In the folder, in no row: must never become a stage.
write(path.join(ro6, 'level_rogue6_9-9.json'), {});
write(path.join(en, 'levels', 'obt', 'roguelike', 'ro5', 'level_rogue5_1-1.json'), {});
process.env.ARKPEDIA_EN = en;
process.env.ARKPEDIA_CN = cn;
process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));

// @ts-expect-error The stage pipeline is plain JavaScript.
const levelfiles = () => import('../stage-pipeline/lib/levelfiles.mjs');
// @ts-expect-error The stage pipeline is plain JavaScript.
const gamedata = () => import('../stage-pipeline/lib/gamedata.mjs');
// @ts-expect-error The stage pipeline is plain JavaScript.
const level = () => import('../stage-pipeline/lib/level.mjs');
// @ts-expect-error The stage pipeline is plain JavaScript.
const synthetic = () => import('../stage-pipeline/lib/synthetic.mjs');

test('only a theme the CN table has and the EN table lacks is ahead', async () => {
  const { cnTopicsAhead } = await levelfiles();
  assert.deepEqual(cnTopicsAhead().map((t: { id: string }) => t.id), ['rogue_6']);
  // Global has shipped it: the EN table takes over.
  assert.deepEqual(cnTopicsAhead({ en: cnTable }), []);
  // No CN tables on disk: Global's alone, as before.
  assert.deepEqual(cnTopicsAhead({ cn: null }), []);
});

test('a level is admitted for being listed by that theme and carried by a mirror, nothing else', async () => {
  const { cnTopicLevels } = await levelfiles();
  assert.deepEqual([...cnTopicLevels()].sort(), [
    ['obt/roguelike/ro6/dlc1/level_rogue6_1-1_dlc1', 'rogue_6'],
    ['obt/roguelike/ro6/level_rogue6_1-1', 'rogue_6'],
  ]);
  assert.deepEqual([...cnTopicLevels({ topics: [] })], []);
});

test('the theme keeps the CN names and descriptions; no stage Global has gains one', async () => {
  const { tableLevelMetadata } = await synthetic();
  const meta = tableLevelMetadata();
  assert.equal(meta.get('obt/roguelike/ro6/level_rogue6_1-1').name, '猎犬病原');
  // The CN table writes a line break as a backslash and an n.
  assert.equal(meta.get('obt/roguelike/ro6/level_rogue6_1-1').description, '猎犬病原的描述\n第二行');
  assert.equal(meta.get('obt/roguelike/ro5/level_rogue5_1-1').name, 'Whack-A-Mus');
  assert.equal(tableLevelMetadata({ cnTopics: [] }).get('obt/roguelike/ro6/level_rogue6_1-1'), undefined);
});

test('an IS7 level keeps an inline Chinese enemy name only where Global has no English one', async () => {
  const { forGlobal } = await gamedata();
  const cnLevel = () => ({ enemyDbRefs: [
    { id: 'enemy_1007_slime_2', overwrittenData: { name: { m_defined: true, m_value: '源石虫·α' } } },
    { id: 'enemy_2146_cadesd_2', overwrittenData: { name: { m_defined: true, m_value: '痛楚化身2' } } },
  ] });
  const names = (built: { enemyDbRefs: { overwrittenData: { name?: { m_value: string } } }[] }) => built.enemyDbRefs.map((ref) => ref.overwrittenData.name?.m_value ?? null);
  assert.deepEqual(names(forGlobal(cnLevel(), 'cn', 'x', { keepCnNames: true })), ['Originium Slug', '痛楚化身2']);
  assert.deepEqual(names(forGlobal(cnLevel(), 'cn', 'x')), ['Originium Slug', null]);
});

test('the CN-only enemies are what Global lacks, slugged by id, and none takes an EN slug', async () => {
  const { cnOnlyEnemies, enemyCatalogue } = await level();
  const known = enemyCatalogue();
  const extra = cnOnlyEnemies(known);
  assert.deepEqual([...extra.keys()].sort(), ['enemy_2145_cadejo', 'enemy_2146_cadesd_2']);
  assert.deepEqual(extra.get('enemy_2145_cadejo'), { name: '卡德霍，黑流之源', index: 'CDJ', rank: 'Boss', slug: 'enemy_2145_cadejo' });
  // A database-only variant is named and gets no slug, as the EN ones do.
  assert.equal(extra.get('enemy_2146_cadesd_2').slug, null);
  const clash = new Map([['enemy_1007_slime', { name: 'x', index: null, rank: null, slug: 'enemy_2145_cadejo' }]]);
  assert.throws(() => cnOnlyEnemies(clash), /would take the slug of an EN enemy/);
});
