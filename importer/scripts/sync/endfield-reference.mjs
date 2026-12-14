import { plainText, required, skillText } from './endfield-operator-details.mjs';

export const REFERENCE_FILE = 'data/endfield-reference.json';
export const REFERENCE_TABLES = [
  'CharBattleTagTable', 'CharacterPotentialTable', 'ItemTable', 'PictureItemTable', 'PictureTable',
  'WeaponBasicTable', 'WeaponUpgradeTemplateTable',
];
const TYPES = { 1: 'Sword', 2: 'Arts Unit', 3: 'Greatsword', 5: 'Polearm', 6: 'Handcannon' };
const ATTRS = { 39: 'Strength', 40: 'Agility', 41: 'Intellect', 42: 'Will' };
const VOICES = { English: 'EngCVName', Japanese: 'JapCVName', Chinese: 'ChiCVName', Korean: 'KorCVName' };

// Read the actual unlock lists. Perlica has two P1 snapshots, and the two
// Endministrators have distinct picture IDs despite their shared upgrade token.
function potentialArt(charId, tables, text, previous) {
  const bundle = tables.CharacterPotentialTable[charId]?.potentialUnlockBundle;
  required(Array.isArray(bundle) && bundle.length, 'missing potential unlocks');
  const seen = new Set();
  const pictures = [];
  for (const { level, unlockCharPictureItemList } of bundle) {
    required(Number.isInteger(level) && level > 0 && Array.isArray(unlockCharPictureItemList), 'invalid potential unlock');
    for (const id of unlockCharPictureItemList) {
      const pictureId = tables.PictureItemTable[id];
      const picture = tables.PictureTable[pictureId];
      required(typeof id === 'string' && id.startsWith('item_pic_') && id.endsWith('_' + charId) &&
        !seen.has(id) && picture?.pictureId === pictureId && picture?.unlockCharPictureItem === id,
        'missing, duplicate or mismatched snapshot');
      seen.add(id);
      const artist = text(picture.author, true);
      pictures.push({ id, level, title: text(picture.name), ...(artist ? { artist } : {}) });
    }
  }
  required(pictures.length && previous.every(entry => seen.has(entry.id)), 'incomplete potential snapshots');
  return pictures.sort((a, b) => a.level - b.level);
}

function operator(id, character, tables, text, previous) {
  required(character?.charId === id && character.cvName?.charId === id, 'mismatched character ID');
  const info = character.profileRecord?.find(row => row.charId === id && text(row.recordTitle) === 'BASIC INFO');
  required(info, 'missing BASIC INFO');
  required(character.charBattleTagIds?.length, 'missing battle tags');
  return {
    weaponType: required(TYPES[character.weaponType], 'unknown weapon type'),
    primary: required(ATTRS[character.mainAttrType], 'unknown primary attribute'),
    secondary: required(ATTRS[character.subAttrType], 'unknown secondary attribute'),
    tags: character.charBattleTagIds.map(key => text(tables.CharBattleTagTable[key])),
    voices: Object.fromEntries(Object.entries(VOICES).map(([lang, key]) => [lang, text(character.cvName[key])])),
    profile: text(info.recordDesc),
    potentialArt: potentialArt(id, tables, text, previous?.potentialArt ?? []),
  };
}

function weapon(id, row, tables, patches, text) {
  const item = tables.ItemTable[id];
  required(/^wpn_\w+$/.test(id) && row.weaponId === id && item?.id === id && row.isStoryWeapon === false,
    'missing or mismatched weapon');
  required(Number.isInteger(row.rarity) && row.rarity > 0 && item.rarity === row.rarity, 'invalid rarity');
  required(Number.isInteger(row.maxLv) && row.maxLv > 1, 'invalid level cap');
  const levels = tables.WeaponUpgradeTemplateTable[row.levelTemplateId]?.list;
  const attack = level => {
    const value = levels?.find(entry => entry.weaponLv === level)?.baseAtk;
    required(Number.isFinite(value) && value > 0, 'missing ATK at level ' + level);
    return value;
  };
  required(row.weaponSkillList?.length === (row.rarity === 3 ? 2 : 3), 'incomplete skill list');
  const skills = row.weaponSkillList.map(key => {
    const skill = patches[key]?.SkillPatchDataBundle?.find(entry => entry.skillId === key && entry.level === 1);
    required(skill, 'missing rank 1 skill ' + key);
    const values = new Map(skill.blackboard.map(({ key, value }) => [key, value]));
    return { name: text(skill.skillName), description: skillText(text(skill.description), values) };
  });
  return {
    id, name: text(item.name), type: required(TYPES[row.weaponType], 'unknown weapon type'),
    rarity: row.rarity, image: '/endfield/weapons/' + id + '.webp',
    maxLevel: row.maxLv, baseAtk: attack(1), maxAtk: attack(row.maxLv),
    description: text(item.decoDesc), skills,
  };
}

// Keep the complete previous row on a broken join. The order of the upstream
// dictionaries is arbitrary, so output weapons in stable game-ID order.
export function mergeEndfieldReference({ previous = {}, roster, characters, i18n, patches, tables }) {
  const text = (field, optional = false) => {
    const raw = i18n[field?.id]?.trim();
    if (optional && (!field?.id || field.id === '0' || !raw || /^(?:[-—?]+|unknown|n\/a)$/i.test(raw))) return '';
    const value = plainText(required(raw, 'missing English text'));
    required(value && !/<[^>]+>/.test(value), 'invalid English text');
    return value;
  };
  const skipped = [];
  const operators = {};
  const weapons = new Map((previous.weapons ?? []).map(row => [row.id, row]));
  const failure = (key, known, reason) => skipped.push({ key, action: known ? 'kept-previous' : 'omitted-new', reason });
  for (const { id } of roster) {
    const known = previous.operators?.[id];
    try {
      operators[id] = operator(id, characters[id], tables, text, known);
    } catch (error) {
      if (known) operators[id] = known;
      failure('operator-reference:' + id, known, error.message);
    }
  }
  for (const [id, row] of Object.entries(tables.WeaponBasicTable)) {
    if (row?.isStoryWeapon === true) continue;
    try {
      weapons.set(id, weapon(id, row, tables, patches, text));
    } catch (error) {
      failure('weapon:' + id, weapons.has(id), error.message);
    }
  }
  for (const { id } of previous.weapons ?? []) {
    if (!Object.hasOwn(tables.WeaponBasicTable, id) || tables.WeaponBasicTable[id]?.isStoryWeapon === true) {
      failure('weapon:' + id, true, 'previous weapon missing from equipment table');
    }
  }
  const sorted = [...weapons.keys()].sort().map(id => weapons.get(id));
  return { data: { operators, weapons: sorted }, skipped };
}
