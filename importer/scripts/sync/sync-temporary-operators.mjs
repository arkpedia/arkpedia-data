// Non-collectible Global kits, keyed by the game's character ID. Even identically
// named recruits can have different classes, stats and skills in another mode.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { operatorSkillRanges } from '../build/build-skill-ranges.mjs';
import { infoRows, storyText } from './sync-official-operator-story.mjs';
import { strongholdSeasons } from '../lib/stronghold-season.mjs';
import { stripRichText } from '../lib/gametext.mjs';
import { officialTrait, skillRows } from './sync-operator-english.mjs';

const professions = {
  PIONEER: 'Vanguard', WARRIOR: 'Guard', TANK: 'Defender', SNIPER: 'Sniper',
  CASTER: 'Caster', MEDIC: 'Medic', SUPPORT: 'Supporter', SPECIAL: 'Specialist',
};
const recovery = {
  INCREASE_WITH_TIME: 'Auto Recovery',
  INCREASE_WHEN_ATTACK: 'Offensive Recovery',
  INCREASE_WHEN_TAKEN_DAMAGE: 'Defensive Recovery',
};
const title = value => value[0] + value.slice(1).toLowerCase();

function skillRecord(skill) {
  const last = skill.levels.at(-1);
  const levels = skillRows(skill);
  const row = levels.at(-1);
  const chargeType = last.skillType === 'PASSIVE' ? 'Passive' : recovery[last.spData.spType];
  assert(chargeType, 'Unknown SP recovery for ' + skill.skillId);
  return {
    id: (skill.iconId || skill.skillId).replace(/\[(\d+)\]/g, '_$1'),
    name: last.name, rank: row.mastery ? 'M' + row.mastery : 'Lv. ' + row.level,
    description: row.description, sp: row.spCost, initialSp: row.initialSp,
    duration: row.duration ?? 0, chargeType, activation: title(last.skillType), levels,
  };
}

function stats({ level, data }, elite) {
  return {
    elite, level, hp: data.maxHp, atk: data.atk, def: data.def, res: data.magicResistance,
    cost: data.cost, block: data.blockCnt, redeploy: data.respawnTime, interval: data.baseAttackTime,
  };
}

function phaseRecord(phase, elite) {
  // The page interpolates between these two keyframes just as for owned operators.
  assert.equal(phase.attributesKeyFrames.length, 2);
  const [first, last] = phase.attributesKeyFrames;
  assert.equal(last.level, phase.maxLevel);
  return { ...stats(last, elite), start: stats(first, elite), rangeId: phase.rangeId };
}

function visibleTalent(talent) {
  const levels = talent.candidates
    .filter(row => !row.isHideTalent && !row.requiredPotentialRank)
    .map(({ name, description, unlockCondition }) => ({
      name, description: stripRichText(description),
      elite: Number(unlockCondition.phase.slice(6)), level: unlockCondition.level,
    }));
  const last = levels.at(-1);
  return last ? [{ name: last.name, description: last.description, levels }] : [];
}

// The Global handbook is keyed by character ID. Never copy a namesake's
// archives to another form without an explicit link in the game data.
function dossier(entry) {
  if (!entry) return {};
  const details = { files: [] };
  for (const { storyTitle: section, stories } of entry.storyTextAudio) {
    for (const story of stories) {
      const description = storyText(story.storyText);
      if (section === 'Basic Info' || section === 'Physical Exam') {
        details[section === 'Basic Info' ? 'basicInfo' : 'physicalExam'] =
          Object.fromEntries(infoRows(description).map(row => [row.label, row.value]));
      } else if (section === 'Profile') {
        details.review = { official: description, url: null, editor: null };
      } else {
        details.files.push({ section, unlock: story.unLockString || '', description });
      }
    }
  }
  return details;
}

export function temporaryOperators({ characters, skills, branches, topics, activities, handbook, ranges }) {
  const { activity } = activities;
  const vouchers = new Map();
  const recruits = new Set();
  for (const topic of Object.values(topics)) {
    for (const ticket of Object.values(topic.recruitTickets)) {
      if (ticket.professionList.length !== 1) continue;
      const profession = professions[ticket.professionList[0]];
      assert(profession, 'Unknown voucher profession on ' + ticket.id);
      for (const id of ticket.extraCharIds ?? []) {
        if (!vouchers.has(id)) vouchers.set(id, new Set());
        vouchers.get(id).add(profession);
        recruits.add(id);
      }
    }
    // Mercenary shop recruits. predefinedChars alone includes unused records.
    for (const item of Object.values(topic.items)) {
      if (item.type === 'CHARACTER') recruits.add(item.id);
    }
  }
  const backups = new Set(strongholdSeasons(activities)
    .flatMap(season => Object.values(season.data.charShopChessDatas).map(row => row.backupCharId))
    .filter(Boolean));
  const icebreaker = new Set(Object.values(activity.MULTIPLAY_V3)
    .flatMap(event => event.tempCharDataList.map(row => row.charId)));
  const football = new Set(Object.values(activity.ACT_FOOTBALL)
    .flatMap(event => Object.values(event.npcCharDataDict).map(row => row.charId)));

  const records = [];
  for (const id of new Set([...recruits, ...backups])) {
    const character = characters[id];
    if (!character.isNotObtainable) continue;
    const { name, profession, subProfessionId, rarity, position } = character;
    const branch = branches[subProfessionId]?.subProfessionName;
    assert(professions[profession] && branch, 'Unknown class or branch for ' + id);
    const additionalModes = [];
    if (icebreaker.has(id)) additionalModes.push('Icebreaker Games');
    if (football.has(id)) additionalModes.push('Positional Football Championship');
    const group = name.startsWith('Reserve Operator - ') ? 'reserve'
      : id === 'char_616_pithst' ? 'guest' : 'elite';
    const skillList = Object.values(character.skills ?? {}).map(({ skillId }) => skillRecord(skills[skillId]));
    const skillRanges = operatorSkillRanges({ name, skills: { skillList } }, character, { skillTable: skills, ranges: [ranges] });
    records.push({
      id, name, rarity: Number(rarity.slice(5)), profession: professions[profession], branch,
      group, mode: recruits.has(id) ? 'Integrated Strategies' : 'Stronghold Protocol',
      ...(additionalModes.length && { additionalModes }),
      ...(vouchers.has(id) && { vouchers: [...vouchers.get(id)].sort() }),
      position: title(position), tags: (character.tagList ?? []).filter(Boolean), trait: officialTrait(character),
      phases: character.phases.map(phaseRecord),
      skills: skillList,
      ...(skillRanges && { skillRanges }),
      ...dossier(handbook[id]),
      talents: Object.values(character.talents ?? {}).flatMap(visibleTalent),
    });
  }
  return records.sort((a, b) => a.id.localeCompare(b.id));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const excel = process.argv[2] ?? '.cache/upstream/en-gamedata/en/gamedata/excel';
  const read = table => JSON.parse(fs.readFileSync(path.join(excel, table + '_table.json'), 'utf8'));
  const operators = temporaryOperators({
    characters: read('character'), skills: read('skill'), branches: read('uniequip').subProfDict,
    topics: read('roguelike_topic').details, activities: read('activity'),
    handbook: read('handbook_info').handbookDict, ranges: read('range'),
  });
  // Hold a truncated source or a previously unseen form for review before
  // assigning an affiliation, publishing art or adding it to the search results.
  const report = JSON.parse(fs.readFileSync('data/operator-import-report.json', 'utf8'));
  assert.deepEqual(operators.map(row => row.id), [...report.excludedStatIds].sort());
  fs.writeFileSync('data/temporary-operators.json', JSON.stringify(operators, null, 2) + '\n');
  console.log('Refreshed ' + operators.length + ' temporary operator kits.');
}
