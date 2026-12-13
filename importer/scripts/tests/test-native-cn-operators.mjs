import test from 'node:test';
import assert from 'node:assert/strict';
import { characterTables, nativeReview, skillReceipt, unkeyedReceipt } from '../sync/native-cn-operators.mjs';
import { markedTables, nativeOperatorText, officialRecordText, operatorLinks } from '../sync/sync-official-record-text.mjs';
import { clientTables as storyTables, officialOperatorStory } from '../sync/sync-official-operator-story.mjs';

const id = 'char_1015_aglna2';
const term = 'ba.dt.rampage';
const clients = cn => ({ ja: cn, ko: cn, 'zh-CN': cn });
const noEnglish = { characters: {}, handbooks: {}, words: new Map() };
const slot = { skillId: 'skchr_aglna2_1' };

function fixture() {
  const skill = {
    ...slot,
    levels: [1, 2].map(n => ({
      name: '技能', description: '🧪{atk:0%}\\n<$ba.dt.rampage2>狂躁损伤</>', skillType: 'MANUAL', duration: 10,
      spData: { spType: 'INCREASE_WITH_TIME', initSp: 5, spCost: 12 },
      blackboard: [{ key: 'atk', value: 0.2 * n }, { key: 'unprinted', value: 4 }],
    })),
  };
  const source = {
    name: 'Reviewed', activationType: 'Manual', recoveryType: 'Auto Recovery',
    levels: [1, 2].map(n => ({ level: n, mastery: null, initialSp: 5, spCost: 12, duration: 10, description: `ATK ${20 * n}%` })),
  };
  const record = {
    name: 'Fixture', internalName: id, sourceRegion: 'CN', skills: { skillList: [source] }, trait: 'Block 1',
    talents: [{ name: 'Ability', rows: [{ stage: 'Base', potential: null, description: 'ATK +10%' }] }],
    potential: { levels: [{ level: 2, benefit: 'DP Cost -1' }] },
    baseSkills: [{ buffId: 'buff', slot: 0, phase: 0, level: 1 }],
  };
  const character = {
    isNotObtainable: false, description: '阻挡1人', skills: [{ ...slot }],
    talents: [{ candidates: [{ name: '天赋', description: '攻击力+10%', unlockCondition: { phase: 'PHASE_0' } }] }],
    potentialRanks: [{ description: '部署费用-1' }],
  };
  const client = {
    characters: { [id]: character }, skills: { [skill.skillId]: skill }, equip: {}, battle: {},
    building: { chars: { [id]: { buffChar: [{ buffData: [{ buffId: 'buff', cond: { phase: 'PHASE_0', level: 1 } }] }] } },
      buffs: { buff: { buffId: 'buff', buffName: '生产', description: '生产力+15%' } } },
    terms: { [term]: { termName: '狂躁损伤', description: '我方+50，100至600' },
      [term + '2']: { termName: '狂躁损伤', description: '敌方+20，最多2110' } },
  };
  const receipt = { skills: [{ id: slot.skillId, sha256: skillReceipt(source, skill) }], unkeyed: unkeyedReceipt(record, client) };
  return { record, character, source, skill, client, receipt, render: marked => nativeOperatorText(record, receipt, client, marked) };
}

test('a reviewed CN id with an obtainable character can only reach zh-CN, never via an EN or patch collision', () => {
  const { record, client, character } = fixture();
  const get = en => officialRecordText([record], en, clients(client)).text;
  const text = get(noEnglish);
  assert.deepEqual(text.ja, {});
  assert.deepEqual(text.ko, {});
  assert.equal(text['zh-CN'].Fixture.baseSkills.buff.name, '生产');
  assert.equal(nativeReview({ ...record, sourceRegion: 'Global' }, 'zh-CN', noEnglish, client), null);
  assert.equal(nativeReview({ ...record, internalName: 'char_999_fake' }, 'zh-CN', noEnglish, client), null);
  assert.deepEqual(get({ characters: { [id]: character } })['zh-CN'], {});
  const patch = characterTables(name => name === 'char_patch_table.json' ? { patchChars: { [id]: character } } : {});
  assert.deepEqual(get({ characters: patch })['zh-CN'], {});
  assert.throws(() => characterTables(() => ({}), 'EN'), /patch/);
  character.isNotObtainable = true;
  assert.deepEqual(get(noEnglish)['zh-CN'], {});
});

test('reviewed slots bind source, ordered ranks, SP, duration, hidden values and text before interpolation', () => {
  const { render } = fixture();
  assert.deepEqual(render().skills[0].levels, ['🧪20%\n狂躁损伤', '🧪40%\n狂躁损伤']);
  for (const alter of [
    x => { x.character.skills[0].skillId = 'another_slot'; },
    x => x.source.levels.reverse(),
    x => { x.source.levels[0].description = 'DEF 20%'; },
    x => { x.source.levels[0].initialSp++; },
    x => { x.skill.levels[0].spData.spCost++; },
    x => { x.skill.levels[0].duration++; },
    x => { x.skill.levels[0].blackboard[1].value++; },
    x => { x.skill.levels[0].description = '{unresolved}'; },
  ]) {
    const x = fixture();
    alter(x);
    assert.equal(x.render().skills, undefined);
  }
  const x = fixture();
  x.skill.levels[0].description = '{unresolved}';
  x.receipt.skills[0].sha256 = skillReceipt(x.source, x.skill);
  assert.throws(() => x.render(), /missing unresolved/);
});

test('a CN-only variant resolves to a single term with both explanations and UTF-16 positions after newline normalization', () => {
  const { client, render } = fixture();
  const out = operatorLinks(render(), render(markedTables(client)), client, {}, { [term]: term + '2' });
  assert.equal(out.links['skills/0/levels/0'], '6:4:ba.dt.rampage');
  assert.deepEqual(out.terms[term], { name: '狂躁损伤', description: '我方+50，100至600', enemies: '敌方+20，最多2110' });
  assert.equal(out.terms[term + '2'], undefined);
});

test('talent promotions, potential slots, base buff owners and duplicate unlocks fail closed', () => {
  const x = fixture();
  assert.equal(x.render().talents[0].rows[0], '攻击力+10%');
  assert.deepEqual(x.render().potentials, ['部署费用-1']);
  x.record.talents[0].rows[0].stage = 'Elite 1';
  x.record.potential.levels[0].level = 3;
  x.receipt.unkeyed = unkeyedReceipt(x.record, x.client);
  assert.equal(x.render().talents, undefined);
  assert.equal(x.render().potentials, undefined);
  const entries = x.client.building.chars[id].buffChar[0].buffData;
  entries.push(entries[0]);
  assert.equal(x.render().baseSkills, undefined);
  entries.pop();
  x.record.baseSkills[0].level = 30;
  assert.equal(x.render().baseSkills, undefined);
});

function archive() {
  const record = {
    name: 'Fixture', internalName: id, sourceRegion: 'CN', review: { official: 'Profile' },
    basicInfo: { Gender: 'Female' }, physicalExam: { Mobility: 'Normal' },
    files: [{ section: 'Clinical Analysis', unlock: 'Unlocked at 25 trust', description: 'Exam' }],
  };
  const group = (storyTitle, storyText, unLockType = 'DIRECT', unLockParam = '') =>
    ({ storyTitle, stories: [{ storyText, unLockType, unLockParam }] });
  const groups = [group('基础档案', '【代号】甲\n【性别】女'), group('综合体检测试', '【战场机动】标准'),
    group('客观履历', '履历'), group('临床诊断分析', '分析', 'FAVOR', '25'), group('加密报告', '隐藏')];
  const word = { charWordId: id + '_CN_001', wordKey: id, charId: id, voiceId: 'CN_001', voiceTitle: '问候', voiceText: '你好，{@nickname}。' };
  const lines = [{ id: 'CN_001', status: 'current', title: 'Call', text: word.voiceText }];
  const words = { [word.charWordId]: word };
  const render = (en = noEnglish) => {
    const tables = storyTables(file => file === 'charword_table.json' ? { charWords: words } :
      { handbookDict: { [id]: { charID: id, storyTextAudio: groups } } });
    const client = { ...tables, characters: { [id]: { isNotObtainable: false } } };
    return officialOperatorStory([record], { [id]: { textLocale: 'zh-CN', lines } }, en, clients(client)).text;
  };
  return { groups, word, words, lines, render };
}

test('a native handbook uses unique sections, matching unlocks and whole info blocks only', () => {
  const x = archive();
  const text = x.render();
  assert.deepEqual(text.ja, {});
  assert.deepEqual(text.ko, {});
  const mine = text['zh-CN'][id];
  assert.equal(mine.profile, '履历');
  assert.deepEqual(mine.basicInfo, [['性别', '女']]);
  assert.deepEqual(mine.physicalExam, [['战场机动', '标准']]);
  assert.deepEqual(mine.files, { 'Clinical Analysis': { title: '临床诊断分析', text: '分析' } });
  assert.deepEqual(x.render({ ...noEnglish, characters: { [id]: {} } })['zh-CN'], {});
  assert.deepEqual(x.render({ ...noEnglish, handbooks: { [id]: {} } })['zh-CN'], {});
  x.groups[3].stories[0].unLockType = 'DIRECT';
  x.groups[1].stories[0].storyText += '\n【补测记录】其他';
  x.groups.push(x.groups[2]);
  const changed = x.render()['zh-CN'][id];
  assert.equal(changed.files, undefined);
  assert.equal(changed.physicalExam, undefined);
  assert.equal(changed.profile, undefined);
});

test('voice titles require the exact CN owner, set, unique current ids and transcripts', () => {
  const x = archive();
  x.lines.push({ id: 'CN_999', status: 'unused', title: 'Unused', text: 'Unused' });
  assert.deepEqual(x.render()['zh-CN'][id].voices[id], { CN_001: { title: '问候', text: '你好，{@nickname}。' } });
  for (const alter of [
    x => { x.words.duplicate = { ...x.word }; },
    x => { x.word.charId = 'another'; },
    x => { x.word.wordKey = 'another'; },
    x => { x.lines[0].text = 'different'; },
    x => { x.lines[0].status = 'unused'; },
    x => x.lines.push(x.lines[0]),
  ]) {
    const next = archive();
    alter(next);
    assert.equal(next.render()['zh-CN'][id].voices, undefined);
  }
});

test('mode talent groups use the declared menu order, owner, levels and names', () => {
  const x = fixture();
  x.record.talents.push({ name: 'Mode', rows: [{ stage: 'Elite 1', description: 'Mode' }] });
  x.receipt.masters = ['master'];
  const master = { charId: id, masterId: 'master', levelList: [{ level: 1, name: '精通 I', description: '效果' }] };
  x.client.meta = { charIdMasterListMap: { [id]: ['master'] }, charMasterDataMap: { master } };
  x.receipt.unkeyed = unkeyedReceipt(x.record, x.client);
  assert.deepEqual(x.render().talents[1], { name: '精通 I', rows: ['效果'] });
  x.receipt.masters = ['other'];
  assert.equal(x.render().talents, undefined);
  x.receipt.masters = ['master'];
  master.levelList[0].level = 2;
  x.receipt.unkeyed = unkeyedReceipt(x.record, x.client);
  assert.equal(x.render().talents, undefined);
});

test('modules require the matching owner, id, kind, attributes and printed modifiers before replacing a stage group', () => {
  const x = fixture();
  const stage = { stage: 'Stage 1', attributesIncreased: 'ATK +10', effectLabel: 'New trait', effectText: 'HP +20%' };
  x.record.modules = [{ moduleId: 'eq', type: 'Upgrade', name: 'ABC-X: Fixture', stages: [stage] }];
  const equip = { charId: id, uniEquipId: 'eq', type: 'ADVANCED', typeName1: 'ABC', typeName2: 'X', uniEquipName: '模组' };
  x.client.equip = { charEquip: { [id]: ['eq'] }, equipDict: { eq: equip } };
  const trait = { candidates: [{ additionalDescription: '生命+20%', blackboard: [] }] };
  x.client.battle.eq = { phases: [{ attributeBlackboard: [{ key: 'atk', value: 10 }], parts: [{ overrideTraitDataBundle: trait }] }] };
  assert.deepEqual(x.render().modules.eq.stages[0].effects, [{ kind: 'newTrait', text: '生命+20%' }]);
  for (const change of [{ effectLabel: 'Trait improved' }, { attributesIncreased: 'ATK +12' }, { effectText: 'HP +20%, +0.4' }]) {
    x.record.modules[0].stages[0] = { ...stage, ...change };
    assert.equal(x.render().modules.eq.stages, undefined);
    assert.equal(x.render().modules.eq.name, 'ABC-X: 模组');
  }
  equip.charId = 'another';
  assert.equal(x.render().modules, undefined);
});

test('Koromaru pairs six separate source slots with the compiled replacement chain and keeps links on every named row', () => {
  const x = fixture();
  const key = 'char_4220_kormr';
  x.record.internalName = key;
  x.client.characters[key] = x.character;
  const ranks = ['I', 'II', 'III', 'IV', 'V', 'VI'];
  x.record.talents = ranks.map((rank, i) => ({
    name: 'Hound ' + rank + (i ? ' Replaces Hound ' + ranks[i - 1] : ''),
    rows: [{ stage: 'Base', potential: i ? 'Potential ' + (i + 1) : null, description: 'Fear ' + rank }],
  }));
  x.character.talents = [{ candidates: ranks.map((rank, i) => ({
    name: '黑色猎犬·' + rank, requiredPotentialRank: i, unlockCondition: { phase: 'PHASE_0' },
    description: '<$ba.fear>恐惧</>' + (i + 1) + '秒',
  })) }];
  x.client.terms['ba.fear'] = { termName: '恐惧', description: '无法行动' };
  x.receipt.unkeyed = unkeyedReceipt(x.record, x.client);
  const text = x.render();
  assert.equal(text.talents.length, 1);
  assert.equal(text.talents[0].name, '黑色猎犬·VI');
  assert.deepEqual(text.talents[0].rowNames, ranks.map(rank => '黑色猎犬·' + rank));
  assert.deepEqual(text.talents[0].rows, ranks.map((_, i) => '恐惧' + (i + 1) + '秒'));
  const { links } = operatorLinks(text, x.render(markedTables(x.client)), x.client, {});
  for (const i of ranks.keys()) assert.equal(links['talents/0/rows/' + i], '0:2:ba.fear');
  x.record.talents[4].rows[0].potential = 'Potential 3';
  x.receipt.unkeyed = unkeyedReceipt(x.record, x.client);
  assert.equal(x.render().talents, undefined);
});
