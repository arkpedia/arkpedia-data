import { plainText, required, skillDescription } from './endfield-operator-details.mjs';

const ATTRIBUTES = {
  1: 'MaxHp', 3: 'Def', 9: 'CriticalRate', 17: 'NormalAttackDamageIncrease', 29: 'HealOutputIncrease',
  32: 'NormalSkillDamageIncrease', 39: 'Str', 40: 'Agi', 41: 'Wisd', 42: 'Will',
  50: 'PhysicalDamageIncrease', 52: 'PulseDamageIncrease', 53: 'CrystDamageIncrease',
  54: 'NaturalDamageIncrease', 87: 'PhysicalAndSpellInflictionEnhance',
};

// The English effect strings refer to four different kinds of modifiers. A
// repeated parameter must agree across all applications of the same effect.
export function effectText(id, tables, text) {
  const effect = tables.PotentialTalentEffectTable[id];
  required(effect?.id === id, 'missing effect ' + id);
  const values = new Map();
  const set = (name, value) => {
    if (!name) return;
    const key = name.toLowerCase();
    values.set(key, values.has(key) && values.get(key) !== value ? null : value);
  };
  for (const row of effect.dataList) {
    if (row.modifyType === 2) set(({ 1: 'costValue', 2: 'coolDown' })[row.skillParamModifier.paramType], row.skillParamModifier.paramValue);
    if (row.modifyType === 3) set(row.skillBbModifier.bbKey, row.skillBbModifier.floatValue);
    if (row.modifyType === 4) set(ATTRIBUTES[row.attrModifier.attrType], row.attrModifier.attrValue);
    for (const item of [...row.attachSkill.blackboard, ...row.attachBuff.blackboard]) set(item.key, item.value);
  }
  // Only the expressions used by the client, e.g. 1-costValue, -coolDown or
  // max_stack_owner-3. No evaluation of code or implicit zero on a missing key.
  const description = text(effect.desc).replace(
    /\{(1[+-]|-)?(\w+)([+-]\d+)?(?::(0)(?:\.(0+|#+))?(%)?)?\}/g,
    (_, prefix, key, add, format, digits, percent) => {
      let value = values.get(key.toLowerCase());
      required(Number.isFinite(value), 'missing or ambiguous parameter ' + key);
      if (prefix?.endsWith('-')) value = -value;
      if (prefix?.startsWith('1')) value++;
      value += Number(add ?? 0);
      const result = (value * (percent ? 100 : 1)).toFixed(format ? (digits?.length ?? 0) : 4);
      return (!format || digits?.includes('#') ? String(Number(result)) : result) + (percent ?? '');
    });
  required(!/[{}]/.test(description), 'unresolved effect ' + id);
  return description;
}

export function ranks(group, text, patches) {
  const keys = group.skillIdList;
  const levels = patches[keys[0]].SkillPatchDataBundle.map(row => row.level).sort((a, b) => a - b);
  required(levels.length > 0 && levels.every((level, i) => level === i + 1), 'invalid skill levels');
  return levels.map(level => {
    const stats = [];
    for (const key of keys) {
      const entry = patches[key].SkillPatchDataBundle.find(row => row.skillId === key && row.level === level);
      for (const stat of required(entry, 'missing rank ' + level).subDescDataList) {
        const branch = stat.conditionId && [1, 2].find(n => group['conditionId' + n] === stat.conditionId);
        required(!stat.conditionId || branch, 'unknown stat condition');
        const name = (branch ? text(group['conditionName' + branch]) + ' · ' : '') + text(stat.name);
        stats.push({ name, value: required(stat.desc.trim(), 'empty skill stat') });
      }
    }
    return { level, description: skillDescription(group, text, patches, level), stats };
  });
}

function category(charId, voId) {
  const [group, action] = voId.slice(charId.length + 1).split('_');
  if (group === 'mono') {
    if (action === 'switch') return 'Preparation';
    return ['skill', 'attack'].includes(action) ? 'Combat' : 'Conversation';
  }
  return required({
    chrbark: 'Preparation', introduce: 'Preparation', chrup: 'Growth', sim: 'Dijiang',
    interact: 'Exploration', explore: 'Exploration', combat: 'Combat',
  }[group], 'unknown dialogue category ' + group);
}

function ordered(id, rows, index) {
  const ordered = [...rows].sort((a, b) => a[index] - b[index]);
  required(ordered.length && ordered.every((row, n) => row.charId === id &&
    Number.isInteger(row[index]) && (!n || row[index] > ordered[n - 1][index])), 'missing or duplicate ' + index);
  return ordered;
}

export function operatorFiles(id, tables) {
  const { CharacterTable, CharacterPotentialTable, CharGrowthTable, SkillPatchTable } = tables;
  const character = CharacterTable[id];
  const growth = CharGrowthTable[id];
  const potential = CharacterPotentialTable[id]?.potentialUnlockBundle;
  required(character?.charId === id && growth?.charId === id && potential?.length, 'missing operator data');
  const text = (field, locale = 'EN') => {
    const raw = tables['I18nTextTable_' + locale][field?.id];
    return required(plainText(required(raw, 'missing ' + locale + ' text').replace(/<\/?i>/gi, '')), 'empty text');
  };
  const unlock = row => {
    if (row.unlockType === 0 && row.unlockValue === 0) return '';
    if (row.unlockType === 2 && Number.isInteger(row.unlockValue) && row.unlockValue > 0) return 'Promotion ' + row.unlockValue;
    if (row.unlockType === 4) {
      const relation = Object.values(tables.SpaceshipCharRelationLevelTable).find(r => r.favorability === row.unlockValue);
      return 'Trust: ' + text(required(relation, 'unknown trust threshold').favorDesc);
    }
    throw new Error('unknown profile unlock');
  };
  const files = ordered(id, character.profileRecord, 'recordIndex').map(row => ({
    id: row.id, title: text(row.recordTitle), text: text(row.recordDesc), unlock: unlock(row),
  }));
  const lines = ordered(id, character.profileVoice, 'voiceIndex').map(row => {
    required(row.voId.startsWith(id + '_'), 'wrong voice owner');
    const translations = Object.fromEntries(['JP', 'KR', 'CN'].map(lang => [lang, text(row.voiceDesc, lang)]));
    return {
      id: row.voId, title: text(row.voiceTitle), text: text(row.voiceDesc), category: category(id, row.voId),
      unlock: unlock(row), translations,
    };
  });
  for (const rows of [files, lines]) required(new Set(rows.map(item => item.id)).size === rows.length, 'duplicate profile ID');
  const potentials = [...potential].sort((a, b) => a.level - b.level).map(row => ({
    level: row.level, name: text(row.name), description: effectText(row.potentialEffectId, tables, text),
  }));
  // Both Endministrators use the shared kit, also identified by their shared
  // potential effects. Their portrait-specific talent rows contain old placeholders.
  const kit = potential.every(row => row.potentialEffectId.startsWith('chr_9000_endmin_'))
    ? CharGrowthTable.chr_9000_endmin : growth;
  const talents = Object.values(kit.talentNodeMap).filter(node => node.nodeType === 4)
    .map(node => node.passiveSkillNodeInfo).sort((a, b) => a.index - b.index || a.level - b.level)
    .map(row => ({
      level: row.level, name: text(row.name), description: effectText(row.talentEffectId, tables, text),
      unlock: row.breakStage ? 'Promotion ' + row.breakStage : '',
    }));
  const skillRanks = Object.fromEntries(Object.values(growth.skillGroupMap).map(group => {
    required(group.skillGroupId.startsWith(id + '_') && group.skillIdList.every(k => k.startsWith(id + '_')), 'wrong skill owner');
    return [group.skillGroupId, ranks(group, text, SkillPatchTable)];
  }));
  return { id, files, lines, potentials, talents, skillRanks };
}
