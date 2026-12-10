import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error JavaScript importer is also run directly by the refresh job.
import { operatorStory, officialOperatorStory, syncOfficialOperatorStory, clientTables, infoRows, storyText, LANGUAGES, OUTPUT, VOICES } from '../sync/sync-official-operator-story.mjs';

type Lang = 'en' | 'jp' | 'kr';

/* One operator's handbook as the EN, JP and KR clients carry it, in the table's own shape. */
const story = (title: string, text: string, unLockType = 'DIRECT', unLockParam = '') => ({ storyTitle: title, unLockorNot: true, stories: [{ storyText: text, unLockType, unLockParam, unLockString: '' }] });
const handbook = (lang: Lang) => ({
  charID: 'char_900_alpha',
  storyTextAudio: {
    en: [
      story('Basic Info', '[Code Name] Alpha\n[Gender] Female \n[Date of Birth] Dec. 24\n[Infection Status] \nNon-infected, as confirmed by medical report.'),
      story('Physical Exam', '[Physical Strength] Standard \n[Physical Resilience] Excellent'),
      story('Profile', 'Alpha is a <@ba.kw>courier</>.'),
      story('Clinical Analysis', 'Clear outlines.', 'FAVOR', '25'),
      story('Archive File 1', 'She likes parties.\r\nAnd pie.', 'FAVOR', '50'),
      story('Promotion Record', 'A friend.', 'AWAKE', '2;1'),
    ],
    jp: [
      story('基礎情報', '【コードネーム】アルファ\n【性別】女\n【誕生日】12月24日\n【鉱石病感染状況】\nメディカルチェックの結果、非感染者に認定。'),
      story('能力測定', '【物理強度】標準\n【生理的耐性】優秀'),
      story('個人履歴', 'アルファは配達員である。'),
      story('健康診断', '輪郭は明瞭。', 'FAVOR', '25'),
      story('第一資料', 'パーティーが好き。\r\nパイも。', 'FAVOR', '50'),
      story('昇進記録', '友人。', 'AWAKE', '2;1'),
    ],
    // KR indents every paragraph; the site prints it without.
    kr: [
      story('기본정보', '[코드네임] 알파\n[성별] 여\n[생일] 12월 24일\n[광석병 감염 상황]\n비감염자로 확인.'),
      story('종합검진', '[물리적 강도] 표준\n[생체 인내도] 우수'),
      story('프로필', '    알파는 배달원이다.'),
      story('임상 진단 분석', '    윤곽이 선명.', 'FAVOR', '25'),
      story('파일 자료 1', '    파티를 좋아한다.\n    파이도.', 'FAVOR', '50'),
      story('승진 기록', '    친구.', 'AWAKE', '2;1'),
    ],
  }[lang],
});
const word = (wordKey: string, voiceId: string, voiceTitle: string, voiceText: string) => ({ charWordId: `${wordKey}_${voiceId}`, charId: 'char_900_alpha', wordKey, voiceId, voiceTitle, voiceText });
const words = (lang: Lang) => {
  const [assistant, talk, outfit] = {
    en: [['Appointed as Assistant', 'Hello, {@nickname}.'], ['Talk 1', 'Pie <i>now</i>.'], ['Talk 1', 'A new outfit.']],
    jp: [['秘書任命', '{@nickname}、こんにちは。'], ['会話1', '今すぐパイ。'], ['会話1', '新しい服。']],
    kr: [['어시스턴트 임명', '{@nickname}, 안녕.'], ['대화 1', '지금 파이.'], ['대화 1', '새 옷.']],
  }[lang];
  return [
    word('char_900_alpha', 'CN_001', ...assistant as [string, string]),
    word('char_900_alpha', 'CN_002', ...talk as [string, string]),
    word('char_900_alpha@summer#1', 'CN_002', ...outfit as [string, string]),
  ];
};
const tables = (lang: Lang) => clientTables((file: string) => (file === 'handbook_info_table.json'
  ? { handbookDict: { char_900_alpha: handbook(lang) } }
  : { charWords: Object.fromEntries(words(lang).map(w => [w.charWordId, w])) }));

/* The record and its voice lines as the English refresh and build-operator-voices.mjs wrote them. */
const record = () => ({
  name: 'Alpha', internalName: 'char_900_alpha',
  review: { official: 'Alpha is a courier.', editor: null, rating: null },
  // Reworded from the table (the wiki's spelling), row for row.
  basicInfo: { Gender: 'Female', 'Date of Birth': 'December 24th', 'Infection Status': 'Non-infected as confirmed by medical report.' },
  physicalExam: { 'Physical Strength': 'Standard', Endurance: 'Excellent' },
  files: [
    { section: 'Clinical Analysis', unlock: 'Unlocked at 25 trust', description: 'Clear outlines.' },
    { section: 'Archive File 1', unlock: 'Unlocked at 50 trust', description: 'She likes parties.\nAnd pie.' },
    { section: 'Promotion Record', unlock: 'Unlocked at E2', description: 'A friend.' },
  ],
});
const voices = () => ({
  textLocale: 'en',
  lines: [
    { id: 'CN_001', title: 'Appointed as Assistant', text: 'Hello, {@nickname}.', status: 'current' },
    { id: 'CN_002', title: 'Talk 1', text: 'Pie <i>now</i>.', status: 'current' },
    { id: 'CN_099', title: 'Unused recording CN_099', text: null, status: 'unused' },
  ],
  skinVoices: [{ id: 'char_900_alpha@summer#1', textLocale: 'en', lines: [{ id: 'CN_002', title: 'Talk 1', text: 'A new outfit.', status: 'current' }] }],
});

test('every kind pairs by game id and gives the client\'s own words', () => {
  const story = operatorStory(record(), voices(), tables('en'), tables('jp'));
  assert.equal(story.profile, 'アルファは配達員である。');
  // The code name is dropped; the client's labels and values, by row.
  assert.deepEqual(story.basicInfo, [['性別', '女'], ['誕生日', '12月24日'], ['鉱石病感染状況', 'メディカルチェックの結果、非感染者に認定。']]);
  assert.deepEqual(story.physicalExam, [['物理強度', '標準'], ['生理的耐性', '優秀']]);
  assert.deepEqual(story.files, {
    'Archive File 1': { title: '第一資料', text: 'パーティーが好き。\nパイも。' },
    'Clinical Analysis': { title: '健康診断', text: '輪郭は明瞭。' },
    'Promotion Record': { title: '昇進記録', text: '友人。' },
  });
  assert.deepEqual(story.voices, {
    char_900_alpha: { CN_001: { title: '秘書任命', text: '{@nickname}、こんにちは。' }, CN_002: { title: '会話1', text: '今すぐパイ。' } },
    'char_900_alpha@summer#1': { CN_002: { title: '会話1', text: '新しい服。' } },
  });
});

test('Korean paragraph indents come out, and both label brackets read', () => {
  const story = operatorStory(record(), voices(), tables('en'), tables('kr'));
  assert.equal(story.profile, '알파는 배달원이다.');
  assert.equal(story.files['Archive File 1'].text, '파티를 좋아한다.\n파이도.');
  assert.deepEqual(story.basicInfo[0], ['성별', '여']);
  assert.deepEqual(infoRows('【物理強度】標準\n【アーツ適性】■■'), [{ label: '物理強度', value: '標準' }, { label: 'アーツ適性', value: '■■' }]);
  assert.equal(storyText(' a <@ba.kw>b</> \r\n   c '), 'a b\nc');
});

test('a record whose English is not the table\'s keeps English there', () => {
  const edited = record();
  edited.review.official = 'Alpha delivers things.';
  edited.files[0].description = 'Edited by hand.';
  const lines = voices();
  lines.lines[0].text = 'Hi there.';
  const story = operatorStory(edited, lines, tables('en'), tables('jp'));
  assert.equal(story.profile, undefined);
  assert.equal(story.files['Clinical Analysis'], undefined);
  assert.ok(story.files['Archive File 1']);
  assert.equal(story.voices.char_900_alpha.CN_001, undefined);
  assert.ok(story.voices.char_900_alpha.CN_002);
});

test('where the shapes differ the item is left out for that language', () => {
  const jp = tables('jp');
  // A client with one story fewer: no story can be placed, so no file, profile or info pairs.
  jp.handbooks.char_900_alpha = { ...jp.handbooks.char_900_alpha, storyTextAudio: jp.handbooks.char_900_alpha.storyTextAudio.slice(0, 5) };
  // A client with a voice line EN lacks: the set is left out whole.
  jp.words.get('char_900_alpha').set('CN_003', word('char_900_alpha', 'CN_003', '会話2', '追加。'));
  const story = operatorStory(record(), voices(), tables('en'), jp);
  assert.deepEqual(Object.keys(story), ['voices']);
  assert.deepEqual(Object.keys(story.voices), ['char_900_alpha@summer#1']);
  // A story unlocked another way is not the same story.
  const moved = tables('jp');
  moved.handbooks.char_900_alpha.storyTextAudio[4].stories[0].unLockParam = '100';
  assert.equal(operatorStory(record(), voices(), tables('en'), moved).files['Archive File 1'], undefined);
  // A record with a row more than the tables.
  const extra = record();
  (extra.basicInfo as Record<string, string>).Weight = '50 kg';
  assert.equal(operatorStory(extra, voices(), tables('en'), tables('jp')).basicInfo, undefined);
  // A title the record repeats.
  const twice = record();
  twice.files.push({ ...twice.files[0] });
  assert.equal(operatorStory(twice, voices(), tables('en'), tables('jp')).files['Clinical Analysis'], undefined);
});

test('an operator a client does not have, or whose lines are not English, gets nothing from it', () => {
  const jp = tables('jp');
  delete jp.handbooks.char_900_alpha;
  jp.words.clear();
  assert.equal(operatorStory(record(), voices(), tables('en'), jp), null);
  assert.equal(operatorStory({ ...record(), internalName: undefined }, voices(), tables('en'), tables('jp')), null);
  // Lines the site shows in Chinese (no EN text yet) are not paired with anything.
  const chinese = { ...voices(), textLocale: 'zh-CN', skinVoices: [] };
  assert.equal(operatorStory(record(), chinese, tables('en'), tables('jp')).voices, undefined);
});

test('the file is one block per language, by game id, sorted, with no time in it', () => {
  const file = officialOperatorStory([record()], { char_900_alpha: voices() }, tables('en'), { ja: tables('jp'), ko: tables('kr'), 'zh-CN': tables('jp') });
  assert.deepEqual(Object.keys(file.text), Object.keys(LANGUAGES));
  assert.deepEqual(Object.keys(file.text.ja), ['char_900_alpha']);
  assert.doesNotMatch(JSON.stringify(file), /20\d\d-\d\d-\d\d/);
});

/* The sync on disk: tables too small to be real, or a join that found too few operators, fail
   the stage and leave yesterday's file. */
function tree({ handbooks = 400, lines = 11000 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'official-operator-story-'));
  const excel: Record<string, string> = {};
  for (const client of ['en', 'jp', 'kr', 'cn'] as const) {
    excel[client] = path.join(root, 'excel', client);
    fs.mkdirSync(excel[client], { recursive: true });
    const lang: Lang = client === 'en' ? 'en' : client === 'kr' ? 'kr' : 'jp';
    const pad = (n: number, row: (i: number) => unknown) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`pad_${i}`, row(i)]));
    fs.writeFileSync(path.join(excel[client], 'handbook_info_table.json'), JSON.stringify({ handbookDict: { ...pad(handbooks, () => ({})), char_900_alpha: handbook(lang) } }));
    fs.writeFileSync(path.join(excel[client], 'charword_table.json'), JSON.stringify({ charWords: {
      ...pad(lines, i => ({ wordKey: `pad_${i % 100}`, voiceId: `CN_${i}` })),
      ...Object.fromEntries(words(lang).map(w => [w.charWordId, w])),
    } }));
  }
  fs.mkdirSync(path.join(root, 'data', 'operators-6star'), { recursive: true });
  fs.writeFileSync(path.join(root, 'data', 'operators-6star', 'Alpha.json'), JSON.stringify(record()));
  fs.writeFileSync(path.join(root, VOICES), JSON.stringify({ meta: {}, operators: { char_900_alpha: voices() } }));
  return { root, excel };
}

test('the sync writes the file once and leaves the same bytes on a quiet night', () => {
  const { root, excel } = tree();
  const first = syncOfficialOperatorStory(root, excel);
  assert.equal(first.changed, true);
  assert.deepEqual(first.counts.ja, { operators: 1, profiles: 1, basicInfo: 1, physicalExam: 1, files: 3, withFiles: 1, voiceSets: 2, withVoices: 1, voiceLines: 3 });
  const written = JSON.parse(fs.readFileSync(path.join(root, OUTPUT), 'utf8'));
  assert.equal(written.text.ko.char_900_alpha.files['Promotion Record'].title, '승진 기록');
  assert.equal(syncOfficialOperatorStory(root, excel).changed, false);
});

test('a missing or short table, or too few operators paired, fails and keeps yesterday\'s file', () => {
  const short = tree({ handbooks: 10 });
  assert.throws(() => syncOfficialOperatorStory(short.root, short.excel), /EN: \d+ handbooks, fewer than/);
  const few = tree({ lines: 100 });
  assert.throws(() => syncOfficialOperatorStory(few.root, few.excel), /words, fewer than/);
  const missing = tree();
  fs.rmSync(path.join(missing.excel.kr, 'charword_table.json'));
  assert.throws(() => syncOfficialOperatorStory(missing.root, missing.excel), /KR: .*charword_table\.json is missing/);
  // A language whose tables pair nothing: JP's handbook lost the operator.
  const lost = tree();
  fs.writeFileSync(path.join(lost.root, OUTPUT), 'yesterday');
  const hb = path.join(lost.excel.jp, 'handbook_info_table.json');
  const table = JSON.parse(fs.readFileSync(hb, 'utf8'));
  delete table.handbookDict.char_900_alpha;
  fs.writeFileSync(hb, JSON.stringify(table));
  assert.throws(() => syncOfficialOperatorStory(lost.root, lost.excel), /ja: only 0 of 1 operators paired their files/);
  assert.equal(fs.readFileSync(path.join(lost.root, OUTPUT), 'utf8'), 'yesterday');
});
