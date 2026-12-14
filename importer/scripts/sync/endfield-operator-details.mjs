// The English client uses numeric keys for the rows in AttributeShowConfigTable.
// These are raw character values before equipment, potentials or other bonuses.
const ATTRIBUTES = { level: 0, hp: 1, atk: 2, strength: 39, agility: 40, intellect: 41, will: 42 };
const SKILLS = [['basic', 0], ['battle', 1], ['combo', 3], ['ultimate', 2]];
const SKILL_LEVEL = 1;

export function required(value, reason) {
  if (!value) throw new Error(reason);
  return value;
}

function baseStats(character, { maxLevel, maxBreak }) {
  required(Number.isInteger(maxLevel) && maxLevel > 0 && Number.isInteger(maxBreak), 'invalid level cap');
  const row = character.attributes?.find(candidate => candidate.breakStage === maxBreak &&
    candidate.Attribute.attrs.some(attr => attr.attrType === ATTRIBUTES.level && attr.attrValue === maxLevel));
  const attrs = new Map(required(row, 'missing max-level stats').Attribute.attrs.map(a => [a.attrType, a.attrValue]));
  const stats = {};
  for (const [name, type] of Object.entries(ATTRIBUTES)) {
    const value = attrs.get(type);
    required(Number.isFinite(value) && value > 0, 'invalid ' + name);
    stats[name] = value;
  }
  return stats;
}

export function skillDescription(group, text, patches, level = SKILL_LEVEL) {
  // Some kits have two conditional effects and, for Arcane's combo, no shared
  // description. Show both, retaining the comparisons but not live party values.
  const parts = [];
  if (group.desc?.id && group.desc.id !== '0') parts.push(text(group.desc));
  for (const n of [1, 2]) {
    if (!group['conditionId' + n]) continue;
    const condition = text(group['conditionDesc' + n]).replace(/^\/\*|\*\/$/g, '');
    const effect = text(group['conditionPostDesc' + n]);
    parts.push(condition + '\n' + effect);
  }
  // The basic attack's Stagger is on its final sequence. Later patch entries in
  // the group override earlier values for a shared blackboard parameter.
  const values = new Map();
  for (const id of group.skillIdList) {
    const patch = patches[id]?.SkillPatchDataBundle?.find(row => row.skillId === id && row.level === level);
    for (const item of required(patch, 'missing rank ' + level + ' skill data').blackboard) values.set(item.key, item.value);
  }
  return skillText(parts.join('\n\n'), values);
}

export function plainText(value) {
  return value.replace(/<([@#][\w.]+|\/)>/g, '').replace(/[ \t]+\n/g, '\n').trim();
}

// Weapon skills also use plain stat tokens and products (bonus per stack × stack cap).
export function skillText(template, values) {
  const result = plainText(template)
    .replace(/ \(\{floor:deck_\w+:0\}\)/g, '')
    .replace(/\{(\w+(?:\*\w+)?)\s*(?::0(?:\.(0+))?(%)?)?\}/g, (_, expression, decimals, percent) => {
      let value = 1;
      for (const key of expression.split('*')) {
        required(Number.isFinite(values.get(key)), 'missing skill parameter ' + key);
        value *= values.get(key);
      }
      return (value * (percent ? 100 : 1)).toFixed(decimals?.length ?? 0) + (percent ?? '');
    });
  required(result && !/[{}]|<[^>]+>/.test(result), 'incomplete skill description');
  return result;
}

/** Build all four skills and the stat line together. A partial upstream update
 * must never mix one operator's old and new kit, or guess an absent value. */
export function operatorDetails(id, character, i18n, tables) {
  const growth = tables.CharGrowthTable[id];
  required(character?.charId === id && growth?.charId === id, 'missing or mismatched character ID');
  const text = field => required(i18n[String(field?.id)]?.trim(), 'missing English text');
  const groups = Object.values(growth.skillGroupMap);
  const skills = SKILLS.map(([kind, type]) => {
    const group = groups.find(item => item.skillGroupType === type);
    required(group?.skillGroupId.startsWith(id + '_') && group.skillIdList?.length &&
      group.skillIdList.every(key => key.startsWith(id + '_')), 'missing or mismatched ' + kind + ' skill');
    return {
      id: group.skillGroupId,
      kind,
      level: SKILL_LEVEL,
      name: text(group.name),
      description: skillDescription(group, text, tables.SkillPatchTable),
    };
  });
  return {
    profession: text(tables.CharProfessionTable[character.profession]?.name),
    element: text(tables.CharTypeTable[character.charTypeId]?.name),
    stats: baseStats(character, tables.CharacterConst),
    skills,
  };
}
