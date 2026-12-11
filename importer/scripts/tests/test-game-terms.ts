import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error JavaScript importer is also run directly by the refresh job.
import { agreement, clientTerms, englishPattern, gameTerms, plain, LANGUAGES } from '../sync/sync-game-terms.mjs';
// @ts-expect-error JavaScript importer is also run directly by the refresh job.
import { syncGameTerms, OUTPUT, CONFIG } from '../sync/sync-game-terms.mjs';

/* Tables shaped as the four clients carry them (2026-12-08), cut to what the stage reads: a
   status term and its one-side variant, an event-only term, two recruitment tags and a
   non-recruitment one, a currency item, and skills whose texts use "Arts damage" (the
   official forms, checked: 術ダメージ, 마법 대미지, 法术伤害). */
function client(language: 'en' | 'jp' | 'kr' | 'cn') {
  const term = { en: ['Stun', 'Necrosis Damage - Player', 'Psychokinesis'], jp: ['スタン', '壊死損傷・味方', '念力'], kr: ['기절', '쇠약 손상 (아군)', '염력'], cn: ['晕眩', '凋亡损伤·我方', '念力'] }[language];
  const arts = { en: 'Deals <@ba.vup>{atk:0%}</> Arts damage', jp: '攻撃力の<@ba.vup>{atk:0%}</>の術ダメージを与える', kr: '공격력의 <@ba.vup>{atk:0%}</>에 해당하는 마법 대미지', cn: '造成相当于攻击力<@ba.vup>{atk:0%}</>的法术伤害' }[language];
  const other = { en: 'ATK +10%', jp: '攻撃力+10%', kr: '공격력 +10%', cn: '攻击力+10%' }[language];
  const skills: Record<string, { levels: { description: string }[] }> = {};
  for (let at = 0; at < 4; at += 1) skills[`skchr_arts_${at}`] = { levels: [{ description: arts }, { description: arts }] };
  skills.skchr_atk = { levels: [{ description: other }] };
  return {
    constants: { termDescriptionDict: {
      'ba.stun': { termName: term[0], description: language === 'en' ? 'Unable to move, block, attack, or use <@ba.kw>skills</>' : 'x' },
      'ba.dt.apoptosis2': { termName: term[1], description: '' },
      'cc.bd_A_1': { termName: term[2], description: '' },
      ...(language === 'en' ? {} : { 'ba.newer': { termName: 'only-not-en', description: '' } }),
    } },
    gacha: { gachaTags: [{ tagId: 9, tagName: { en: 'Melee', jp: '近距離', kr: '근거리', cn: '近战位' }[language] }, { tagId: 11, tagName: { en: 'Top Operator', jp: '上級エリート', kr: '고급 특별 채용', cn: '高级资深干员' }[language] }, { tagId: 1012, tagName: 'Male' }] },
    items: { items: { 4003: { name: { en: 'Orundum', jp: '合成玉', kr: '합성옥', cn: '合成玉' }[language] } } },
    skills,
    characters: {},
  };
}
const english = clientTerms(client('en'));
const clients = { ja: clientTerms(client('jp')), ko: clientTerms(client('kr')), 'zh-CN': clientTerms(client('cn')) };
const config = (terms: object[]) => ({ minimumAgreement: 0.6, minimumTexts: 5, terms });
const ARTS = { id: 'arts-damage', en: 'Arts damage', kind: 'damage', note: 'Damage from Originium Arts.', forms: { ja: '術ダメージ', ko: '마법 대미지', 'zh-CN': '法术伤害' } };

test('a game text loses its markup and placeholders before it is compared', () => {
  assert.equal(plain('Deals <@ba.vup>{atk:0%}</> Arts damage, <$ba.stun>Stun</>s'), 'Deals Arts damage, Stuns');
  assert.equal(english.texts.size, 9, 'four skills of two levels and one of one');
});

test('status terms and recruitment tags are joined on the game\'s ids, with no one-side variants, event terms or ids EN lacks', () => {
  const { terms } = gameTerms(config([]), english, clients);
  assert.deepEqual(Object.keys(terms), ['ba.stun', 'tag.11', 'tag.9']);
  assert.deepEqual(terms['ba.stun'], { en: 'Stun', kind: 'status', source: 'term-table', note: 'Unable to move, block, attack, or use skills', ja: 'スタン', ko: '기절', 'zh-CN': '晕眩' });
  assert.equal(terms['tag.11'].ja, '上級エリート');
  assert.deepEqual(LANGUAGES, { ja: 'jp', ko: 'kr', 'zh-CN': 'cn' });
});

test('a curated form is checked against the client\'s own texts, matched by id', () => {
  const { terms } = gameTerms(config([ARTS]), english, clients);
  assert.deepEqual(terms['arts-damage'].agreement, { ja: 1, ko: 1, 'zh-CN': 1 });
  assert.equal(terms['arts-damage'].ko, '마법 대미지');
  // A form the client does not write fails the stage: "Kunst" is no client's Arts.
  assert.throws(() => gameTerms(config([{ ...ARTS, forms: { ...ARTS.forms, ko: '아츠 대미지' } }]), english, clients), /arts-damage \(ko\): "아츠 대미지" is in 0% of 8 texts/);
  // So does a term too rare in the texts to check.
  assert.throws(() => gameTerms(config([{ ...ARTS, id: 'x', en: 'Sanity', forms: { ja: '理性' } }]), english, clients), /x \(ja\): only 0 texts use "Sanity"/);
});

test('alternatives count for the check, and the glossary keeps the first', () => {
  const half = { ...ARTS, forms: { ja: ['術ダメ', '術ダメージ'] } };
  const { terms } = gameTerms(config([half]), english, clients);
  assert.equal(terms['arts-damage'].ja, '術ダメ');
  assert.deepEqual(terms['arts-damage'].also, { ja: ['術ダメージ'] });
  assert.deepEqual(agreement(english, clients.ja, ARTS, ['無い']), { texts: 8, share: 0 });
});

test('a term with more senses than the client\'s word is checked on its evidence alone, and every text there must agree', () => {
  // Mission texts as the clients carry them (2026-12-11): "Trust to N%" is 信頼度 in JP, but
  // where EN says "increase their Trust" JP says "high five" (ハイタッチ).
  const missions = (language: 'en' | 'jp') => {
    const rows: Record<string, { description: string }> = {};
    for (let at = 0; at < 6; at += 1) rows[`trust_${at}`] = { description: language === 'en' ? `Increase any Operator's Trust to ${10 * (at + 1)}%` : `オペレーター1名の信頼度を${10 * (at + 1)}%にする` };
    for (let at = 0; at < 20; at += 1) rows[`touch_${at}`] = { description: language === 'en' ? 'Interact with Operators in the Base and increase their Trust 1 time(s)' : '基地でオペレーターと1回ハイタッチ' };
    return { missions: rows };
  };
  const en = clientTerms({ ...client('en'), missions: missions('en') });
  const ja = { ...clients, ja: clientTerms({ ...client('jp'), missions: missions('jp') }) };
  assert.equal(en.texts.get('mission:trust_0'), "Increase any Operator's Trust to 10%", 'mission texts are read');
  const trust = { id: 'trust', en: 'Trust', kind: 'game', note: 'n', forms: { ja: '信頼度' } };
  // On every text that says "Trust", the form is in 6 of 26: under the share.
  assert.throws(() => gameTerms(config([trust]), en, ja), /trust \(ja\): "信頼度" is in 23% of 26 texts/);
  const evident = { ...trust, evidence: { match: '\\bTrust (?:to|by) \\d', minimumTexts: 5 } };
  assert.deepEqual(gameTerms(config([evident]), en, ja).terms.trust.agreement, { ja: 1 });
  // On its evidence one text without the form fails it, and so do too few texts.
  const oneOff = { ...ja, ja: { ...ja.ja, texts: new Map([...ja.ja.texts, ['mission:trust_0', 'オペレーター1名を10%にする']]) } };
  assert.throws(() => gameTerms(config([evident]), en, oneOff), /trust \(ja\): "信頼度" is in 83% of 6 texts, under 100%/);
  assert.throws(() => gameTerms(config([{ ...evident, evidence: { match: '\\bTrust to 1\\d', minimumTexts: 5 } }]), en, ja), /only 1 texts use/);
  assert.throws(() => gameTerms(config([{ ...evident, evidence: { match: 'x', minimumTexts: 2 } }]), en, ja), /evidence needs a match pattern and minimumTexts of 5 or more/);
});

test('a currency takes each client\'s item name, and the EN name must be the term', () => {
  const orundum = { id: 'orundum', en: 'Orundum', kind: 'currency', note: 'n', item: '4003' };
  assert.deepEqual(gameTerms(config([orundum]), english, clients).terms.orundum, { en: 'Orundum', kind: 'currency', source: 'item', note: 'n', ja: '合成玉', ko: '합성옥', 'zh-CN': '合成玉' });
  assert.throws(() => gameTerms(config([{ ...orundum, en: 'Orundums' }]), english, clients), /item 4003 is "Orundum" in EN/);
});

test('a term with two senses matches only its own', () => {
  const promotion = englishPattern({ en: 'Elite', match: '\\belite\\s*[0-2]\\b|\\bE[0-2]\\b' });
  const enemy = englishPattern({ en: 'Elite', match: '\\belite(?=\\s+(?:or|and)\\s+leader|\\s+enem)' });
  assert.ok(promotion.test('Unlocks at Elite 2') && !promotion.test('Elite or Leader enemies'));
  assert.ok(enemy.test('Elite or Leader enemies') && !enemy.test('Unlocks at Elite 2'));
  assert.ok(englishPattern({ en: 'Block' }).test('Block +1') && !englishPattern({ en: 'Block' }).test('blocked enemies'));
  assert.ok(englishPattern({ en: 'Operator' }).test('allied Operators') && englishPattern({ en: 'DP' }).test('gain 3 DP'));
  assert.ok(!englishPattern({ en: 'DP' }).test('DPS Calculator') && !englishPattern({ en: 'DP' }).test('dp'), 'an abbreviation in capitals, no plural');
});

test('the stage writes the same bytes twice, and a short table fails it', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'game-terms-'));
  try {
    fs.mkdirSync(path.join(root, 'data'));
    fs.mkdirSync(path.join(root, 'config'));
    fs.writeFileSync(path.join(root, CONFIG), JSON.stringify(config([ARTS])));
    const excel: Record<string, string> = {};
    for (const region of ['en', 'jp', 'kr', 'cn'] as const) {
      const dir = path.join(root, region);
      fs.mkdirSync(dir);
      const tables = client(region);
      // A real table's size, so the floors pass: padded with ids no term uses.
      for (let at = 0; at < 70; at += 1) (tables.constants.termDescriptionDict as Record<string, object>)[`ba.pad${'abcdefghij'[at % 10]}${'abcdefghij'[Math.floor(at / 10)]}`] = { termName: `p${at}`, description: '' };
      for (let at = 0; at < 30; at += 1) tables.gacha.gachaTags.push({ tagId: 100 + at, tagName: `t${at}` });
      for (let at = 0; at < 5100; at += 1) tables.skills[`pad_${at}`] = { levels: [{ description: `pad ${at}` }] };
      fs.writeFileSync(path.join(dir, 'gamedata_const.json'), JSON.stringify(tables.constants));
      fs.writeFileSync(path.join(dir, 'gacha_table.json'), JSON.stringify(tables.gacha));
      fs.writeFileSync(path.join(dir, 'item_table.json'), JSON.stringify(tables.items));
      fs.writeFileSync(path.join(dir, 'skill_table.json'), JSON.stringify(tables.skills));
      fs.writeFileSync(path.join(dir, 'character_table.json'), JSON.stringify(tables.characters));
      fs.writeFileSync(path.join(dir, 'mission_table.json'), JSON.stringify({ missions: {} }));
      excel[region] = dir;
    }
    const first = syncGameTerms(root, excel);
    assert.equal(first.changed, true);
    assert.equal(syncGameTerms(root, excel).changed, false);
    const written = JSON.parse(fs.readFileSync(path.join(root, OUTPUT), 'utf8'));
    assert.equal(written.terms['arts-damage']['zh-CN'], '法术伤害');
    fs.writeFileSync(path.join(excel.kr, 'gacha_table.json'), JSON.stringify({ gachaTags: [] }));
    assert.throws(() => syncGameTerms(root, excel), /KR: 0 tags, fewer than the 25/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
