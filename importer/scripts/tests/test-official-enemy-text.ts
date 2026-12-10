import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error JavaScript importer is also run directly by the refresh job.
import { officialEnemyText, pairedText, syncOfficialEnemyText, LANGUAGES, OUTPUT } from '../sync/sync-official-enemy-text.mjs';
// @ts-expect-error JavaScript importer is also run directly by the refresh job.
import { handbookAbilities, handbookDescription } from '../build/enemy-handbook-text.mjs';

/* Rows as the four clients' enemy_handbook_table carries them (2026-12-10): the game's keyword
   link (<$ba.stun>) is markup and comes out, a name in angle brackets (<警備塔>) is the game's
   own text and stays; '-' is the handbook's "no description". */
const slug = {
  en: { description: 'An infected wild creature.', abilityList: {} },
  jp: { description: '野生の感染生物。', abilityList: {} },
  kr: { description: '야생의 감염 생물.', abilityList: {} },
  cn: { description: '野生的被感染生物。', abilityList: [] },
};
const guard = {
  en: { description: 'A <@ba.kw>trained</> guard.', abilityList: [{ text: 'Attacks <$ba.stun>Stun</> the target', textFormat: 'SILENCE' }, { text: 'Hit by the <Guard Tower>, loses its shield', textFormat: 'NORMAL' }] },
  jp: { description: '訓練された衛兵。', abilityList: [{ text: '攻撃が対象を<$ba.stun>スタン</>させる', textFormat: 'SILENCE' }, { text: '<警備塔>の攻撃を受けるとシールドを失う', textFormat: 'NORMAL' }] },
  // KR has a third line English does not: the count differs, so KR keeps English abilities.
  kr: { description: '훈련된 경비병.', abilityList: [{ text: '공격 시 기절', textFormat: 'SILENCE' }, { text: '경비탑', textFormat: 'NORMAL' }, { text: '추가', textFormat: 'NORMAL' }] },
  // CN has two lines too, but in the other order of format: the silence mark would sit on the
  // wrong line, so CN keeps English abilities.
  cn: { description: '训练有素的卫兵。', abilityList: [{ text: '警备塔', textFormat: 'NORMAL' }, { text: '攻击使目标晕眩', textFormat: 'SILENCE' }] },
};
const handbook = (region: 'en' | 'jp' | 'kr' | 'cn', extra: Record<string, unknown> = {}) => ({
  enemyData: {
    enemy_1007_slime: slug[region],
    enemy_2001_guard: guard[region],
    // English edited by hand on the site (below): the client's text never replaces it.
    enemy_2002_edited: { description: region === 'en' ? 'Upstream words.' : `${region} words`, abilityList: [{ text: region === 'en' ? 'Upstream line' : `${region} line`, textFormat: 'NORMAL' }] },
    // No description and a placeholder ability.
    enemy_2003_blank: { description: '-', abilityList: [{ text: '-', textFormat: 'NORMAL' }] },
    ...(region === 'cn' ? { enemy_9001_cnonly: { description: '新敌人。', abilityList: [] } } : {}),
    ...extra,
  },
  raceData: {
    infection: { id: 'infection', raceName: { en: 'Infected Creature', jp: '感染生物', kr: '감염 생물', cn: '感染生物' }[region] },
    // Two ids under one English name: which one the record means is a guess.
    twin_a: { id: 'twin_a', raceName: region === 'en' ? 'Twin' : `${region} twin a` },
    twin_b: { id: 'twin_b', raceName: region === 'en' ? 'Twin' : `${region} twin b` },
  },
});
const record = (id: string, slugName: string, en: { description: string; abilityList: unknown }, race: string | null = null) =>
  ({ slug: slugName, id, flavour_text: handbookDescription(en), abilities: handbookAbilities(en), race });
const records = [
  record('enemy_1007_slime', 'originium_slug_enemy_1007_slime', slug.en, 'Infected Creature'),
  record('enemy_2001_guard', 'guard_enemy_2001_guard', guard.en, 'Twin'),
  { slug: 'edited_enemy_2002_edited', id: 'enemy_2002_edited', flavour_text: 'Words fixed by hand.', abilities: [{ text: 'A line fixed by hand', format: 'normal' }], race: null },
  record('enemy_2003_blank', 'blank_enemy_2003_blank', handbook('en').enemyData.enemy_2003_blank),
  // On CN only so far; the site has no record for it, so it is not in the file.
  { slug: 'no_id' },
];
const file = () => officialEnemyText(records, handbook('en'), { ja: handbook('jp'), ko: handbook('kr'), 'zh-CN': handbook('cn') });

test('the handbook text is rendered as the English record has it: links stripped, bracketed names kept, placeholders dropped', () => {
  assert.equal(handbookDescription(guard.en), 'A trained guard.');
  assert.deepEqual(handbookAbilities(guard.jp), [{ text: '攻撃が対象をスタンさせる', format: 'silence' }, { text: '<警備塔>の攻撃を受けるとシールドを失う', format: 'normal' }]);
  assert.equal(handbookDescription({ description: '-' }), null);
  assert.deepEqual(handbookAbilities({ abilityList: {} }), []);
  // Upstream's "-" ability survives rendering; the site's panel hides it as a placeholder.
  assert.deepEqual(handbookAbilities(handbook('en').enemyData.enemy_2003_blank), [{ text: '-', format: 'normal' }]);
});

test('an enemy takes each client\'s description and abilities by its game id, keyed by slug', () => {
  const { enemies } = file();
  assert.deepEqual(enemies.originium_slug_enemy_1007_slime, {
    id: 'enemy_1007_slime', ja: { description: '野生の感染生物。' }, ko: { description: '야생의 감염 생물.' }, 'zh-CN': { description: '野生的被感染生物。' },
  });
  // Abilities pair whole, only where the count and each line's format match English.
  assert.deepEqual(enemies.guard_enemy_2001_guard, {
    id: 'enemy_2001_guard',
    ja: { description: '訓練された衛兵。', abilities: ['攻撃が対象をスタンさせる', '<警備塔>の攻撃を受けるとシールドを失う'] },
    ko: { description: '훈련된 경비병.' },
    'zh-CN': { description: '训练有素的卫兵。' },
  });
  // A record whose English was edited by hand keeps it: nothing is written.
  assert.equal(enemies.edited_enemy_2002_edited, undefined);
  // The placeholder ability pairs like any line; the panel hides it in every language.
  assert.deepEqual(enemies.blank_enemy_2003_blank.ja, { abilities: ['-'] });
  assert.equal(enemies.no_id, undefined);
  assert.deepEqual(Object.keys(enemies), [...Object.keys(enemies)].sort());
});

test('an enemy a client lacks keeps English there, and nothing is borrowed from another client', () => {
  const english = handbook('en').enemyData.enemy_1007_slime;
  assert.equal(pairedText(records[0], english, undefined), null);
  const { enemies } = officialEnemyText(records, handbook('en'), { ja: handbook('jp'), ko: { enemyData: {}, raceData: {} }, 'zh-CN': handbook('cn') });
  assert.equal(enemies.originium_slug_enemy_1007_slime.ko, undefined);
  assert.equal(enemies.originium_slug_enemy_1007_slime.ja.description, '野生の感染生物。');
});

test('a race is joined through the one id the EN client gives the record\'s name', () => {
  const { races } = file();
  assert.deepEqual(races, { 'Infected Creature': { id: 'infection', ja: '感染生物', ko: '감염 생물', 'zh-CN': '感染生物' } });
});

test('the file names its languages, never Traditional Chinese, and its keys are in order', () => {
  const written = file();
  assert.equal(written.version, 1);
  assert.deepEqual(written.languages, { ja: 'jp', ko: 'kr', 'zh-CN': 'cn' });
  assert.deepEqual(LANGUAGES, written.languages);
  assert.deepEqual(Object.keys(written), ['version', 'languages', 'races', 'enemies']);
  assert.ok(!JSON.stringify(written).includes('zh-TW'));
});

/* A tree with 40 enemy records and four full-sized handbooks; `drop` cuts a client's table. */
function tree(drop: Partial<Record<string, number>> = {}, format = (_region: string) => 'NORMAL') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'official-enemy-text-'));
  fs.mkdirSync(path.join(root, 'data/enemies'), { recursive: true });
  const ids = Array.from({ length: 1300 }, (_, index) => `enemy_${index}`);
  const races = Object.fromEntries(Array.from({ length: 11 }, (_, index) => [`race_${index}`, { id: `race_${index}`, raceName: `Race ${index}` }]));
  const excel: Record<string, string> = {};
  for (const region of ['en', 'jp', 'kr', 'cn']) {
    const say = (what: string) => (region === 'en' ? what : `${region}:${what}`);
    const dir = path.join(root, 'tables', region);
    fs.mkdirSync(dir, { recursive: true });
    const enemyData = Object.fromEntries(ids.slice(0, drop[region] ?? ids.length).map((id, index) => [id, {
      description: say(`Enemy ${index} description.`), abilityList: [{ text: say(`Enemy ${index} ability`), textFormat: format(region) }],
    }]));
    const raceData = Object.fromEntries(Object.entries(races).map(([id, race]) => [id, { ...race, raceName: say(race.raceName) }]));
    fs.writeFileSync(path.join(dir, 'enemy_handbook_table.json'), JSON.stringify({ enemyData, raceData }));
    excel[region] = dir;
  }
  // The site's records, rendered from the EN rows as build-enemy-records.mjs writes them.
  const en = JSON.parse(fs.readFileSync(path.join(excel.en, 'enemy_handbook_table.json'), 'utf8'));
  fs.writeFileSync(path.join(root, 'data/enemies/Main Story.json'), JSON.stringify({ enemies: ids.slice(0, 40).map((id, index) => ({
    slug: `enemy_${index}_${id}`, id, name: `Enemy ${index}`, ...record(id, `enemy_${index}_${id}`, en.enemyData[id], `Race ${index % 11}`),
  })) }));
  return { root, excel };
}

test('the stage writes the file from the records and handbooks, and a quiet night writes the same bytes', () => {
  const { root, excel } = tree();
  try {
    const first = syncOfficialEnemyText(root, excel);
    assert.equal(first.changed, true);
    assert.deepEqual(first.counts.ja, { enemies: 40, descriptions: 40, abilityLists: 40, abilityListsEnglish: 0, races: 11 });
    const written = fs.readFileSync(path.join(root, OUTPUT), 'utf8');
    const parsed = JSON.parse(written);
    assert.deepEqual(parsed.enemies.enemy_3_enemy_3, {
      id: 'enemy_3',
      ja: { description: 'jp:Enemy 3 description.', abilities: ['jp:Enemy 3 ability'] },
      ko: { description: 'kr:Enemy 3 description.', abilities: ['kr:Enemy 3 ability'] },
      'zh-CN': { description: 'cn:Enemy 3 description.', abilities: ['cn:Enemy 3 ability'] },
    });
    assert.deepEqual(parsed.races['Race 4'], { id: 'race_4', ja: 'jp:Race 4', ko: 'kr:Race 4', 'zh-CN': 'cn:Race 4' });
    assert.ok(written.endsWith('\n'));
    assert.equal(syncOfficialEnemyText(root, excel).changed, false);
    assert.equal(fs.readFileSync(path.join(root, OUTPUT), 'utf8'), written);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a handbook that is cut short, missing, or pairs few of the site\'s enemies fails the stage and leaves the file', () => {
  const { root, excel } = tree();
  try {
    syncOfficialEnemyText(root, excel);
    const before = fs.readFileSync(path.join(root, OUTPUT), 'utf8');
    fs.rmSync(path.join(excel.kr, 'enemy_handbook_table.json'));
    assert.throws(() => syncOfficialEnemyText(root, excel), /KR: .*enemy_handbook_table\.json is missing/);
    assert.equal(fs.readFileSync(path.join(root, OUTPUT), 'utf8'), before);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
  const short = tree({ jp: 100 });
  try {
    assert.throws(() => syncOfficialEnemyText(short.root, short.excel), /JP: 100 enemies in enemy_handbook_table, fewer than/);
    assert.equal(fs.existsSync(path.join(short.root, OUTPUT)), false);
  } finally { fs.rmSync(short.root, { recursive: true, force: true }); }
  // A full-sized handbook whose ids are not the site's: the join broke.
  const moved = tree();
  try {
    const table = JSON.parse(fs.readFileSync(path.join(moved.excel.cn, 'enemy_handbook_table.json'), 'utf8'));
    table.enemyData = Object.fromEntries(Object.entries(table.enemyData).map(([id, row]) => [`moved_${id}`, row]));
    fs.writeFileSync(path.join(moved.excel.cn, 'enemy_handbook_table.json'), JSON.stringify(table));
    assert.throws(() => syncOfficialEnemyText(moved.root, moved.excel), /zh-CN: only 0 of 40 described enemies paired/);
  } finally { fs.rmSync(moved.root, { recursive: true, force: true }); }
  // Descriptions pair but every ability format reads differently (a renamed code): the lists
  // would all stay English unseen, so the stage fails.
  const renamed = tree({}, region => (region === 'jp' ? 'PLAIN' : 'NORMAL'));
  try {
    assert.throws(() => syncOfficialEnemyText(renamed.root, renamed.excel), /ja: only 0 of 40 ability lists paired/);
  } finally { fs.rmSync(renamed.root, { recursive: true, force: true }); }
});

test('the nightly import runs the stage after the enemy records and the names stage\'s checkout', () => {
  const run = fs.readFileSync('scripts/content/run-imports.sh', 'utf8');
  const stage = run.match(/^stage official-enemy-text (.*)$/m)?.[1] ?? '';
  assert.match(stage, /--needs upstream-cn,upstream-en,enemy-records /);
  assert.match(stage, /-- node scripts\/sync\/sync-official-enemy-text\.mjs$/);
  assert.ok(run.indexOf('stage official-enemy-text ') > run.indexOf('bash scripts/sync/refresh-stage-data.sh'), 'after the stage refresh, which writes the enemy records');
  assert.ok(run.indexOf('stage official-enemy-text ') > run.indexOf('stage official-names '), 'after official-names, whose JP and KR checkout it reuses');
  assert.match(fs.readFileSync('scripts/sync/sync-official-enemy-text.mjs', 'utf8'), /scripts\/lib\/upstream\.sh', 'regional-gamedata', 'https:\/\/github\.com\/ArknightsAssets\/ArknightsGamedata\.git'/);
});
