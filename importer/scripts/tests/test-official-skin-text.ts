import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error JavaScript importer is also run directly by the refresh job.
import { officialSkinText, splitOutfitText, syncOfficialSkinText, LANGUAGES, OUTPUT } from '../sync/sync-official-skin-text.mjs';
// @ts-expect-error JavaScript importer is also run directly by the refresh job.
import { skinText } from '../sync/catalogue-model.mjs';

type Display = { skinName: string; skinGroupId?: string; dialog?: string };
const table = (skins: Record<string, Display>, brands: Record<string, [string, string[]]> = {}) => ({
  charSkins: Object.fromEntries(Object.entries(skins).map(([id, displaySkin]) => [id, { skinId: id, displaySkin }])),
  brandList: Object.fromEntries(Object.entries(brands).map(([id, [brandName, groups]]) => [id, { brandId: id, brandName, groupList: groups.map(skinGroupId => ({ skinGroupId })) }])),
});

/* The four clients' words as their tables carry them (2026-12-10): Newsgirl, whose KR line has
   a dash and no "/"; a Coral Coast swimsuit, which opens with prose on every client; Rope's
   Witch Feast outfit, whose KR line does not end with KR's name for it; an outfit only CN has. */
const NEWSGIRL = 'char_002_amiya@winter#1', SWIM = 'char_282_catap@summer#17', ROPE = 'char_236_rope@witch#1', CN_ONLY = 'char_478_kirara@epoque#57';
const tables = {
  en: table({
    [NEWSGIRL]: { skinName: 'Newsgirl', skinGroupId: '2018#sale', dialog: 'Test Collection/Newsgirl. Available only in certain regions.' },
    [SWIM]: { skinName: 'Holiday HD66', skinGroupId: 'summer#1', dialog: 'MARTHE [Coral Coast] Holiday Swimsuit HD66. Breathable and light.' },
    [ROPE]: { skinName: 'Home Alone', skinGroupId: 'witch#1', dialog: 'Witch Feast/Home Alone. A gift from Rhodes Island.' },
  }, { sale: ['Test Collection', ['2018#sale']], summer: ['Coral Coast', ['summer#1']], witch: ['Witch Feast', ['witch#1']] }),
  jp: table({
    [NEWSGIRL]: { skinName: '新聞配達員', dialog: '<color name=#ffffff>テストコレクション/新聞配達員。地域限定。</color>' },
    [SWIM]: { skinName: 'ホリデーHD66', dialog: 'MARTHE[CoralCoast]「ホリデー」モデル66。通気性がよく軽量。' },
    [ROPE]: { skinName: 'ホーム・アローン', dialog: 'ウィッチフィースト/ホーム・アローン。ロドスからの贈り物。' },
  }, { sale: ['TestCollection', ['2018#sale']], summer: ['CoralCoast ', ['summer#1']], witch: ['WitchFeast', ['witch#1']] }),
  kr: table({
    [NEWSGIRL]: { skinName: '신문팔이 소녀', dialog: '테스트 컬렉션 시리즈 - 신문팔이 소녀. 지역 한정 상품.' },
    [SWIM]: { skinName: '홀리데이 HD66', dialog: 'MARTHE [코랄코스트/CoralCoast] 한가로운 휴일 시리즈 수영복 66 모델. 가벼운 착용감.' },
    [ROPE]: { skinName: '나 홀로 집에', dialog: "로도스 아일랜드가 로프에게 선물한 위치 피스트 선물, '나 홀로 집에'입니다. 즐거운 축제." },
  }, { sale: ['테스트 컬렉션', ['2018#sale']], summer: ['코랄코스트', ['summer#1']] }),
  cn: table({
    [NEWSGIRL]: { skinName: '报童', skinGroupId: '2018#sale', dialog: '忒斯特™收藏系列/报童。限定区域供应。' },
    [SWIM]: { skinName: '悠然假日 HD66', skinGroupId: 'summer#1', dialog: 'MARTHE [珊瑚海岸/CoralCoast]悠然假日系列泳衣66款。舒适放松。' },
    [ROPE]: { skinName: '小小的家', skinGroupId: 'witch#1', dialog: '巫异盛宴/小小的家。罗德岛的礼物。' },
    [CN_ONLY]: { skinName: '轻闲快照', skinGroupId: 'epoque#57', dialog: 'EPOQUE系列新款/轻闲快照。绮良前往御机城街头游玩时的着装。' },
  }, { sale: ['忒斯特收藏', ['2018#sale']], summer: ['珊瑚海岸', ['summer#1']], witch: ['巫异盛宴', ['witch#1']], epoque: ['时代', ['epoque#57']] }),
};
const site = [
  { name: 'Newsgirl', model: 'Amiya', skinId: NEWSGIRL, series: 'Test Collection', code: 'Test Collection/Newsgirl', description: 'Available only in certain regions.' },
  { name: 'Holiday HD66', model: 'Catapult', skinId: SWIM, series: 'Coral Coast', code: null, description: 'MARTHE [Coral Coast] Holiday Swimsuit HD66. Breathable and light.' },
  { name: 'Home Alone', model: 'Rope', skinId: ROPE, series: 'Witch Feast', code: 'Witch Feast/Home Alone', description: 'A gift from Rhodes Island.' },
  // The record's English is CN's, as the catalogue writes an outfit Global does not have yet.
  { name: 'Leisurely Snapshot', model: 'Kirara', skinId: CN_ONLY, series: 'EPOQUE', code: 'EPOQUE系列新款/轻闲快照', description: '绮良前往御机城街头游玩时的着装。' },
  // Cut before its table gained a collection line: the record and the table disagree, English stays.
  { name: 'Stale Cut', model: 'Amiya', skinId: 'char_002_amiya@stale#1', series: 'Test Collection', code: null, description: 'Test Collection/Stale Cut. Old text.' },
  { name: 'No Id', model: 'Amiya', series: 'Test Collection', code: null, description: 'Nothing to join.' },
];
tables.en.charSkins['char_002_amiya@stale#1'] = { skinId: 'char_002_amiya@stale#1', displaySkin: { skinName: 'Stale Cut', skinGroupId: '2018#sale', dialog: 'Test Collection/Stale Cut. New text.' } };
tables.jp.charSkins['char_002_amiya@stale#1'] = { skinId: 'char_002_amiya@stale#1', displaySkin: { skinName: '古い', dialog: 'テストコレクション/古い。新しい。' } };
const file = () => officialSkinText(site, tables.en, tables.cn, { ja: tables.jp, ko: tables.kr, 'zh-CN': tables.cn });

test('a client\'s text is cut at its collection line, by the catalogue\'s rule or by the client\'s own outfit name', () => {
  // The catalogue's own cut, where it finds a "/": the same line and blurb.
  for (const display of [tables.en.charSkins[NEWSGIRL].displaySkin, tables.jp.charSkins[NEWSGIRL].displaySkin, tables.cn.charSkins[NEWSGIRL].displaySkin]) {
    const ours = splitOutfitText(display), theirs = skinText(display);
    assert.deepEqual([ours.code, ours.blurb], [theirs.code, theirs.description]);
  }
  // KR's dash form: the line ends with KR's name for the outfit, which the catalogue's rule misses.
  assert.equal(skinText(tables.kr.charSkins[NEWSGIRL].displaySkin).code, null);
  assert.deepEqual(splitOutfitText(tables.kr.charSkins[NEWSGIRL].displaySkin), { code: '테스트 컬렉션 시리즈 - 신문팔이 소녀', blurb: '지역 한정 상품.' });
  // Prose first: no line, the whole text is the blurb (the "/" is inside brackets).
  assert.deepEqual(splitOutfitText(tables.kr.charSkins[SWIM].displaySkin), { code: null, blurb: 'MARTHE [코랄코스트/CoralCoast] 한가로운 휴일 시리즈 수영복 66 모델. 가벼운 착용감.' });
  // A closing dot and spaces are not part of the name: "- 7 a.m" ends "7 a.m.".
  assert.equal(splitOutfitText({ skinName: '7 a.m.', dialog: '로도스 키친 시리즈 - 7 a.m. 아침 식사.' }).code, '로도스 키친 시리즈 - 7 a.m');
  assert.equal(splitOutfitText({ skinName: 'x', dialog: '' }), null);
});

test('an outfit takes each client\'s line and blurb by its skin id, only where the client\'s shape is the record\'s', () => {
  const { outfits } = file();
  assert.deepEqual(outfits[NEWSGIRL], {
    name: 'Newsgirl', model: 'Amiya',
    ja: { code: 'テストコレクション/新聞配達員', description: '地域限定。' },
    ko: { code: '테스트 컬렉션 시리즈 - 신문팔이 소녀', description: '지역 한정 상품.' },
    'zh-CN': { code: '忒斯特™收藏系列/报童', description: '限定区域供应。' },
  });
  // Prose first on every client: a blurb and no line.
  assert.deepEqual(outfits[SWIM].ko, { description: 'MARTHE [코랄코스트/CoralCoast] 한가로운 휴일 시리즈 수영복 66 모델. 가벼운 착용감.' });
  assert.equal(outfits[SWIM].ja.code, undefined);
  // KR words the line apart from its outfit name: no ko at all, rather than a blurb that
  // carries the line, or a line cut in the wrong place.
  assert.deepEqual(Object.keys(outfits[ROPE]), ['name', 'model', 'ja', 'zh-CN']);
  // Not on Global: cut by CN's table, and only CN has it.
  assert.deepEqual(outfits[CN_ONLY], { name: 'Leisurely Snapshot', model: 'Kirara', 'zh-CN': { code: 'EPOQUE系列新款/轻闲快照', description: '绮良前往御机城街头游玩时的着装。' } });
  // The record's cut is not today's table's: English stays for every client.
  assert.equal(outfits['char_002_amiya@stale#1'], undefined);
  assert.deepEqual(Object.keys(outfits).sort(), [CN_ONLY, NEWSGIRL, ROPE, SWIM].sort());
});

test('a series takes each client\'s brand name by the brand its outfits are in, and a series of two brands none', () => {
  const { series } = file();
  assert.deepEqual(series['Test Collection'], { id: 'sale', ja: 'TestCollection', ko: '테스트 컬렉션', 'zh-CN': '忒斯特收藏' });
  // Trimmed; a client without the brand has no name for it.
  assert.deepEqual(series['Coral Coast'], { id: 'summer', ja: 'CoralCoast', ko: '코랄코스트', 'zh-CN': '珊瑚海岸' });
  assert.deepEqual(series['Witch Feast'], { id: 'witch', ja: 'WitchFeast', 'zh-CN': '巫异盛宴' });
  // A CN-only outfit's brand comes from CN's table.
  assert.deepEqual(series.EPOQUE, { id: 'epoque', 'zh-CN': '时代' });
  const mixed = officialSkinText([...site, { name: 'Odd', model: 'Rope', skinId: SWIM, series: 'Witch Feast', code: null, description: 'x' }], tables.en, tables.cn, { ja: tables.jp, ko: tables.kr, 'zh-CN': tables.cn });
  assert.equal(mixed.series['Witch Feast'], undefined, 'its outfits are in two brands: which one it means is a guess');
});

test('the file names its languages, never Traditional Chinese, and its keys are in order', () => {
  const written = file();
  assert.deepEqual(Object.keys(written), ['version', 'languages', 'outfits', 'series']);
  assert.equal(written.version, 1);
  assert.deepEqual(written.languages, { ja: 'jp', ko: 'kr', 'zh-CN': 'cn' });
  assert.deepEqual(LANGUAGES, written.languages);
  assert.ok(!JSON.stringify(written).includes('zh-TW'));
  for (const kind of ['outfits', 'series'] as const) assert.deepEqual(Object.keys(written[kind]), [...Object.keys(written[kind])].sort());
});

/* A tree and four excel folders big enough to pass for real tables: `count` outfits in 20 brands,
   the site holding the first 40, every client wording all of them unless `drop` thins one. */
function tree(count = 400, drop: Partial<Record<string, number>> = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'official-skin-text-'));
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  const ids = Array.from({ length: count }, (_, index) => `char_${String(index).padStart(4, '0')}_test@b${index % 20}#1`);
  fs.writeFileSync(path.join(root, 'data/skins.json'), JSON.stringify(ids.slice(0, 40).map((skinId, index) => ({
    name: `Outfit ${index}`, model: `Operator ${index}`, skinId, series: `Series ${index % 20}`, code: `Series ${index % 20}/Outfit ${index}`, description: `About outfit ${index}.`,
  }))));
  const excel: Record<string, string> = {};
  for (const region of ['en', 'jp', 'kr', 'cn']) {
    const say = (what: string) => (region === 'en' ? what : `${region} ${what}`);
    const kept = ids.slice(0, drop[region] ?? count);
    const skins = Object.fromEntries(kept.map((id, index) => [id, { skinName: say(`Outfit ${index}`), skinGroupId: `group${index % 20}`, dialog: `${say(`Series ${index % 20}`)}/${say(`Outfit ${index}`)}. ${say(`About outfit ${index}.`)}` }]));
    const brands = Object.fromEntries(Array.from({ length: 20 }, (_, index) => [`b${index}`, [say(`Series ${index}`), [`group${index}`]] as [string, string[]]]));
    const dir = path.join(root, 'tables', region);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'skin_table.json'), JSON.stringify(table(skins, brands)));
    excel[region] = dir;
  }
  return { root, excel };
}

test('the stage writes the file from the records and tables, and a quiet night writes the same bytes', () => {
  const { root, excel } = tree();
  try {
    const first = syncOfficialSkinText(root, excel);
    assert.equal(first.changed, true);
    assert.deepEqual(first.counts.ja, { outfits: 40, descriptions: 40, codes: 40, series: 20 });
    assert.deepEqual(first.unnamed, { series: [] });
    const written = fs.readFileSync(path.join(root, OUTPUT), 'utf8');
    const parsed = JSON.parse(written);
    assert.deepEqual(parsed.outfits['char_0003_test@b3#1'].kr, undefined);
    assert.deepEqual(parsed.outfits['char_0003_test@b3#1'].ko, { code: 'kr Series 3/kr Outfit 3', description: 'kr About outfit 3.' });
    assert.deepEqual(parsed.series['Series 7'], { id: 'b7', ja: 'jp Series 7', ko: 'kr Series 7', 'zh-CN': 'cn Series 7' });
    assert.ok(written.endsWith('\n'));
    const mtime = fs.statSync(path.join(root, OUTPUT)).mtimeMs;
    assert.equal(syncOfficialSkinText(root, excel).changed, false);
    assert.equal(fs.statSync(path.join(root, OUTPUT)).mtimeMs, mtime);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a table that is cut short, missing, or that words few of the site\'s outfits fails the stage and leaves the file', () => {
  const { root, excel } = tree();
  try {
    syncOfficialSkinText(root, excel);
    const before = fs.readFileSync(path.join(root, OUTPUT), 'utf8');
    // Cut short: a download that stopped.
    const short = tree(400, { kr: 100 });
    try {
      fs.copyFileSync(path.join(root, OUTPUT), path.join(short.root, OUTPUT));
      assert.throws(() => syncOfficialSkinText(short.root, short.excel), /KR: 100 outfits with a name, fewer than/);
      assert.equal(fs.readFileSync(path.join(short.root, OUTPUT), 'utf8'), before);
    } finally { fs.rmSync(short.root, { recursive: true, force: true }); }
    // Missing: the checkout failed.
    fs.rmSync(path.join(excel.jp, 'skin_table.json'));
    assert.throws(() => syncOfficialSkinText(root, excel), /JP: .*skin_table\.json is missing/);
    assert.equal(fs.readFileSync(path.join(root, OUTPUT), 'utf8'), before);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
  // A full-sized table that knows none of the site's ids: the wrong table, or ids that moved.
  const other = tree();
  try {
    const moved = JSON.parse(fs.readFileSync(path.join(other.excel.jp, 'skin_table.json'), 'utf8'));
    moved.charSkins = Object.fromEntries(Object.entries(moved.charSkins).map(([id, row]) => [`moved_${id}`, row]));
    fs.writeFileSync(path.join(other.excel.jp, 'skin_table.json'), JSON.stringify(moved));
    assert.throws(() => syncOfficialSkinText(other.root, other.excel), /ja: only 0 of 40 outfits have the client's text/);
    assert.equal(fs.existsSync(path.join(other.root, OUTPUT)), false);
  } finally { fs.rmSync(other.root, { recursive: true, force: true }); }
});

test('the nightly import runs the stage after the tables it reads and the JP and KR checkout', () => {
  const run = fs.readFileSync('scripts/content/run-imports.sh', 'utf8');
  const stage = run.match(/^stage official-skin-text (.*)$/m)?.[1] ?? '';
  assert.match(stage, /--needs upstream-cn,upstream-en /);
  assert.match(stage, /-- node scripts\/sync\/sync-official-skin-text\.mjs$/);
  assert.ok(run.indexOf('stage official-skin-text ') > run.indexOf('bash scripts/sync/refresh-stage-data.sh'), 'after the stage refresh, which checks out the EN tables');
  assert.ok(run.indexOf('stage official-skin-text ') > run.indexOf('stage official-names '), 'after official-names, whose JP and KR checkout it reuses');
  assert.ok(run.indexOf('stage official-skin-text ') > run.indexOf('stage catalogue '), 'after the catalogue, which writes data/skins.json');
  const stages = JSON.parse(fs.readFileSync('config/import-stages.json', 'utf8')).stages;
  assert.ok(stages.includes('official-skin-text'));
  assert.match(fs.readFileSync('scripts/sync/sync-official-skin-text.mjs', 'utf8'), /scripts\/lib\/upstream\.sh', 'regional-gamedata', 'https:\/\/github\.com\/ArknightsAssets\/ArknightsGamedata\.git'/);
});
