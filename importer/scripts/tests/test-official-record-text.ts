import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error JavaScript importer is also run directly by the refresh job.
import { operatorText, officialRecordText, syncOfficialRecordText, linksOf, LANGUAGES, OUTPUT } from '../sync/sync-official-record-text.mjs';

/* One operator as the EN client and the JP client carry it, in the tables' own shapes: a skill
   whose text is a blackboard template, a talent, a trait with a placeholder, a potential, a base
   skill and a module with a new trait and an improved talent. */
const character = (lang: 'en' | 'jp') => ({
  name: lang === 'en' ? 'Alpha' : 'アルファ',
  description: lang === 'en' ? 'Heals <@ba.vup>{heal:0%}</> of ATK' : '攻撃力の<@ba.vup>{heal:0%}</>回復',
  trait: { candidates: [{ unlockCondition: { phase: 'PHASE_0' }, requiredPotentialRank: 0, blackboard: [{ key: 'heal', value: 0.5 }], overrideDescripton: null }] },
  skills: [{ skillId: 'skchr_alpha_1' }],
  talents: [
    { candidates: [{ name: lang === 'en' ? 'Tal' : 'タル', description: lang === 'en' ? 'Heal +10%' : '治療+10%', blackboard: [{ key: 'h', value: 0.1 }], unlockCondition: { phase: 'PHASE_0' } }] },
    // A hidden internal talent: no name, no record talent.
    { candidates: [{ name: null, description: null, isHideTalent: true, blackboard: [] }] },
  ],
  potentialRanks: [{ description: lang === 'en' ? 'DP Cost -1' : '配置コスト-1', buff: { attributes: { attributeModifiers: [{ attributeType: 'COST', value: -1 }] } } }],
});
const skill = (lang: 'en' | 'jp', atk = 0.2) => ({
  levels: [1, 2].map(level => ({
    name: lang === 'en' ? 'Strike' : 'ストライク',
    description: lang === 'en' ? 'ATK <@ba.vup>+{atk:0%}</> for {duration} seconds' : '<@ba.vup>{duration}</>秒間、攻撃力<@ba.vup>+{atk:0%}</>',
    blackboard: [{ key: 'atk', value: atk * level }], duration: 10, spData: { initSp: 0, spCost: 10 },
  })),
});
const terms = (lang: 'en' | 'jp') => (lang === 'en' ? {
  'ba.stun': { termId: 'ba.stun', termName: 'Stun', description: 'Unable to move, block, attack, or use skills' },
  'ba.addash': { termId: 'ba.addash', termName: 'Move', description: 'Moves to a position' },
  'ba.dt.erosion': { termId: 'ba.dt.erosion', termName: 'Corrosion', description: 'After Corrosion reaches 1000, DEF -100' },
  'ba.dt.erosion2': { termId: 'ba.dt.erosion2', termName: 'Corrosion - Ally', description: 'Explodes at 1000, dealing <@ba.vup>5000</> Elemental Damage' },
} : {
  'ba.stun': { termId: 'ba.stun', termName: 'スタン', description: '移動、ブロック、攻撃およびスキル発動不可' },
  'ba.addash': { termId: 'ba.addash', termName: '移動', description: '指定位置へ移動する' },
  'ba.dt.erosion': { termId: 'ba.dt.erosion', termName: '侵蝕損傷', description: '侵蝕損傷が1000になると防御力-100' },
  'ba.dt.erosion2': { termId: 'ba.dt.erosion2', termName: '侵蝕損傷・味方', description: '1000蓄積すると爆発し、<@ba.vup>5000</>の元素ダメージ' },
});
const tables = (lang: 'en' | 'jp') => ({
  terms: terms(lang) as Record<string, { termId: string; termName: string; description: string }>,
  characters: { char_900_alpha: character(lang) },
  skills: { skchr_alpha_1: skill(lang) },
  building: { buffs: { manu_alpha: { buffName: lang === 'en' ? 'Craft' : '加工', description: lang === 'en' ? 'Productivity<@cc.vup>+10%</>' : '製造効率<@cc.vup>+10%</>', roomType: 'MANUFACTURE' } } },
  equip: {
    equipDict: { uniequip_002_alpha: { uniEquipId: 'uniequip_002_alpha', uniEquipName: lang === 'en' ? 'Med Kit' : '救急箱', typeName1: 'PHY', typeName2: 'X', type: 'ADVANCED', missionList: ['m1'], itemCost: {} } },
    missionList: { m1: { desc: lang === 'en' ? 'Clear 1-7' : '1-7をクリア' } },
    charEquip: { char_900_alpha: ['uniequip_002_alpha'] },
  },
  battle: {
    uniequip_002_alpha: { phases: [
      { attributeBlackboard: [{ key: 'atk', value: 37 }], parts: [{ overrideTraitDataBundle: { candidates: [{ additionalDescription: lang === 'en' ? 'SP +{sp}/s' : 'SP+{sp}/秒', blackboard: [{ key: 'sp', value: 0.25 }] }] } }] },
      { attributeBlackboard: [{ key: 'atk', value: 47 }], parts: [{ addOrOverrideTalentDataBundle: { candidates: [{ name: lang === 'en' ? 'Tal' : 'タル', upgradeDescription: lang === 'en' ? 'Heal +{h:0%}' : '治療+{h:0%}', blackboard: [{ key: 'h', value: 0.15 }] }] } }] },
    ] },
  },
});
/* The record as sync-operator-english.mjs wrote it from the EN tables. */
const record = () => ({
  name: 'Alpha', internalName: 'char_900_alpha',
  trait: 'Heals 50% of ATK',
  skills: { skillList: [{ name: 'Strike', levels: [{ description: 'ATK +20% for 10 seconds' }, { description: 'ATK +40% for 10 seconds' }] }] },
  talents: [{ name: 'Tal', rows: [{ stage: 'Base', potential: null, description: 'Heal +10%' }] }],
  potential: { levels: [{ level: 2, benefit: 'DP Cost -1' }] },
  baseSkills: [{ name: 'Craft', buffId: 'manu_alpha', description: 'Productivity +10%' }],
  modules: [{ type: 'Upgrade', moduleId: 'uniequip_002_alpha', name: 'PHY-X: Med Kit', mission: { requirement1: 'Clear 1-7', requirement2: '' },
    stages: [{ stage: 'Stage 1', effectText: 'SP +0.25/s' }, { stage: 'Stage 2', effectText: 'Heal +15%' }] }],
});

test('every kind pairs by game id and gives the client\'s own words', () => {
  const text = operatorText(record(), tables('en'), tables('jp'));
  assert.deepEqual(text.skills, [{ name: 'ストライク', levels: ['10秒間、攻撃力+20%', '10秒間、攻撃力+40%'] }]);
  assert.deepEqual(text.talents, [{ name: 'タル', rows: ['治療+10%'] }]);
  assert.equal(text.trait, '攻撃力の50%回復');
  assert.deepEqual(text.potentials, ['配置コスト-1']);
  assert.deepEqual(text.baseSkills, { manu_alpha: { name: '加工', description: '製造効率+10%' } });
  assert.deepEqual(text.modules.uniequip_002_alpha, {
    name: 'PHY-X: 救急箱',
    missions: ['1-7をクリア'],
    stages: [
      { effects: [{ kind: 'newTrait', text: 'SP+0.25/秒' }] },
      // The label is a kind and the client's talent name: the site words "improved".
      { effects: [{ kind: 'talentImproved', name: 'タル', text: '治療+15%' }] },
    ],
  });
});

test('a keyword the game links is kept by position, with the client\'s explanation', () => {
  const [en, jp] = [tables('en'), tables('jp')];
  en.characters.char_900_alpha.talents[0].candidates[0].description = '<$ba.stun>Stuns</> the target; <$ba.dt.erosion2>Corrosion</> +10%';
  // 移動 is written plainly first (movement speed) and linked second: only the link is kept.
  jp.characters.char_900_alpha.talents[0].candidates[0].description = '移動速度低下、<$ba.addash>移動</>して<$ba.stun>スタン</>、<$ba.dt.erosion2><@ba.vup>侵蝕損傷</></>+10%';
  const edited = record();
  edited.talents[0].rows[0].description = 'Stuns the target; Corrosion +10%';
  const file = officialRecordText([edited], en, { ja: jp, ko: jp, 'zh-CN': jp });
  const alpha = file.text.ja.Alpha;
  const row = '移動速度低下、移動してスタン、侵蝕損傷+10%';
  assert.equal(alpha.talents[0].rows[0], row, 'the text itself stays plain');
  assert.deepEqual(alpha.links, { 'talents/0/rows/0': '7:2:ba.addash 11:3:ba.stun 15:4:ba.dt.erosion' });
  assert.equal(row.slice(7, 9), '移動');
  // The two variants are one term, named as the client names the base one.
  assert.deepEqual(alpha.terms['ba.dt.erosion'], { name: '侵蝕損傷', description: '侵蝕損傷が1000になると防御力-100', enemies: '1000蓄積すると爆発し、5000の元素ダメージ' });
  assert.deepEqual(alpha.terms['ba.stun'], { name: 'スタン', description: '移動、ブロック、攻撃およびスキル発動不可' });
  // Text with no link carries none.
  assert.equal(Object.keys(alpha.links).length, 1);
});

test('a word coloured as a keyword is a link only where it is exactly one term\'s name', () => {
  const [en, jp] = [tables('en'), tables('jp')];
  // スタン is a term's name; 治療 is not, so it stays plain.
  jp.characters.char_900_alpha.talents[0].candidates[0].description = '<@ba.kw>スタン</>と<@ba.kw>治療</>+10%';
  const file = officialRecordText([record()], en, { ja: jp, ko: jp, 'zh-CN': jp });
  assert.equal(file.text.ja.Alpha.talents[0].rows[0], 'スタンと治療+10%');
  assert.deepEqual(file.text.ja.Alpha.links, { 'talents/0/rows/0': '0:3:ba.stun' });
  assert.deepEqual(Object.keys(file.text.ja.Alpha.terms), ['ba.stun']);
});

test('a link is read only where the marked text is the plain text', () => {
  assert.deepEqual(linksOf('a\uE000ba.stun\uE001Stun\uE002 b'), { plain: 'aStun b', links: [[1, 4, 'ba.stun']] });
  assert.equal(linksOf('no links'), null);
  assert.equal(linksOf('a\uE000broken'), null);
  // A term with no client entry is not linked.
  const [en, jp] = [tables('en'), tables('jp')];
  jp.characters.char_900_alpha.talents[0].candidates[0].description = '<$ba.unknown>治療</>+10%';
  const file = officialRecordText([record()], en, { ja: jp, ko: jp, 'zh-CN': jp });
  assert.equal(file.text.ja.Alpha.talents[0].rows[0], '治療+10%');
  assert.equal(file.text.ja.Alpha.links, undefined);
});

test('a record whose English was edited by hand keeps its English there', () => {
  const edited = record();
  edited.skills.skillList[0].levels[1].description = 'ATK +40% for 10 seconds (rounded)';
  edited.talents[0].rows[0].description = 'Heals a little';
  edited.trait = 'Heals';
  edited.baseSkills[0].description = 'Works faster';
  edited.modules[0].stages[1].effectText = 'Heals more';
  const text = operatorText(edited, tables('en'), tables('jp'));
  // A kind with nothing left to write is left out, as in the file.
  assert.equal(text.skills, undefined);
  assert.equal(text.talents, undefined);
  assert.equal(text.trait, undefined);
  assert.equal(text.baseSkills, undefined);
  assert.equal(text.modules.uniequip_002_alpha.stages[1], null);
  // What still matches the tables is still written.
  assert.deepEqual(text.potentials, ['配置コスト-1']);
  assert.equal(text.modules.uniequip_002_alpha.stages[0].effects[0].kind, 'newTrait');
});

test('a client whose numbers differ from Global\'s keeps English for that item', () => {
  const jp = tables('jp');
  jp.skills.skchr_alpha_1 = skill('jp', 0.25);
  jp.characters.char_900_alpha.talents[0].candidates[0].blackboard = [{ key: 'h', value: 0.12 }];
  jp.characters.char_900_alpha.trait.candidates[0].blackboard = [{ key: 'heal', value: 0.6 }];
  const text = operatorText(record(), tables('en'), jp);
  assert.equal(text.skills, undefined);
  assert.equal(text.talents, undefined);
  assert.equal(text.trait, undefined);
  assert.deepEqual(text.potentials, ['配置コスト-1']);
});

test('an operator a client does not have, or the site cannot join, gets no text', () => {
  const jp = tables('jp');
  delete (jp.characters as Record<string, unknown>).char_900_alpha;
  assert.equal(operatorText(record(), tables('en'), jp), null);
  assert.equal(operatorText({ ...record(), internalName: undefined }, tables('en'), tables('jp')), null);
  // A CN-only operator: no EN row to check the record against, so nothing is claimed.
  assert.equal(operatorText({ ...record(), internalName: 'char_999_cnonly' }, tables('en'), tables('jp')), null);
});

test('the file is one block per language, sorted, with no time in it', () => {
  const file = officialRecordText([record()], tables('en'), { ja: tables('jp'), ko: tables('jp'), 'zh-CN': tables('jp') });
  assert.deepEqual(Object.keys(file.text), Object.keys(LANGUAGES));
  assert.equal(file.text.ja.Alpha.id, 'char_900_alpha');
  assert.doesNotMatch(JSON.stringify(file), /20\d\d-\d\d-\d\d/);
});

/* The sync on disk: tables too small to be real, or a join that found too few operators, fail
   the stage and leave yesterday's file. */
function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'official-record-text-'));
  const excel: Record<string, string> = {};
  for (const client of ['en', 'jp', 'kr', 'cn']) {
    excel[client] = path.join(root, 'excel', client);
    fs.mkdirSync(excel[client], { recursive: true });
    const lang = client === 'en' ? 'en' : 'jp';
    const t = tables(lang);
    // Padded past the fewest rows a real table has.
    const pad = (base: Record<string, unknown>, n: number, row: unknown) => ({ ...Object.fromEntries(Array.from({ length: n }, (_, i) => [`pad_${i}`, row])), ...base });
    fs.writeFileSync(path.join(excel[client], 'character_table.json'), JSON.stringify(pad(t.characters, 700, { name: 'x' })));
    fs.writeFileSync(path.join(excel[client], 'char_patch_table.json'), JSON.stringify({ patchChars: {} }));
    fs.writeFileSync(path.join(excel[client], 'skill_table.json'), JSON.stringify(pad(t.skills, 1600, { levels: [] })));
    fs.writeFileSync(path.join(excel[client], 'building_data.json'), JSON.stringify({ buffs: pad(t.building.buffs, 700, {}) }));
    fs.writeFileSync(path.join(excel[client], 'uniequip_table.json'), JSON.stringify({ ...t.equip, equipDict: pad(t.equip.equipDict, 400, {}) }));
    fs.writeFileSync(path.join(excel[client], 'battle_equip_table.json'), JSON.stringify(t.battle));
    fs.writeFileSync(path.join(excel[client], 'gamedata_const.json'), JSON.stringify({ termDescriptionDict: t.terms }));
  }
  fs.mkdirSync(path.join(root, 'data', 'operators-6star'), { recursive: true });
  fs.writeFileSync(path.join(root, 'data', 'operators-6star', 'Alpha.json'), JSON.stringify(record()));
  return { root, excel };
}

test('the sync writes the file, the same bytes on a second run', () => {
  const { root, excel } = tree();
  try {
    const first = syncOfficialRecordText(root, excel);
    assert.equal(first.changed, true);
    assert.equal(first.counts.ja.skills, 1);
    const written = JSON.parse(fs.readFileSync(path.join(root, OUTPUT), 'utf8'));
    assert.equal(written.text['zh-CN'].Alpha.trait, '攻撃力の50%回復');
    assert.equal(syncOfficialRecordText(root, excel).changed, false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a short table or a join that pairs too few operators fails and keeps yesterday\'s file', () => {
  const { root, excel } = tree();
  try {
    syncOfficialRecordText(root, excel);
    const before = fs.readFileSync(path.join(root, OUTPUT), 'utf8');
    fs.writeFileSync(path.join(excel.kr, 'skill_table.json'), '{}');
    assert.throws(() => syncOfficialRecordText(root, excel), /KR: 0 skills, fewer than the 1500/);
    assert.equal(fs.readFileSync(path.join(root, OUTPUT), 'utf8'), before);
    fs.writeFileSync(path.join(excel.kr, 'skill_table.json'), fs.readFileSync(path.join(excel.jp, 'skill_table.json')));
    // The wrong character table: full-sized, none of the site's ids.
    const stray = JSON.parse(fs.readFileSync(path.join(excel.jp, 'character_table.json'), 'utf8'));
    delete stray.char_900_alpha;
    fs.writeFileSync(path.join(excel.jp, 'character_table.json'), JSON.stringify(stray));
    assert.throws(() => syncOfficialRecordText(root, excel), /ja: only 0 of 1 operators paired/);
    assert.equal(fs.readFileSync(path.join(root, OUTPUT), 'utf8'), before);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('the nightly import runs the stage after the English refresh and official-names', () => {
  const run = fs.readFileSync('scripts/content/run-imports.sh', 'utf8');
  const stage = run.match(/^stage official-record-text (.*)$/m)?.[1] ?? '';
  assert.match(stage, /--needs upstream-cn,upstream-en,operator-english /);
  assert.match(stage, /-- node scripts\/sync\/sync-official-record-text\.mjs$/);
  assert.ok(run.indexOf('stage official-record-text ') > run.indexOf('stage operator-english '), 'after the English refresh, whose records it pairs with');
  assert.ok(run.indexOf('stage official-record-text ') > run.indexOf('stage official-names '), 'after official-names, whose JP and KR checkout it reuses');
});

test('summon names join by token id and descriptions require matching Global source and stats', () => {
  const [en, jp] = [tables('en'), tables('jp')];
  const tokenId = 'token_001_alpha';
  const stats = { maxHp: 100, atk: 20, def: 10, magicResistance: 0, cost: 5, blockCnt: 1, baseAttackTime: 1, respawnTime: 10 };
  const defaultPhase = { maxLevel: 1, attributesKeyFrames: [{ level: 1, data: stats }] };
  const owner = 'char_900_alpha';
  const addToken = (table: ReturnType<typeof tables>, shown: boolean, name: string, description: string, phase = defaultPhase) => ({
    ...table,
    characters: {
      [owner]: { ...table.characters[owner], displayTokenDict: { [tokenId]: shown } },
      [tokenId]: { name, description, phases: [phase] },
      unrelated: { name, description, phases: [phase] },
    },
  });
  const global = addToken(en, true, 'Token', 'Blocks one enemy');
  const client = addToken(jp, true, 'トークン', '敵を1体までブロック');
  const summon = { id: tokenId, name: 'Token', description: 'Blocks one enemy', phases: [{ maxLevel: 1, frames: [{ level: 1, stats }] }] };
  assert.deepEqual(operatorText(record(), global, client, [summon]).summons, { [tokenId]: { name: 'トークン', description: '敵を1体までブロック' } });
  assert.equal(operatorText(record(), global, client, [{ ...summon, id: 'unrelated' }]).summons, undefined);
  assert.deepEqual(operatorText(record(), global, client, [{ ...summon, description: 'Hand-edited source' }]).summons, { [tokenId]: { name: 'トークン' } });
  const changedStats = addToken(jp, true, 'トークン', '敵を2体までブロック', { ...defaultPhase, attributesKeyFrames: [{ level: 1, data: { ...stats, blockCnt: 2 } }] });
  assert.deepEqual(operatorText(record(), global, changedStats, [summon]).summons, { [tokenId]: { name: 'トークン' } });
  assert.deepEqual(operatorText(record(), addToken(en, true, 'Token', 'Blocks one enemy', changedStats.characters[tokenId].phases[0]), client, [summon]).summons, { [tokenId]: { name: 'トークン' } });
  assert.equal(operatorText(record(), addToken(en, false, 'Token', 'Blocks one enemy'), client, [summon]).summons, undefined);
  assert.equal(operatorText(record(), global, addToken(jp, false, 'トークン', '敵を1体までブロック'), [summon]).summons, undefined);
});
