import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error JavaScript importer is also run directly by the refresh job.
import { officialStageText, syncOfficialStageText, LANGUAGES, OUTPUT } from '../sync/sync-official-stage-text.mjs';

/* Ids and text as the four clients' tables carry them (2026-12-10), cut down: stage 1-7 and its
   description, whose device name the game marks up; the CN table's backslash-n line break; a
   story episode whose name is in zoneNameSecond; a rerun and the site's run numbers; a main
   story act reached through mainlineAdditionInfo; a tile and a device. */
const tables = {
  en: {
    stage: {
      stages: {
        'main_01-07': { description: 'Stop the enemy.\n<@lv.item><Stun Generator></> Stuns nearby enemies.' },
        'main_01-08': { description: 'Hold the line.' },
        'act_edited': { description: 'The table\'s words.' },
      },
      tileInfo: { tile_wall: { name: 'High Ground', description: 'Can deploy ranged unit on it. Impassable' }, tile_hole: { name: 'Hole', description: 'A hole.' } },
      storylines: { ssLine_1: { storylineName: 'The Ark' } },
    },
    zone: {
      zones: { main_1: { zoneNameFirst: 'Episode 1', zoneNameSecond: 'Evil Time Part 2' }, weekly_1: { zoneNameFirst: null, zoneNameSecond: 'Solid Defense' } },
      mainlineAdditionInfo: { main_0: { chapterId: 'chapter_0' }, main_1: { chapterId: 'chapter_0' }, main_4: { chapterId: 'chapter_1' } },
    },
    chapter: { chapter_0: { chapterName: 'Hour of An Awakening' }, chapter_1: { chapterName: 'Shatter of A Vision' } },
    activity: {
      basicInfo: {
        act17d5: { name: 'Darknights Memoir - Rerun' }, act6bossrush: { name: 'Trials for Navigator' }, act27sre: { name: 'Hortus de Escapismo - Retrospection' },
        act9side: { name: 'Untitled Event' },
      },
    },
    campaign: { campaignZones: { camp_zone_9: { name: 'Columbia' } } },
    tower: { towers: {} }, topic: { topics: { rogue_4: { name: 'Sarkaz\'s Furnaceside Fables' } } }, sandbox: { basicInfo: {} },
    crisis: { seasonInfoDataMap: { crisis_v2_season_1_1: { name: 'Battleplan Pyrolysis' } } },
    character: { trap_002_emp: { name: 'Stun Generator', description: null }, char_391_rosmon: { name: 'Rosmontis', description: 'Attacks deal <@ba.kw>two</> instances' } },
  },
  jp: {
    stage: {
      stages: {
        'main_01-07': { description: '敵を食い止めろ。\n<@lv.item><EMP発生装置></>周囲の敵をスタンさせる。' },
        'act_edited': { description: '別の文' },
      },
      tileInfo: { tile_wall: { name: '高台', description: '遠距離ユニットが配置可能なマス、通過不可' }, tile_hole: { name: '穴', description: '' } },
      storylines: { ssLine_1: { storylineName: '方舟' } },
    },
    // The JP row has no zoneNameSecond: its zoneNameFirst ("第一章") is another field, not the name.
    zone: { zones: { main_1: { zoneNameFirst: '第一章', zoneNameSecond: '' }, weekly_1: { zoneNameSecond: '重装/医療' } }, mainlineAdditionInfo: { main_0: { chapterId: 'chapter_0' }, main_1: { chapterId: 'chapter_0' } } },
    chapter: { chapter_0: { chapterName: '覚醒' } },
    activity: { basicInfo: { act17d5: { name: '闇夜に生きる・復刻' }, act6bossrush: { name: '導灯の試練' }, act27sre: { name: '空想の花庭・復刻' }, act9side: { name: 'イベント' } } },
    campaign: { campaignZones: { camp_zone_9: { name: 'クルビア' } } },
    tower: { towers: {} }, topic: { topics: { rogue_4: { name: 'サルカズの炉辺奇談' } } }, sandbox: { basicInfo: {} }, crisis: { seasonInfoDataMap: {} },
    character: { trap_002_emp: { name: 'EMP発生装置', description: null }, char_391_rosmon: { name: 'ロスモンティス', description: '<@ba.kw>2回</>の攻撃' } },
  },
  kr: {
    stage: { stages: { 'main_01-07': { description: '적을 저지하라.' } }, tileInfo: {}, storylines: {} },
    zone: { zones: {}, mainlineAdditionInfo: {} }, chapter: {},
    activity: { basicInfo: { act17d5: { name: '흑야의 회고록 (재개방)' }, act6bossrush: { name: '인도자의 시련' } } },
    campaign: { campaignZones: {} }, tower: { towers: {} }, topic: { topics: {} }, sandbox: { basicInfo: {} }, crisis: { seasonInfoDataMap: {} }, character: {},
  },
  cn: {
    stage: {
      stages: { 'main_01-07': { description: '阻止敌人。\\n<@lv.item><震撼装置></>晕眩周围的敌人' }, 'main_01-08': { description: '守住。' } },
      tileInfo: { tile_wall: { name: '高台', description: '可以放置远程单位，不可通行' } },
      storylines: { ssLine_1: { storylineName: '方舟' } },
    },
    zone: { zones: { main_1: { zoneNameFirst: '第一章', zoneNameSecond: '黑暗时代·下' } }, mainlineAdditionInfo: { main_0: { chapterId: 'chapter_0' }, main_1: { chapterId: 'chapter_0' } } },
    chapter: { chapter_0: { chapterName: '觉醒' } },
    activity: { basicInfo: { act17d5: { name: '生于黑夜 复刻' }, act6bossrush: { name: '引航者试炼' } } },
    campaign: { campaignZones: {} }, tower: { towers: {} }, topic: { topics: {} }, sandbox: { basicInfo: {} },
    crisis: { seasonInfoDataMap: { crisis_v2_season_1_1: { name: '浊燃作战' } } },
    character: { trap_002_emp: { name: '震撼装置', description: null } },
  },
};
const site = {
  stages: [
    { slug: '1-7', id: 'main_01-07', description: 'Stop the enemy.\n<Stun Generator> Stuns nearby enemies.' },
    { slug: '1-8', id: 'main_01-08', description: 'Hold the line.' },
    // The site's English is not the table's (edited by hand): it keeps its English.
    { slug: 'edited', id: 'act_edited', description: 'Our own words.' },
    // A stage with no description, and one outside stage_table (an IS node).
    { slug: '1-9', id: 'main_01-09', description: null },
    { slug: 'is_node', id: 'ro4_n_1_1', description: 'A node.' },
  ],
  contents: {
    main_1: { kind: 'story', id: 'main_1', name: 'Evil Time Part 2' },
    weekly_1: { kind: 'supply', id: 'weekly_1', name: 'Solid Defense' },
    act17d5: { kind: 'event', id: 'act17d5', name: 'Darknights Memoir' },
    act6bossrush: { kind: 'event', id: 'act6bossrush', name: 'Trials for Navigator #6' },
    act27sre: { kind: 'event', id: 'act27sre', name: 'Hortus de Escapismo - Retrospection' },
    // A name the site gave an event that is neither the table's nor a run number on it.
    act9side: { kind: 'event', id: 'act9side', name: 'Untitled Event (Renamed)' },
    camp_zone_9: { kind: 'annihilation', id: 'camp_zone_9', name: 'Columbia' },
    rogue_4: { kind: 'integrated_strategies', id: 'rogue_4', name: 'Sarkaz\'s Furnaceside Fables' },
    crisis_v2_season_1_1: { kind: 'contingency_contract', id: 'crisis_v2_season_1_1', name: 'Battleplan Pyrolysis' },
    // The site's own words: no table names these.
    guide_1: { kind: 'guide', id: 'guide_1', name: 'Tutorial' },
    legion: { kind: 'sss', id: 'legion', name: 'Stationary Security Service' },
  },
  storyGroups: [
    { id: 'act_0', code: null, label: 'Main Story -- Hour of an Awakening', mainline: true, contentIds: ['main_0', 'main_1'] },
    // Zones of two acts: which act's title is a guess, so none.
    { id: 'act_1', code: null, label: 'Main Story -- Shatter of a Vision', mainline: true, contentIds: ['main_1', 'main_4'] },
    { id: 'ssLine_1', code: 'RL', label: 'The Ark', mainline: false, contentIds: ['act17d5'] },
  ],
  tiles: {
    tile_wall: { key: 'tile_wall', name: 'High Ground', description: 'Can deploy ranged unit on it. Impassable' },
    // The JP client has the name and not the description: neither half is used.
    tile_hole: { key: 'tile_hole', name: 'Hole', description: 'A hole.' },
    // A tile the EN client names otherwise than the site's legend.
    tile_end: { key: 'tile_end', name: 'Our Objective', description: null },
  },
  devices: {
    trap_002_emp: { key: 'trap_002_emp', name: 'Stun Generator', description: null },
    char_391_rosmon: { key: 'char_391_rosmon', name: 'Rosmontis', description: 'Attacks deal two instances' },
  },
};
const text = () => officialStageText(site, { en: tables.en, ja: tables.jp, ko: tables.kr, 'zh-CN': tables.cn });

test('a stage\'s description is joined on its id, keyed by slug, with markup off and the CN line breaks real', () => {
  const { descriptions, paired } = text();
  assert.deepEqual(descriptions['1-7'], {
    id: 'main_01-07',
    ja: '敵を食い止めろ。\n<EMP発生装置>周囲の敵をスタンさせる。',
    ko: '적을 저지하라.',
    'zh-CN': '阻止敌人。\n<震撼装置>晕眩周围的敌人',
  });
  // Only the clients that have it.
  assert.deepEqual(descriptions['1-8'], { id: 'main_01-08', 'zh-CN': '守住。' });
  // English the site wrote itself, no description, and a stage outside stage_table: none.
  assert.deepEqual(Object.keys(descriptions), ['1-7', '1-8']);
  assert.equal(paired.descriptions, 2);
});

test('a content\'s name comes from the field its English came from, and an event loses the rerun mark the English lost', () => {
  const { contents } = text();
  // JP's main_1 has no zoneNameSecond; its zoneNameFirst ("第一章") is not the episode's name.
  assert.deepEqual(contents.main_1, { 'zh-CN': '黑暗时代·下' });
  assert.deepEqual(contents.weekly_1, { ja: '重装/医療' });
  // " - Rerun" off in English, the client's own mark off with it, in each client's form.
  assert.deepEqual(contents.act17d5, { ja: '闇夜に生きる', ko: '흑야의 회고록', 'zh-CN': '生于黑夜' });
  // The site's run number goes on the client's name too.
  assert.deepEqual(contents.act6bossrush, { ja: '導灯の試練 #6', ko: '인도자의 시련 #6', 'zh-CN': '引航者试炼 #6' });
  // A rerun the site names with its marker ("Retrospection") keeps the client's marker.
  assert.deepEqual(contents.act27sre, { ja: '空想の花庭・復刻' });
  assert.deepEqual(contents.camp_zone_9, { ja: 'クルビア' });
  assert.deepEqual(contents.rogue_4, { ja: 'サルカズの炉辺奇談' });
  assert.deepEqual(contents.crisis_v2_season_1_1, { 'zh-CN': '浊燃作战' });
  // The site's own names, and one it renamed: English stays.
  for (const id of ['guide_1', 'legion', 'act9side']) assert.equal(contents[id], undefined, id);
});

test('a storyline heading is the line\'s name or the act\'s title, joined on ids', () => {
  const { storylines, paired } = text();
  assert.deepEqual(storylines, {
    act_0: { ja: '覚醒', 'zh-CN': '觉醒' },
    ssLine_1: { ja: '方舟', 'zh-CN': '方舟' },
  });
  assert.equal(paired.storylines, 2);
});

test('a tile and a device take the client\'s name and description together, or neither', () => {
  const { tiles, devices } = text();
  assert.deepEqual(tiles, {
    tile_wall: {
      ja: { name: '高台', description: '遠距離ユニットが配置可能なマス、通過不可' },
      'zh-CN': { name: '高台', description: '可以放置远程单位，不可通行' },
    },
  });
  assert.deepEqual(devices, {
    char_391_rosmon: { ja: { name: 'ロスモンティス', description: '2回の攻撃' } },
    trap_002_emp: { ja: { name: 'EMP発生装置', description: null }, 'zh-CN': { name: '震撼装置', description: null } },
  });
});

test('the file names its languages, never Traditional Chinese, and its keys are in order', () => {
  const { paired, ...file } = text();
  assert.ok(paired);
  assert.equal(file.version, 1);
  assert.deepEqual(file.languages, { ja: 'jp', ko: 'kr', 'zh-CN': 'cn' });
  assert.deepEqual(LANGUAGES, file.languages);
  assert.ok(!JSON.stringify(file).includes('zh-TW'));
  assert.deepEqual(Object.keys(file), ['version', 'languages', 'descriptions', 'contents', 'storylines', 'tiles', 'devices']);
  for (const kind of ['descriptions', 'contents', 'storylines', 'tiles', 'devices'] as const) {
    assert.deepEqual(Object.keys(file[kind]), [...Object.keys(file[kind])].sort(), kind);
  }
});

/* A tree and four excel folders big enough to pass for real tables: `count` stages with a
   description each (40 of them the site's), and as many contents, tiles and devices as the
   share guard needs; every client names all of them unless `drop` thins one. */
function tree(drop: Partial<Record<string, number>> = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'official-stage-text-'));
  const data = path.join(root, 'data');
  fs.mkdirSync(path.join(data, 'stages'), { recursive: true });
  const stageIds = Array.from({ length: 2600 }, (_, index) => `main_${index}`);
  stageIds.slice(0, 40).forEach((id, index) => fs.writeFileSync(path.join(data, 'stages', `stage_${index}.json`),
    JSON.stringify({ slug: `stage_${index}`, id, name: `Stage ${index}`, description: `Description ${index}` })));
  const zones = Array.from({ length: 310 }, (_, index) => `main_${index}`);
  fs.writeFileSync(path.join(data, 'stages-content.json'), JSON.stringify(Object.fromEntries(zones.slice(0, 10)
    .map((id, index) => [id, { kind: 'story', id, label: `EP ${index}`, name: `Episode ${index}` }]))));
  fs.writeFileSync(path.join(data, 'story-groups.json'), JSON.stringify([{ id: 'ssLine_1', code: 'RL', label: 'Line 1', mainline: false, contentIds: [] }]));
  const tileKeys = Array.from({ length: 60 }, (_, index) => `tile_${index}`);
  fs.writeFileSync(path.join(data, 'stage-tile-legend.json'), JSON.stringify(Object.fromEntries(tileKeys.slice(0, 10).map((key, index) => [key, { name: `Tile ${index}`, description: `Tile text ${index}` }]))));
  const characters = Array.from({ length: 700 }, (_, index) => `trap_${index}`);
  fs.writeFileSync(path.join(data, 'stage-devices.json'), JSON.stringify({ stage_0: characters.slice(0, 10).map((key, index) => ({ key, kind: 'device', name: `Device ${index}`, description: null, row: 0, col: index })) }));
  const excel: Record<string, string> = {};
  for (const region of ['en', 'jp', 'kr', 'cn']) {
    const kept = drop[region] ?? stageIds.length;
    const dir = path.join(root, 'tables', region);
    fs.mkdirSync(dir, { recursive: true });
    const say = (what: string) => (region === 'en' ? what : `${region}:${what}`);
    const write = (file: string, table: unknown) => fs.writeFileSync(path.join(dir, file), JSON.stringify(table));
    write('stage_table.json', {
      stages: Object.fromEntries(stageIds.slice(0, kept).map((id, index) => [id, { description: say(`Description ${index}`) }])),
      tileInfo: Object.fromEntries(tileKeys.map((key, index) => [key, { name: say(`Tile ${index}`), description: say(`Tile text ${index}`) }])),
      storylines: Object.fromEntries(Array.from({ length: 8 }, (_, index) => [`ssLine_${index}`, { storylineName: say(`Line ${index}`) }])),
    });
    write('zone_table.json', { zones: Object.fromEntries(zones.map((id, index) => [id, { zoneNameSecond: say(`Episode ${index}`) }])), mainlineAdditionInfo: {} });
    write('chapter_table.json', Object.fromEntries(Array.from({ length: 4 }, (_, index) => [`chapter_${index}`, { chapterName: say(`Act ${index}`) }])));
    write('activity_table.json', { basicInfo: Object.fromEntries(Array.from({ length: 160 }, (_, index) => [`act${index}`, { name: say(`Event ${index}`) }])) });
    write('campaign_table.json', { campaignZones: Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`camp_zone_${index}`, { name: say(`Map ${index}`) }])) });
    write('climb_tower_table.json', { towers: Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`tower_${index}`, { name: say(`Tower ${index}`) }])) });
    write('roguelike_topic_table.json', { topics: Object.fromEntries(Array.from({ length: 5 }, (_, index) => [`rogue_${index}`, { name: say(`Theme ${index}`) }])) });
    write('sandbox_perm_table.json', { basicInfo: { sandbox_1: { topicName: say('Topic') } } });
    write('crisis_v2_table.json', { seasonInfoDataMap: { crisis_v2_season_1_1: { name: say('Season') } } });
    write('character_table.json', Object.fromEntries(characters.map((key, index) => [key, { name: say(`Device ${index}`), description: null }])));
    excel[region] = dir;
  }
  return { root, excel };
}

test('the stage writes the file from the records and tables, and a quiet night writes the same bytes', () => {
  const { root, excel } = tree();
  try {
    const first = syncOfficialStageText(root, excel);
    assert.equal(first.changed, true);
    assert.deepEqual(first.counts.ja, { descriptions: 40, contents: 10, storylines: 1, tiles: 10, devices: 10 });
    const written = fs.readFileSync(path.join(root, OUTPUT), 'utf8');
    const file = JSON.parse(written);
    assert.deepEqual(file.descriptions.stage_3, { id: 'main_3', ja: 'jp:Description 3', ko: 'kr:Description 3', 'zh-CN': 'cn:Description 3' });
    assert.deepEqual(file.contents.main_3, { ja: 'jp:Episode 3', ko: 'kr:Episode 3', 'zh-CN': 'cn:Episode 3' });
    assert.deepEqual(file.tiles.tile_3.ko, { name: 'kr:Tile 3', description: 'kr:Tile text 3' });
    assert.equal(file.paired, undefined);
    assert.ok(written.endsWith('\n'));
    assert.equal(syncOfficialStageText(root, excel).changed, false);
    assert.equal(fs.readFileSync(path.join(root, OUTPUT), 'utf8'), written);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a table that is cut short, missing, or that pairs with few of the site\'s stages fails the stage and leaves the file', () => {
  const { root, excel } = tree();
  try {
    syncOfficialStageText(root, excel);
    const before = fs.readFileSync(path.join(root, OUTPUT), 'utf8');
    // Cut short: a download that stopped.
    const short = tree({ kr: 100 });
    try { assert.throws(() => syncOfficialStageText(root, { ...excel, kr: short.excel.kr }), /KR: stage_table\.json has 100 stages/); } finally { fs.rmSync(short.root, { recursive: true, force: true }); }
    // Full-sized, but missing the site's stages: a join that read the wrong table.
    const thin = tree({ jp: 2600 });
    try {
      const table = JSON.parse(fs.readFileSync(path.join(thin.excel.jp, 'stage_table.json'), 'utf8'));
      for (let index = 0; index < 40; index++) delete table.stages[`main_${index}`];
      for (let index = 2600; index < 2640; index++) table.stages[`other_${index}`] = { description: 'x' };
      fs.writeFileSync(path.join(thin.excel.jp, 'stage_table.json'), JSON.stringify(table));
      assert.throws(() => syncOfficialStageText(root, { ...excel, jp: thin.excel.jp }), /ja: only 0 of 40 descriptions pair with the client/);
    } finally { fs.rmSync(thin.root, { recursive: true, force: true }); }
    // The EN storylines no longer naming the site's headings: none pair, and that fails too
    // rather than writing an empty section.
    const lines = path.join(excel.en, 'stage_table.json');
    const enStages = fs.readFileSync(lines, 'utf8');
    fs.writeFileSync(lines, JSON.stringify({ ...JSON.parse(enStages), storylines: Object.fromEntries(Array.from({ length: 8 }, (_, index) => [`ssLine_${index}`, { storylineName: `Renamed ${index}` }])) }));
    assert.throws(() => syncOfficialStageText(root, excel), /ja: only 0 of 1 storylines pair with the client/);
    fs.writeFileSync(lines, enStages);
    // The EN table no longer giving the records' descriptions: the wrong table, not a slow client.
    fs.writeFileSync(path.join(excel.en, 'stage_table.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(excel.en, 'stage_table.json'), 'utf8')), stages: Object.fromEntries(Array.from({ length: 2600 }, (_, index) => [`other_${index}`, {}])) }));
    assert.throws(() => syncOfficialStageText(root, excel), /EN: only 0 of 40 stage descriptions match the EN table/);
    fs.rmSync(path.join(excel.cn, 'chapter_table.json'));
    assert.throws(() => syncOfficialStageText(root, excel), /CN: .*chapter_table\.json is missing/);
    assert.equal(fs.readFileSync(path.join(root, OUTPUT), 'utf8'), before);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
