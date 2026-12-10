import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error JavaScript importer is also run directly by the refresh job.
import { clientNames, officialNames, rewardItemNames, syncOfficialNames, LANGUAGES, OUTPUT } from '../sync/sync-official-names.mjs';

/* Ids and names as the four clients' tables carry them (2026-12-08): Chestnut, whose JP
   name the operator record had mistyped; Blitz, whose JP and KR name is the Latin one; a
   CN-only operator; Amiya's Guard form, which is in char_patch_table; an operator the site
   names differently from the EN client (the join must not read the name). */
const tables = {
  en: {
    characters: { char_4041_chnut: { name: 'Chestnut' }, char_457_blitz: { name: 'Blitz' }, char_002_amiya: { name: 'Amiya' }, char_9001_cnonly: { name: '  ' }, char_4100_caper: { name: "'Justice Knight'" } },
    patch: { patchChars: { char_1001_amiya2: { name: 'Amiya' } } },
    skins: { charSkins: { 'char_002_amiya@winter#1': { displaySkin: { skinName: 'Newsgirl' } }, 'char_002_amiya#1': { displaySkin: { skinName: null } } } },
    modules: { subProfDict: { fastshot: { subProfessionName: 'Marksman' }, twin_a: { subProfessionName: 'Twin' }, twin_b: { subProfessionName: 'Twin' } } },
    enemies: { enemyData: { enemy_1007_slime: { name: 'Originium Slug' } } },
    items: { items: { 30012: { name: 'Orirock Cube' } } },
    stages: { stages: { 'main_01-07': { name: 'Tyrant' }, 'main_00-10#f#': { name: 'Adversity' } } },
  },
  jp: {
    characters: { char_4041_chnut: { name: 'チェストナット' }, char_457_blitz: { name: 'Blitz' }, char_002_amiya: { name: ' アーミヤ ' }, char_4100_caper: { name: 'ジャスティスナイト' } },
    patch: { patchChars: { char_1001_amiya2: { name: 'アーミヤ' } } },
    skins: { charSkins: { 'char_002_amiya@winter#1': { displaySkin: { skinName: 'ニュースガール' } } } },
    modules: { subProfDict: { fastshot: { subProfessionName: '速射手' }, twin_a: { subProfessionName: '双子' } } },
    enemies: { enemyData: { enemy_1007_slime: { name: ' オリジムシ ' }, enemy_9001_cnonly: { name: '' } } },
    items: { items: { 30012: { name: '初級源岩' } } },
    stages: { stages: { 'main_01-07': { name: '暴君' }, 'main_00-10#f#': { name: '苦境' } } },
  },
  kr: {
    characters: { char_4041_chnut: { name: '체스트넛' }, char_457_blitz: { name: 'Blitz' }, char_002_amiya: { name: '아미야' } },
    patch: { patchChars: {} },
    skins: { charSkins: {} },
    modules: { subProfDict: { fastshot: { subProfessionName: '명사수' } } },
    enemies: { enemyData: { enemy_1007_slime: { name: '원석충' } } },
    items: { items: {} },
    stages: { stages: { 'main_01-07': { name: '폭군' } } },
  },
  cn: {
    characters: { char_4041_chnut: { name: '褐果' }, char_457_blitz: { name: '闪击' }, char_002_amiya: { name: '阿米娅' }, char_9001_cnonly: { name: '新干员' }, char_4100_caper: { name: '正义骑士号' } },
    patch: { patchChars: { char_1001_amiya2: { name: '阿米娅' } } },
    skins: { charSkins: { 'char_002_amiya@winter#1': { displaySkin: { skinName: '报童' } } } },
    modules: { subProfDict: { fastshot: { subProfessionName: '速射手' } } },
    enemies: { enemyData: { enemy_1007_slime: { name: '源石虫' }, enemy_9001_cnonly: { name: '新敌人' } } },
    items: { items: { 30012: { name: '固源岩' } } },
    stages: { stages: { 'main_01-07': { name: '暴君' }, 'main_00-10#f#': { name: '困境' } } },
  },
};
const site = {
  operators: [
    { name: 'Chestnut', internalName: 'char_4041_chnut', branch: 'Marksman' },
    { name: 'Blitz', internalName: 'char_457_blitz', branch: 'Twin' },
    { name: 'Amiya', internalName: 'char_002_amiya', branch: 'Marksman' },
    { name: 'Amiya (Guard)', internalName: 'char_1001_amiya2', branch: 'Unknown Branch' },
    { name: 'New Operator', internalName: 'char_9001_cnonly' },
    { name: 'Justice Knight', internalName: 'char_4100_caper' },
    { name: 'No Id' },
  ],
  skins: [{ name: 'Newsgirl', model: 'Amiya', skinId: 'char_002_amiya@winter#1' }, { name: 'No Id', model: 'Amiya' }, { name: 'Elsewhere', model: 'Amiya', skinId: 'char_002_amiya@gone#1' }],
  // Keyed by the slug the site links by; the CN-only enemy is not in the JP or KR handbook yet.
  enemies: [{ slug: 'originium_slug', id: 'enemy_1007_slime' }, { slug: 'new_enemy', id: 'enemy_9001_cnonly' }, { slug: 'no_id' }],
  items: [{ name: 'Orirock Cube', itemId: '30012' }, { name: 'Unknown Material', itemId: '99999' }],
  // An Integrated Strategies stage is in a table of its own, not stage_table: no name, English stays.
  stages: [{ slug: '1-7', id: 'main_01-07' }, { slug: '0-10_challenge_mode', id: 'main_00-10#f#' }, { slug: 'is_stage', id: 'ro1_n_1_1' }],
};
const names = () => officialNames(site, clientNames(tables.en), { ja: clientNames(tables.jp), ko: clientNames(tables.kr), 'zh-CN': clientNames(tables.cn) });

test('a client\'s names are read by id, trimmed, from both character tables, and an empty name is no name', () => {
  const jp = clientNames(tables.jp);
  assert.deepEqual(jp.characters, { char_4041_chnut: 'チェストナット', char_457_blitz: 'Blitz', char_002_amiya: 'アーミヤ', char_1001_amiya2: 'アーミヤ', char_4100_caper: 'ジャスティスナイト' });
  assert.deepEqual(jp.outfits, { 'char_002_amiya@winter#1': 'ニュースガール' });
  assert.deepEqual(jp.branches, { fastshot: '速射手', twin_a: '双子' });
  // A default outfit has no name of its own, and whitespace is not a name.
  assert.deepEqual(clientNames(tables.en).outfits, { 'char_002_amiya@winter#1': 'Newsgirl' });
  assert.equal(clientNames(tables.en).characters.char_9001_cnonly, undefined);
  assert.deepEqual(jp.enemies, { enemy_1007_slime: 'オリジムシ' });
  assert.deepEqual(clientNames({}), { characters: {}, outfits: {}, branches: {}, enemies: {}, items: {}, stages: {} });
});

test('an operator takes each client\'s name by its game id, and only the names that client has', () => {
  const { operators } = names();
  assert.deepEqual(operators.Chestnut, { id: 'char_4041_chnut', ja: 'チェストナット', ko: '체스트넛', 'zh-CN': '褐果' });
  // The official JP and KR name of a collaboration operator can be the Latin one: kept as it is.
  assert.deepEqual(operators.Blitz, { id: 'char_457_blitz', ja: 'Blitz', ko: 'Blitz', 'zh-CN': '闪击' });
  // Amiya's form is only in the patch table.
  assert.deepEqual(operators['Amiya (Guard)'], { id: 'char_1001_amiya2', ja: 'アーミヤ', 'zh-CN': '阿米娅' });
  // Not on JP or KR yet: no name there, and none invented.
  assert.deepEqual(operators['New Operator'], { id: 'char_9001_cnonly', 'zh-CN': '新干员' });
  // The site's English name is not the EN client's: the id joins them all the same.
  assert.deepEqual(operators['Justice Knight'], { id: 'char_4100_caper', ja: 'ジャスティスナイト', 'zh-CN': '正义骑士号' });
  assert.equal(operators['No Id'], undefined);
});

test('an outfit is joined on its skin id and a branch on the id the EN client gives its name', () => {
  const { outfits, branches } = names();
  assert.deepEqual(outfits, { 'char_002_amiya@winter#1': { name: 'Newsgirl', model: 'Amiya', ja: 'ニュースガール', 'zh-CN': '报童' } });
  // "Twin" is two ids in the EN client, so which one a site branch means is a guess: left out.
  // A branch the EN client does not name is left out too.
  assert.deepEqual(branches, { Marksman: { id: 'fastshot', ja: '速射手', ko: '명사수', 'zh-CN': '速射手' } });
});

test('an enemy and a stage are joined on their game id and keyed by slug, a material by the site\'s name', () => {
  const { enemies, items, stages } = names();
  assert.deepEqual(enemies, {
    new_enemy: { id: 'enemy_9001_cnonly', 'zh-CN': '新敌人' },
    originium_slug: { id: 'enemy_1007_slime', ja: 'オリジムシ', ko: '원석충', 'zh-CN': '源石虫' },
  });
  // KR's item table lacks it: no ko, and nothing borrowed from another client.
  assert.deepEqual(items, { 'Orirock Cube': { id: '30012', ja: '初級源岩', 'zh-CN': '固源岩' } });
  // A challenge-mode stage has its own id and name; a stage outside stage_table is left out.
  assert.deepEqual(stages, {
    '0-10_challenge_mode': { id: 'main_00-10#f#', ja: '苦境', 'zh-CN': '困境' },
    '1-7': { id: 'main_01-07', ja: '暴君', ko: '폭군', 'zh-CN': '暴君' },
  });
});

/* Reward items as data/event-rewards.json lists them (2026-12-10): Originite Prime also under an
   announcement's pseudo id; an event currency under each rerun's id; a ten-roll permit the site
   names with a suffix the EN client lacks; a material, which the catalogue already names; an item
   two clients name apart under two ids. */
const rewardTables = {
  en: { items: { items: { 4002: { name: 'Originite Prime' }, '1stact': { name: 'Bounty Coin' }, act1d0_token_gold_rep_1: { name: 'Bounty Coin' }, LIMITED_TKT_GACHA_10_903: { name: 'Awakening Commemoration Permit' }, 30012: { name: 'Orirock Cube' }, tok_a: { name: 'Split Token' }, tok_b: { name: 'Split Token' } } } },
  jp: { items: { items: { 4002: { name: '純正源石' }, '1stact': { name: 'ラッキーコイン' }, act1d0_token_gold_rep_1: { name: 'ラッキーコイン' }, LIMITED_TKT_GACHA_10_903: { name: '1周年記念10回スカウト券' }, 30012: { name: '初級源岩' }, tok_a: { name: 'トークンA' }, tok_b: { name: 'トークンB' } } } },
  kr: { items: { items: { 4002: { name: '순오리지늄' }, '1stact': { name: '바운티 코인' }, tok_a: { name: '토큰' }, tok_b: { name: '토큰' } } } },
  cn: { items: { items: { 4002: { name: '至纯源石' }, '1stact': { name: '赏金猎人金币' }, act1d0_token_gold_rep_1: { name: '赏金猎人金币' }, tok_a: { name: '代币' }, tok_b: { name: '代币' } } } },
};
const rewardItems = [
  { name: 'Originite Prime', id: '4002' }, { name: 'Originite Prime', id: 'announcement:Originite Prime' },
  { name: 'Bounty Coin', id: '1stact' }, { name: 'Bounty Coin', id: 'act1d0_token_gold_rep_1' },
  { name: 'Awakening Commemoration Permit (ten-roll)', id: 'LIMITED_TKT_GACHA_10_903' },
  { name: 'Orirock Cube', id: '30012' }, { name: 'Split Token', id: 'tok_a' }, { name: 'Split Token', id: 'tok_b' },
  { name: 'Only Announced', id: 'announcement:Only Announced' },
];

test('a reward item is named by its game ids where the EN client gives them the site\'s name, and a client names every id alike', () => {
  const english = clientNames(rewardTables.en);
  const clients = { ja: clientNames(rewardTables.jp), ko: clientNames(rewardTables.kr), 'zh-CN': clientNames(rewardTables.cn) };
  const found = rewardItemNames(rewardItems, new Set(['Orirock Cube']), english, clients);
  // The announcement's pseudo id is not a game id: Originite Prime joins on 4002 alone, and a
  // name with nothing but an announcement is left out.
  assert.deepEqual(found['Originite Prime'], { ids: ['4002'], names: { ja: '純正源石', ko: '순오리지늄', 'zh-CN': '至纯源石' } });
  assert.equal(found['Only Announced'], undefined);
  // Both of a rerun's ids; KR lacks the rerun's id, so KR is left out rather than half-joined.
  assert.deepEqual(found['Bounty Coin'], { ids: ['1stact', 'act1d0_token_gold_rep_1'], names: { ja: 'ラッキーコイン', 'zh-CN': '赏金猎人金币' } });
  // The site's "(ten-roll)" is its own wording, not the EN client's name: no join.
  assert.equal(found['Awakening Commemoration Permit (ten-roll)'], undefined);
  // The catalogue names materials; JP names the two ids apart, so JP is left out.
  assert.equal(found['Orirock Cube'], undefined);
  assert.deepEqual(found['Split Token'], { ids: ['tok_a', 'tok_b'], names: { ko: '토큰', 'zh-CN': '代币' } });
  assert.deepEqual(rewardItemNames(undefined, new Set(), english, clients), {});
});

test('the reward items join the materials under the site\'s name, keeping the catalogue\'s id for a material', () => {
  const tables2 = Object.fromEntries(Object.entries(rewardTables).map(([region, table]) => [region, { ...(tables as Record<string, object>)[region], ...table }]));
  const { items } = officialNames({ ...site, rewardItems: [...rewardItems, { name: 'Orirock Cube', id: 'other_id' }] }, clientNames(tables2.en),
    { ja: clientNames(tables2.jp), ko: clientNames(tables2.kr), 'zh-CN': clientNames(tables2.cn) });
  assert.deepEqual(items['Orirock Cube'], { id: '30012', ja: '初級源岩' });
  assert.deepEqual(items['Originite Prime'], { id: '4002', ja: '純正源石', ko: '순오리지늄', 'zh-CN': '至纯源石' });
  assert.deepEqual(items['Bounty Coin'], { id: '1stact', ja: 'ラッキーコイン', 'zh-CN': '赏金猎人金币' });
  assert.deepEqual(Object.keys(items), [...Object.keys(items)].sort());
});

test('the file names its languages, never Traditional Chinese, and its keys are in order', () => {
  const file = names();
  assert.equal(file.version, 1);
  assert.deepEqual(file.languages, { ja: 'jp', ko: 'kr', 'zh-CN': 'cn' });
  assert.deepEqual(LANGUAGES, file.languages);
  assert.ok(!JSON.stringify(file).includes('zh-TW'));
  assert.deepEqual(Object.keys(file.operators), [...Object.keys(file.operators)].sort());
  assert.deepEqual(Object.keys(file), ['version', 'languages', 'operators', 'outfits', 'branches', 'enemies', 'items', 'stages']);
  for (const kind of ['enemies', 'items', 'stages'] as const) assert.deepEqual(Object.keys(file[kind]), [...Object.keys(file[kind])].sort());
});

/* A tree and four excel folders big enough to pass for real tables: `count` operators with
   an outfit each and 60 branches, every client naming all of them unless `drop` thins one. */
function tree(count = 700, drop: Partial<Record<string, number>> = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'official-names-'));
  fs.mkdirSync(path.join(root, 'data/operators-6star'), { recursive: true });
  const ids = Array.from({ length: count }, (_, index) => `char_${String(index).padStart(4, '0')}_test`);
  ids.slice(0, 40).forEach((id, index) => fs.writeFileSync(path.join(root, 'data/operators-6star', `Operator ${index}.json`),
    JSON.stringify({ name: `Operator ${index}`, internalName: id, branch: `Branch ${index % 60}`, otherLanguages: { Japanese: 'never read' } })));
  fs.writeFileSync(path.join(root, 'data/skins.json'), JSON.stringify(ids.slice(0, 40).map((id, index) => ({ name: `Outfit ${index}`, model: `Operator ${index}`, skinId: `${id}@test#1` }))));
  // 40 enemies in one record file, 40 stages a file each, 40 materials in the catalogue; the
  // tables are full-sized.
  const enemyIds = Array.from({ length: 1300 }, (_, index) => `enemy_${index}`), itemIds = Array.from({ length: 1100 }, (_, index) => String(30000 + index));
  const stageIds = Array.from({ length: 2600 }, (_, index) => `main_${index}`);
  fs.mkdirSync(path.join(root, 'data/enemies'), { recursive: true }); fs.mkdirSync(path.join(root, 'data/stages'), { recursive: true });
  fs.writeFileSync(path.join(root, 'data/enemies', 'Main Story.json'), JSON.stringify({ enemies: enemyIds.slice(0, 40).map((id, index) => ({ slug: `enemy_${index}`, id, name: `Enemy ${index}` })) }));
  stageIds.slice(0, 40).forEach((id, index) => fs.writeFileSync(path.join(root, 'data/stages', `stage_${index}.json`), JSON.stringify({ slug: `stage_${index}`, id, name: `Stage ${index}` })));
  fs.writeFileSync(path.join(root, 'data/material-catalogue.json'), JSON.stringify({ version: 1, items: Object.fromEntries(itemIds.slice(0, 40).map((id, index) => [`Material ${index}`, { itemId: id }])) }));
  // 20 other items in the reward lists, under the EN client's names, beside a material, a
  // furniture piece and an operator, which are not reward items to name here.
  fs.writeFileSync(path.join(root, 'data/event-rewards.json'), JSON.stringify({ events: { 'Some Event': { groups: [{ items: [
    ...itemIds.slice(40, 60).map((id, index) => ({ name: `Material ${40 + index}`, kind: 'currency', id })),
    { name: 'Material 0', kind: 'material', id: itemIds[0] }, { name: 'A Chair', kind: 'furniture', id: 'furni_chair' }, { name: 'Operator 1', kind: 'operator', id: ids[1] },
  ] }] } } }));
  const excel: Record<string, string> = {};
  for (const region of ['en', 'jp', 'kr', 'cn']) {
    const kept = ids.slice(0, drop[region] ?? count);
    const dir = path.join(root, 'tables', region);
    fs.mkdirSync(dir, { recursive: true });
    const say = (what: string) => (region === 'en' ? what : `${region}:${what}`);
    fs.writeFileSync(path.join(dir, 'character_table.json'), JSON.stringify(Object.fromEntries(kept.map((id, index) => [id, { name: say(`Operator ${index}`) }]))));
    fs.writeFileSync(path.join(dir, 'char_patch_table.json'), JSON.stringify({ patchChars: {} }));
    fs.writeFileSync(path.join(dir, 'skin_table.json'), JSON.stringify({ charSkins: Object.fromEntries(kept.map((id, index) => [`${id}@test#1`, { displaySkin: { skinName: say(`Outfit ${index}`) } }])) }));
    fs.writeFileSync(path.join(dir, 'uniequip_table.json'), JSON.stringify({ subProfDict: Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`branch_${index}`, { subProfessionName: say(`Branch ${index}`) }])) }));
    const table = (list: string[], kind: string) => Object.fromEntries(list.map((id, index) => [id, { name: say(`${kind} ${index}`) }]));
    fs.writeFileSync(path.join(dir, 'enemy_handbook_table.json'), JSON.stringify({ enemyData: table(enemyIds, 'Enemy') }));
    fs.writeFileSync(path.join(dir, 'item_table.json'), JSON.stringify({ items: table(itemIds, 'Material') }));
    fs.writeFileSync(path.join(dir, 'stage_table.json'), JSON.stringify({ stages: table(stageIds, 'Stage') }));
    const teams = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [
      `team_${index}`, { powerId: `team_${index}`, powerName: say(`Team ${index}`), powerCode: `T${index}` },
    ]));
    teams.egir = { powerId: 'egir', powerName: say('Ægir'), powerCode: 'Ægir' };
    fs.writeFileSync(path.join(dir, 'handbook_team_table.json'), JSON.stringify(teams));
    fs.writeFileSync(path.join(dir, 'roguelike_topic_table.json'), JSON.stringify({
      details: { rogue_test: { stages: { s: { levelId: 'Obt/Roguelike/Main', name: say('Test corridor'), levelReplaceIds: ['Obt/Roguelike/Variant'] } } } },
    }));
    fs.writeFileSync(path.join(dir, 'sandbox_perm_table.json'), JSON.stringify({
      detail: { SANDBOX_V2: { sandbox_1: { stageData: { r: { levelId: 'Obt/Sandbox/Map', name: say('Test clearing') } } } } },
    }));
    excel[region] = dir;
  }
  return { root, excel };
}

test('the stage writes the file from the records and tables, and a quiet night writes the same bytes', () => {
  const { root, excel } = tree();
  try {
    const first = syncOfficialNames(root, excel);
    assert.equal(first.changed, true);
    assert.deepEqual(first.counts.ja, { operators: 40, outfits: 40, branches: 40, enemies: 40, items: 40, rewards: 20, stages: 40 });
    assert.equal(first.rewards, 20);
    assert.deepEqual(first.unnamed, { operators: [], branches: [] });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, OUTPUT), 'utf8')).factions.Aegir, { id: 'egir', ja: 'jp:Ægir', ko: 'kr:Ægir', 'zh-CN': 'cn:Ægir' });
    const written = fs.readFileSync(path.join(root, OUTPUT), 'utf8');
    const file = JSON.parse(written);
    assert.deepEqual(file.operators['Operator 3'], { id: 'char_0003_test', ja: 'jp:Operator 3', ko: 'kr:Operator 3', 'zh-CN': 'cn:Operator 3' });
    assert.deepEqual(file.outfits['char_0003_test@test#1'], { name: 'Outfit 3', model: 'Operator 3', ja: 'jp:Outfit 3', ko: 'kr:Outfit 3', 'zh-CN': 'cn:Outfit 3' });
    assert.deepEqual(file.branches['Branch 7'], { id: 'branch_7', ja: 'jp:Branch 7', ko: 'kr:Branch 7', 'zh-CN': 'cn:Branch 7' });
    assert.deepEqual(file.enemies.enemy_3, { id: 'enemy_3', ja: 'jp:Enemy 3', ko: 'kr:Enemy 3', 'zh-CN': 'cn:Enemy 3' });
    assert.deepEqual(file.items['Material 3'], { id: '30003', ja: 'jp:Material 3', ko: 'kr:Material 3', 'zh-CN': 'cn:Material 3' });
    assert.deepEqual(file.items['Material 45'], { id: '30045', ja: 'jp:Material 45', ko: 'kr:Material 45', 'zh-CN': 'cn:Material 45' });
    assert.equal(Object.keys(file.items).length, 60);
    assert.ok(!written.includes('A Chair'));
    assert.deepEqual(file.stages.stage_3, { id: 'main_3', ja: 'jp:Stage 3', ko: 'kr:Stage 3', 'zh-CN': 'cn:Stage 3' });
    // The record's own wiki-typed names are never the source.
    assert.ok(!written.includes('never read'));
    assert.ok(written.endsWith('\n'));
    const mtime = fs.statSync(path.join(root, OUTPUT)).mtimeMs;
    assert.equal(syncOfficialNames(root, excel).changed, false);
    assert.equal(fs.readFileSync(path.join(root, OUTPUT), 'utf8'), written);
    // An operator no client knows, in a branch the EN client does not spell that way: both are
    // named in the run's result, for its log.
    fs.writeFileSync(path.join(root, 'data/operators-6star', 'Newcomer.json'), JSON.stringify({ name: 'Newcomer', internalName: 'char_9999_new', branch: 'Site Spelling' }));
    assert.deepEqual(syncOfficialNames(root, excel).unnamed, { operators: ['Newcomer'], branches: ['Site Spelling'] });
    assert.equal(fs.statSync(path.join(root, OUTPUT)).mtimeMs, mtime);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a table that is cut short, missing, or that names few of the site\'s operators fails the stage and leaves the file', () => {
  const { root, excel } = tree();
  try {
    syncOfficialNames(root, excel);
    const before = fs.readFileSync(path.join(root, OUTPUT), 'utf8');
    // Cut short: a download that stopped.
    const short = tree(700, { jp: 100 });
    try {
      fs.copyFileSync(path.join(root, OUTPUT), path.join(short.root, OUTPUT));
      assert.throws(() => syncOfficialNames(short.root, short.excel), /JP: 100 characters with a name, fewer than/);
      assert.equal(fs.readFileSync(path.join(short.root, OUTPUT), 'utf8'), before);
    } finally { fs.rmSync(short.root, { recursive: true, force: true }); }
    // Missing: the checkout failed.
    fs.rmSync(path.join(excel.kr, 'skin_table.json'));
    assert.throws(() => syncOfficialNames(root, excel), /KR: .*skin_table\.json is missing/);
    assert.equal(fs.readFileSync(path.join(root, OUTPUT), 'utf8'), before);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
  // A full-sized stage table whose ids are not the site's: the join broke, so the file stays.
  const moved = tree();
  try {
    fs.writeFileSync(path.join(moved.excel.kr, 'stage_table.json'), JSON.stringify({ stages: Object.fromEntries(Array.from({ length: 2600 }, (_, index) => [`moved_${index}`, { name: `Stage ${index}` }])) }));
    assert.throws(() => syncOfficialNames(moved.root, moved.excel), /ko: only 0 of 40 stages have a name/);
    assert.equal(fs.existsSync(path.join(moved.root, OUTPUT)), false);
  } finally { fs.rmSync(moved.root, { recursive: true, force: true }); }
  // A KR item table whose reward ids moved: the materials still join, the reward items do not,
  // and that alone fails the stage.
  const rewardsMoved = tree();
  try {
    const items = JSON.parse(fs.readFileSync(path.join(rewardsMoved.excel.kr, 'item_table.json'), 'utf8'));
    for (let index = 40; index < 60; index += 1) delete items.items[String(30000 + index)];
    fs.writeFileSync(path.join(rewardsMoved.excel.kr, 'item_table.json'), JSON.stringify(items));
    assert.throws(() => syncOfficialNames(rewardsMoved.root, rewardsMoved.excel), /ko: only 0 of 20 reward items have a name/);
    assert.equal(fs.existsSync(path.join(rewardsMoved.root, OUTPUT)), false);
  } finally { fs.rmSync(rewardsMoved.root, { recursive: true, force: true }); }
  // A full-sized table that knows none of the site's ids: the wrong table, or ids that moved.
  const other = tree();
  try {
    const stray = Object.fromEntries(Array.from({ length: 700 }, (_, index) => [`char_x${index}`, { name: `Stranger ${index}` }]));
    fs.writeFileSync(path.join(other.excel.jp, 'character_table.json'), JSON.stringify(stray));
    assert.throws(() => syncOfficialNames(other.root, other.excel), /ja: only 0 of 40 operators have a name/);
    assert.equal(fs.existsSync(path.join(other.root, OUTPUT)), false);
  } finally { fs.rmSync(other.root, { recursive: true, force: true }); }
});

test('the nightly import runs the stage after the tables it reads', () => {
  const run = fs.readFileSync('scripts/content/run-imports.sh', 'utf8');
  const stage = run.match(/^stage official-names (.*)$/m)?.[1] ?? '';
  assert.match(stage, /--needs upstream-cn,upstream-en /);
  assert.match(stage, /-- node scripts\/sync\/sync-official-names\.mjs$/);
  assert.ok(run.indexOf('stage official-names ') > run.indexOf('bash scripts/sync/refresh-stage-data.sh'), 'after the stage refresh, which checks out the EN tables');
  assert.ok(run.indexOf('stage official-names ') > run.indexOf('stage upstream-cn '));
  // The JP and KR checkout goes through upstream.sh, which reads the run's pin.
  assert.match(fs.readFileSync('scripts/sync/sync-official-names.mjs', 'utf8'), /scripts\/lib\/upstream\.sh', 'regional-gamedata', 'https:\/\/github\.com\/ArknightsAssets\/ArknightsGamedata\.git'/);
});

test('mode stage names join directly on level IDs and keep explicitly listed variants', () => {
  const { root, excel } = tree();
  const modes = [
    ['is-original', 'obt/roguelike/main', 'integrated_strategies', 'Test corridor'],
    ['is-variant', 'obt/roguelike/variant', 'integrated_strategies', 'Test corridor'],
    ['ra-map', 'obt/sandbox/map', 'reclamation', 'Test clearing'],
  ] as const;
  try {
    for (const [slug, id, kind] of modes) {
      fs.writeFileSync(path.join(root, 'data/stages', `${slug}.json`), JSON.stringify({ slug, id, content: { kind } }));
    }
    const results = syncOfficialNames(root, excel);
    assert.equal(results.counts.ja.stages, 43);
    const file = JSON.parse(fs.readFileSync(path.join(root, OUTPUT), 'utf8'));
    for (const [slug, id, , name] of modes) {
      assert.deepEqual(file.stages[slug], { id, ja: `jp:${name}`, ko: `kr:${name}`, 'zh-CN': `cn:${name}` });
    }
    fs.writeFileSync(path.join(excel.jp, 'sandbox_perm_table.json'), JSON.stringify({ detail: {} }));
    assert.throws(() => syncOfficialNames(root, excel), /of 1 reclamation stages have a name/);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, OUTPUT), 'utf8')), file);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
