import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
// @ts-expect-error Plain Node stage-pipeline helper.
import { enemySlugs } from '../stage-pipeline/lib/level.mjs';

// build-enemy-records.mjs runs its whole build on import, so it is run as the stage
// refresh runs it: ARKPEDIA_ROOT points its output at a scratch tree and ARKPEDIA_EN
// its input at made-up tables.
const handbook = {
  enemy_1001_alpha: { name: 'Alpha', enemyIndex: 'A1', enemyLevel: 'NORMAL', sortId: 1, hideInHandbook: false, description: 'First.', damageType: ['PHYSIC'], abilityList: [] },
  enemy_1003_new: { name: 'Newcomer', enemyIndex: 'N1', enemyLevel: 'ELITE', sortId: 3, hideInHandbook: false, description: '-', damageType: ['MAGIC'], abilityList: [] },
};
const database = {
  enemy_1001_alpha: [{ level: 0, enemyData: { attributes: { maxHp: { m_defined: true, m_value: 1200 }, atk: { m_defined: true, m_value: 300 } }, skills: [], talentBlackboard: [] } }],
};
const slugs: Map<string, string> = enemySlugs(handbook);
const oldEvent = { id: 'act1side', kind: 'event', name: 'Old Event', label: null, release_date: '2026-01-01' };
// A record whose handbook and database entries have since vanished, exactly as filed.
const gone = { slug: 'gone', id: 'enemy_1002_gone', name: 'Gone', index: 'G1', rank: 'Normal', sort: 2, hidden: false, icon: '/enemies-icons/Gone.webp',
  flavour_text: null, race: null, movement: 'Ground', attack_position: null, damage_type: [], abilities: [], levels: [] };

function tree(root: string) {
  const write = (file: string, value: unknown) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), `${JSON.stringify(value, null, 2)}\n`);
  };
  write('en/excel/enemy_handbook_table.json', { enemyData: handbook, levelInfoList: [], raceData: {} });
  write('en/levels/enemydata/enemy_database.json', database);
  write('data/enemies/Old Event.json', { schema_version: 3, content: oldEvent, enemies: [
    { slug: slugs.get('enemy_1001_alpha'), id: 'enemy_1001_alpha', name: 'Alpha (old)', sort: 1, icon: '/enemies-icons/Alpha.webp' }, gone] });
  // Its content left the stage dataset, and two reruns of the same name could have taken its id.
  write('data/enemies/Twice Rerun.json', { schema_version: 3, content: { id: 'act9side', kind: 'event', name: 'Twice Rerun', label: null }, enemies: [] });
  write('data/enemy_appearances.json', [{ kind: 'event', id: 'act1side', label: null, name: 'Old Event', enemy_count: 1, enemies: [slugs.get('enemy_1001_alpha')] }]);
  write('data/stages-content.json', { act1side: oldEvent,
    act9sre: { id: 'act9sre', kind: 'event', name: 'Twice Rerun', label: null }, act9sre2: { id: 'act9sre2', kind: 'event', name: 'Twice Rerun', label: null } });
  write('data/stages/s1.json', { slug: 's1', content: oldEvent, enemies: { by_rank: { normal: [{ slug: slugs.get('enemy_1001_alpha') }], elite: [{ slug: slugs.get('enemy_1003_new') }] } } });
  write('public/stages-index.json', [{ slug: 's1' }]);
}

test('an enemy the tables stopped describing keeps its record, one with no database entry waits, and an ambiguous re-key is not made -- reported, never fatal', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkpedia-enemies-'));
  try {
    tree(root);
    const run = spawnSync(process.execPath, [path.resolve('scripts/build/build-enemy-records.mjs')], { cwd: root, encoding: 'utf8',
      env: { ...process.env, ARKPEDIA_ROOT: root, ARKPEDIA_EN: path.join(root, 'en'), ARKPEDIA_NOW: '2026-09-23T20:00:00Z' } });
    assert.equal(run.status, 0, run.stderr);
    const bundle = JSON.parse(fs.readFileSync(path.join(root, 'data/enemies/Old Event.json'), 'utf8'));
    // Alpha is rebuilt from the tables; Gone is kept exactly as filed; Newcomer gets no record yet.
    assert.deepEqual(bundle.enemies.map((e: { id: string; name: string }) => [e.id, e.name]), [['enemy_1001_alpha', 'Alpha'], ['enemy_1002_gone', 'Gone']]);
    assert.equal(bundle.enemies[0].levels[0].stats.hp, 1200);
    assert.deepEqual(bundle.enemies[1], gone);
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'data/enemies/Twice Rerun.json'), 'utf8')).content.id, 'act9side');
    const { entries } = JSON.parse(fs.readFileSync(path.join(root, 'data/quarantine.json'), 'utf8'));
    assert.deepEqual(entries.map((e: { key: string; stage: string; action: string }) => [e.key, e.stage, e.action]), [
      ['enemy-bundle:act9side', 'enemies', 'kept-previous'],
      ['enemy:enemy_1002_gone', 'enemies', 'kept-previous'],
      ['enemy:enemy_1003_new', 'enemies', 'omitted-new'],
    ]);
    assert.match(entries[0].reason, /2 contents of the same kind and name could have taken its place \(act9sre, act9sre2\)/);
    assert.match(entries[1].reason, /no enemy_handbook_table or enemy_database entry; its previous record is kept/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('an IS theme only CN has files its CN-only enemies under the CN name, and Global shipping it renames them with no hand step', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkpedia-enemies-cn-'));
  const write = (file: string, value: unknown) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), `${JSON.stringify(value, null, 2)}\n`);
  };
  const read = (file: string) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const row = (hp: number) => [{ level: 0, enemyData: { attributes: { maxHp: { m_defined: true, m_value: hp } }, skills: [], talentBlackboard: [] } }];
  const alpha = handbook.enemy_1001_alpha;
  const cadejo = { name: '卡德霍，黑流之源', enemyIndex: 'CDJ', enemyLevel: 'BOSS', sortId: 9, hideInHandbook: false, description: '-', damageType: ['PHYSIC'], abilityList: [] };
  const theme = (name: string, release: string | null) => ({ kind: 'integrated_strategies', id: 'rogue_6', label: 'IS7', name, release_date: release });
  const run = () => spawnSync(process.execPath, [path.resolve('scripts/build/build-enemy-records.mjs')], { cwd: root, encoding: 'utf8',
    env: { ...process.env, ARKPEDIA_ROOT: root, ARKPEDIA_EN: path.join(root, 'en'), ARKPEDIA_CN: path.join(root, 'cn'), ARKPEDIA_NOW: '2026-12-21T20:00:00Z' } });
  const stage = (content: object, enemySlug: string) => {
    write('data/stages-content.json', { rogue_6: content });
    write('data/stages/s7.json', { slug: 's7', content, enemies: { by_rank: { Normal: [{ slug: slugs.get('enemy_1001_alpha') }], Boss: [{ slug: enemySlug }] } } });
  };
  try {
    // CN has run the theme, Global has not: Cadejo is in the CN tables only (Kengxxiao's database shape).
    write('en/excel/enemy_handbook_table.json', { enemyData: { enemy_1001_alpha: alpha }, levelInfoList: [], raceData: {} });
    write('en/levels/enemydata/enemy_database.json', { enemy_1001_alpha: row(1200) });
    write('cn/gamedata/excel/enemy_handbook_table.json', { enemyData: { enemy_1001_alpha: { ...alpha, name: '阿尔法' }, enemy_2145_cadejo: cadejo }, levelInfoList: [], raceData: {} });
    write('cn/gamedata/levels/enemydata/enemy_database.json', { enemies: [{ Key: 'enemy_2145_cadejo', Value: row(150000) }] });
    fs.mkdirSync(path.join(root, 'data/enemies'), { recursive: true });
    write('data/enemy_appearances.json', []);
    write('public/stages-index.json', [{ slug: 's7' }]);
    stage(theme('沉沦者的黑流树海', null), 'enemy_2145_cadejo');
    let result = run();
    assert.equal(result.status, 0, result.stderr);
    let bundle = read('data/enemies/沉沦者的黑流树海.json');
    assert.deepEqual(bundle.enemies.map((e: { slug: string; name: string; icon: string }) => [e.slug, e.name, e.icon]), [
      [slugs.get('enemy_1001_alpha'), 'Alpha', '/enemies-icons/Alpha.webp'],
      ['enemy_2145_cadejo', '卡德霍，黑流之源', '/enemies-icons/enemy_2145_cadejo.webp'],
    ]);
    assert.equal(bundle.enemies[1].levels[0].stats.hp, 150000);
    assert.deepEqual(read('data/enemy_appearances.json')[0].enemies, [slugs.get('enemy_1001_alpha'), 'enemy_2145_cadejo']);

    // A second CN-only theme can still field this boss when Global's
    // initial release of the first one does not. Keep its existing icon.
    const second = { ...theme('下一个主题', null), id: 'rogue_7', label: 'IS8' };
    const first = theme('The Black Flow', '2027-06-01');
    stage(first, slugs.get('enemy_1001_alpha')!);
    write('data/stages-content.json', { rogue_6: first, rogue_7: second });
    write('data/stages/s8.json', { slug: 's8', content: second, enemies: { by_rank: { Boss: [{ slug: 'enemy_2145_cadejo' }] } } });
    write('public/stages-index.json', [{ slug: 's7' }, { slug: 's8' }]);
    result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(read('data/enemies/下一个主题.json').enemies, [bundle.enemies[1]]);
    assert.deepEqual(read('data/enemy_appearances.json').find((r: { id: string }) => r.id === 'rogue_7').enemies, ['enemy_2145_cadejo']);

    // Reset the CN fixture to exercise the launch without a second theme.
    fs.rmSync(path.join(root, 'data/enemies/下一个主题.json'));
    fs.rmSync(path.join(root, 'data/enemies/The Black Flow.json'));
    write('data/enemies/沉沦者的黑流树海.json', bundle);
    write('data/enemy_appearances.json', [{ ...bundle.content, enemy_count: 2, enemies: bundle.enemies.map((e: { slug: string }) => e.slug) }]);
    write('public/stages-index.json', [{ slug: 's7' }]);

    // Global initially ships only the base theme. Its stages no longer field
    // the CN expansion boss, which remains in both CN tables.
    stage(theme('The Black Flow', '2027-06-01'), slugs.get('enemy_1001_alpha')!);
    result = run();
    assert.equal(result.status, 0, result.stderr);
    const initial = read('data/enemies/The Black Flow.json');
    assert.deepEqual(initial.enemies.map((e: { id: string }) => e.id), ['enemy_1001_alpha']);
    const firstAppearance = read('data/enemy_appearances.json')[0];
    assert.deepEqual(firstAppearance.enemies, [slugs.get('enemy_1001_alpha')]);
    assert.equal(firstAppearance.enemy_count, 1);

    // The icon published for CN is still available when the expansion arrives.
    write('data/assets/public-asset-index.json', { files: ['enemies-icons/enemy_2145_cadejo.webp'] });
    // Global ships the expansion and the EN tables now have Cadejo.
    write('en/excel/enemy_handbook_table.json', { enemyData: { enemy_1001_alpha: alpha, enemy_2145_cadejo: { ...cadejo, name: 'Cadejo' } }, levelInfoList: [], raceData: {} });
    write('en/levels/enemydata/enemy_database.json', { enemy_1001_alpha: row(1200), enemy_2145_cadejo: row(150000) });
    stage(theme('The Black Flow', '2027-06-01'), 'cadejo');
    result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!fs.existsSync(path.join(root, 'data/enemies/沉沦者的黑流树海.json')), 'the CN-named bundle is renamed');
    bundle = read('data/enemies/The Black Flow.json');
    assert.deepEqual(bundle.content, theme('The Black Flow', '2027-06-01'));
    // The slug and name are Global's now; the icon path stays, as every recorded icon does.
    assert.deepEqual(bundle.enemies.map((e: { slug: string; name: string; icon: string }) => [e.slug, e.name, e.icon]).at(-1),
      ['cadejo', 'Cadejo', '/enemies-icons/enemy_2145_cadejo.webp']);
    const [appearance] = read('data/enemy_appearances.json');
    assert.deepEqual([appearance.name, appearance.enemies], ['The Black Flow', [slugs.get('enemy_1001_alpha'), 'cadejo'].sort()]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
