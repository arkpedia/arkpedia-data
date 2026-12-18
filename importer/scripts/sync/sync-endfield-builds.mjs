// Endfield gear and build inputs from the roster's game-table pin. The English
// client localizes each equipment line by both its attribute and modifier type.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { pinnedRef, LOCK } from '../content/pin-upstream.mjs';
import { required, plainText, skillText } from './endfield-operator-details.mjs';
import { effectText, ranks as operatorRanks } from './endfield-operator-files.mjs';
import { readTables, UPSTREAM_REPO } from './sync-endfield-tier-list.mjs';

const TABLES = [
  'EquipTable', 'EquipFormulaTable', 'EquipSuitTable', 'AttributeShowConfigTable',
  'CompositeAttributeShowConfigTable', 'ItemTable', 'SkillPatchTable', 'I18nTextTable_EN',
  'SpaceshipCharSkillTable', 'SpaceshipSkillTable',
  'CharacterTable', 'CharacterPotentialTable', 'PotentialTalentEffectTable', 'CharGrowthTable',
  'CharBreakStageTable', 'CharacterConst', 'CharLevelUpTable', 'CharBreakTable', 'ExpItemDataMap',
  'WeaponBasicTable', 'WeaponUpgradeTemplateTable', 'WeaponExpItemTable', 'WeaponBreakThroughTemplateTable', 'GemTable',
];
export const FILE = 'data/endfield-builds.json';
const read = path => JSON.parse(fs.readFileSync(path, 'utf8'));
const precision = n => {
  required(Number.isFinite(n), 'missing numeric stat');
  return Number(n.toFixed(6));
};
const byLevel = (a, b) => a.level - b.level;
const attr = x => ({ id: x.attrType, value: precision(x.attrValue), type: x.modifierType });
const board = rank => new Map(rank.blackboard.map(row => [row.key, row.value]));

function gearData(t, text) {
  const sets = Object.keys(t.EquipSuitTable).sort().map(id => {
    const { list } = t.EquipSuitTable[id];
    required(list.length === 1, 'unexpected set thresholds ' + id);
    const { suitName, equipCnt, skillID, skillLv } = list[0];
    const rank = t.SkillPatchTable[skillID].SkillPatchDataBundle.find(x => x.level === skillLv);
    const values = board(rank);
    const bonuses = Object.fromEntries([...values].map(([key, n]) => [key, precision(n)]));
    const template = text(rank.description).replace(/\{1-(\w+):/g, (_, key) => {
      values.set('inverse_' + key, 1 - values.get(key));
      return '{inverse_' + key + ':';
    });
    return { id, name: text(suitName), count: equipCnt, bonuses, description: skillText(template, values) };
  });
  const ids = new Set(Object.values(t.EquipFormulaTable).map(x => x.outcomeEquipId));
  const gear = [...ids].sort().map(id => {
    const e = t.EquipTable[id];
    const item = t.ItemTable[id];
    const type = ['Armor', 'Gloves', 'Kit'][e.partType];
    required(type && id === item.id && id === e.itemId && (!e.suitID || t.EquipSuitTable[e.suitID]), 'invalid gear ' + id);
    const stats = e.displayAttrModifiers.map(line => {
      const { attrIndex: index, packAttrType: key, attrType, compositeAttr, modifierType } = line;
      const config = compositeAttr ? t.CompositeAttributeShowConfigTable[compositeAttr] : t.AttributeShowConfigTable[attrType];
      const show = required(config.list.find(x => x.attributeModifier === modifierType), 'missing display config ' + id);
      // Composite Main/Sub share the percent flag even for their flat attribute lines.
      const percent = show.showPercent && !(['Main', 'Sub'].includes(key) && modifierType === 5);
      const values = [line.attrValue, ...line.enhancedAttrValues].map(v =>
        precision((show.isReduce ? 1 - v : v) * (percent ? 100 : 1)));
      return { id: key, index, name: text(show.name), percent, values };
    });
    return {
      id, type, name: text(item.name), image: '/endfield/gear/' + id + '.webp', set: e.suitID,
      level: e.minWearLv, rarity: item.rarity, def: precision(e.displayBaseAttrModifier.attrValue), stats,
    };
  });
  return { gear, sets };
}

function operatorData(id, reference, t, text) {
  const growth = t.CharGrowthTable[id];
  const { primary, secondary, weaponType } = reference;
  const levels = [];
  for (const row of t.CharacterTable[id].attributes) {
    const values = new Map(row.Attribute.attrs.map(x => [x.attrType, x.attrValue]));
    const lv = values.get(0);
    // A promotion boundary has two rows for the same level. Use the one
    // before promotion until the first level that requires the upgrade.
    if (lv > t.CharacterConst.maxLevel || lv <= t.CharBreakStageTable[row.breakStage - 1]?.maxCharLevel) continue;
    levels[lv - 1] = [1, 2, 39, 40, 41, 42].map(key => precision(values.get(key)));
  }
  required(levels.filter(Boolean).length === t.CharacterConst.maxLevel, 'incomplete operator curve ' + id);
  const nodes = Object.values(growth.talentNodeMap).map(x => x.attributeNodeInfo)
    .filter(x => x.attributeModifiers.length).sort((a, b) => a.breakStage - b.breakStage)
    .map(x => x.attributeModifiers.map(attr));
  const promotions = {};
  for (const { nodeType, breakStage, requiredItem } of Object.values(growth.charBreakCostMap)) {
    // Outfitting I–III can be unlocked early, but are required by the next
    // promotion. Charge them once, at that boundary, assuming none prepaid.
    required(nodeType === 1 || nodeType === 2, 'unknown promotion node ' + id);
    const cap = t.CharBreakStageTable[nodeType === 1 ? breakStage - 1 : breakStage].maxCharLevel;
    const recipe = promotions[cap] ??= {};
    for (const x of requiredItem) recipe[x.id] = (recipe[x.id] ?? 0) + x.count;
  }
  const potentials = t.CharacterPotentialTable[id].potentialUnlockBundle.sort(byLevel).map(row => {
    const effect = t.PotentialTalentEffectTable[row.potentialEffectId];
    const attrs = effect.dataList.filter(x => x.modifyType === 4 && !x.activeCondition.length).map(x => attr(x.attrModifier));
    return { name: text(row.name), description: effectText(row.potentialEffectId, t, text), attrs };
  });
  required(potentials.length === t.CharacterConst.maxPotential && Object.keys(promotions).length === t.CharacterConst.maxBreak,
    'incomplete progression ' + id);
  return { primary, secondary, weaponType, levels, nodes, promotions, potentials };
}

function weaponData({ id, type, maxLevel, baseAtk, maxAtk }, t, text) {
  const weapon = t.WeaponBasicTable[id];
  const atk = t.WeaponUpgradeTemplateTable[weapon.levelTemplateId].list
    .map(({ baseAtk, weaponLv }, i) => {
      required(i + 1 === weaponLv, 'invalid ATK curve ' + id);
      return baseAtk;
    });
  required(atk.length === maxLevel && atk[0] === baseAtk && atk.at(-1) === maxAtk, 'weapon mismatch ' + id);
  const skills = weapon.weaponSkillList.map(skillId => {
    const ranks = t.SkillPatchTable[skillId].SkillPatchDataBundle.sort(byLevel);
    required(ranks.length === t.CharacterConst.maxWeaponSkillLevel &&
      ranks.every((x, i) => x.level === i + 1 && x.tagId === ranks[0].tagId), 'invalid skill ranks ' + skillId);
    return {
      name: text(ranks[0].skillName), tag: ranks[0].tagId,
      descriptions: ranks.map(x => skillText(text(x.description), board(x))),
      values: ranks.map(x => precision(x.blackboard[0].value)),
    };
  });
  return { type, atk, skills };
}

// The simulator switches operators locally. Keep a single copy of the labels
// and only the rank values, without pulling the entire archive for each one.
function buildSkillRanks(id, t, text) {
  const groups = Object.values(t.CharGrowthTable[id].skillGroupMap);
  required(new Set(groups.map(g => g.skillGroupId)).size === 4, 'incomplete skill groups ' + id);
  return groups.map(group => {
    const key = group.skillGroupId;
    required(key.startsWith(id + '_'), 'wrong skill owner ' + key);
    const rows = operatorRanks(group, text, t.SkillPatchTable);
    const metrics = rows[0].stats.map(stat => stat.name);
    const ranks = rows.map(({ stats }) => {
      required(stats.length === metrics.length && stats.every((stat, i) => stat.name === metrics[i]),
        'inconsistent skill metrics ' + key);
      return stats.map(stat => stat.value);
    });
    return [key, { metrics, ranks }];
  });
}

// Dijiang nodes identify each unlock by track and level. A skill's displayed
// Greek suffix can start at β, so store the actual names separately from costs.
function baseSkillsFor(id, t, text, recipe) {
  const nodes = Object.values(t.CharGrowthTable[id].talentNodeMap).filter(n => n.nodeType === 5);
  const entry = t.SpaceshipCharSkillTable[id];
  if (!entry && !nodes.length) return null; // Neither Endministrator has Base Skills.
  required(entry?.maxSkillCount === 2 && entry.skillList.length === 4 && nodes.length === 4, 'incomplete base skills ' + id);
  const result = {};
  for (const [index, key] of ['base1', 'base2'].entries()) {
    const track = nodes.filter(n => n.factorySkillNodeInfo.index === index)
      .sort((a, b) => a.factorySkillNodeInfo.level - b.factorySkillNodeInfo.level);
    const skills = entry.skillList.filter(row => row.skillIndex === index && row.charId === id)
      .map(row => t.SpaceshipSkillTable[row.skillId]).sort(byLevel);
    required(track.length === 2 && skills.length === 2 && track.every(({ factorySkillNodeInfo: info }, i) =>
      info.level === i + 1 && info.level === skills[i].level && t.CharBreakStageTable[info.breakStage]),
    'inconsistent base skill ranks ' + id);
    const icon = skills[0].icon;
    required(icon === skills[1].icon && /^facskill_spaceship_[a-z_]+$/.test(icon), 'invalid base skill icon ' + id);
    const names = skills.map(skill => text(skill.name));
    const name = names[0].replace(/ [αβγ]$/, '');
    const ranks = names.map(label => label.slice(name.length + 1));
    required(names.every((label, i) => label === name + ' ' + ranks[i] && /^[αβγ]$/.test(ranks[i])), 'invalid base skill titles ' + id);
    result[key] = { name, ranks, image: '/endfield/base-skill/' + icon + '.webp',
      promotions: track.map(n => n.factorySkillNodeInfo.breakStage), recipes: track.map(n => recipe(n.requiredItem)) };
  }
  return result;
}

// As in the operator archive, both Endministrators use the shared combat kit.
// Initial talents with no promotion gate are already owned and have no recipe.
function talentsFor(id, t, text, recipe) {
  const shared = t.CharacterPotentialTable[id].potentialUnlockBundle.every(row => row.potentialEffectId.startsWith('chr_9000_endmin_'));
  const kit = t.CharGrowthTable[shared ? 'chr_9000_endmin' : id];
  const nodes = Object.values(kit.talentNodeMap).filter(n => n.nodeType === 4);
  required(nodes.every(n => [0, 1].includes(n.passiveSkillNodeInfo.index)), 'unexpected talent ' + id);
  const result = {};
  for (const [index, key] of ['talent1', 'talent2'].entries()) {
    const track = nodes.filter(n => n.passiveSkillNodeInfo.index === index)
      .sort((a, b) => a.passiveSkillNodeInfo.level - b.passiveSkillNodeInfo.level);
    const ranks = track.map(n => n.passiveSkillNodeInfo);
    const first = required(ranks[0], 'missing talent ' + id);
    const icon = first.iconId, name = text(first.name), min = first.breakStage === 0 ? 1 : 0;
    required(/^icon_talent_[a-z0-9_]+$/.test(icon) && ranks.every((rank, i) =>
      rank.level === i + 1 && rank.iconId === icon && text(rank.name) === name &&
      t.CharBreakStageTable[rank.breakStage] && (i === 0 || ranks[i - 1].breakStage < rank.breakStage) &&
      (track[i].requiredItem.length > 0) === (i >= min)), 'inconsistent talent ' + id);
    result[key] = { name, min, ranks: ranks.map(row => String(row.level)), image: '/endfield/talent/' + icon + '.webp',
      promotions: ranks.map(row => row.breakStage), recipes: track.slice(min).map(node => recipe(node.requiredItem)) };
  }
  return result;
}

// Many operators share the first nine ranks but need different mastery materials.
// Index individual recipes within this snapshot, never by the order of the skill map.
function upgradeData(t, operators, weapons, ids, text) {
  const recipes = [], indexes = new Map();
  const recipe = (items, gold = 0) => {
    const cost = {};
    for (const { id, count } of items) {
      required(t.ItemTable[id] && Number.isSafeInteger(count) && count > 0, 'invalid cost ' + id);
      ids.add(id);
      cost[id] = (cost[id] ?? 0) + count;
    }
    required(Number.isSafeInteger(gold) && gold >= 0, 'invalid T-Creds');
    if (gold) cost.item_gold = (cost.item_gold ?? 0) + gold;
    const key = JSON.stringify(cost);
    if (!indexes.has(key)) indexes.set(key, recipes.push(cost) - 1);
    return indexes.get(key);
  };

  const stages = Object.values(t.CharBreakStageTable).sort((a, b) => a.breakStage - b.breakStage);
  const rankCaps = stages.map(stage => {
    const cap = stage.normalSkillLevel;
    required(cap && [stage.normalAttackSkillLevel, stage.comboSkillLevel, stage.ultimateSkillLevel].every(n => n === cap),
      'skill caps differ by type');
    return cap;
  });
  const training = {}, baseSkills = {}, talents = {};
  for (const id of Object.keys(operators)) {
    const op = t.CharGrowthTable[id];
    const nodes = Object.values(op.talentNodeMap).filter(n => n.nodeType === 3)
      .sort((a, b) => a.attributeNodeInfo.breakStage - b.attributeNodeInfo.breakStage);
    required(nodes.length === operators[id].nodes.length && nodes.every((node, i) => node.attributeNodeInfo.breakStage === i + 1),
      'invalid attribute costs ' + id);
    const plan = { nodes: nodes.map(n => recipe(n.requiredItem)) };
    for (const group of Object.values(op.skillGroupMap)) {
      const key = ['basic', 'battle', 'ultimate', 'combo'][group.skillGroupType];
      const rows = op.skillLevelUp.filter(x => x.skillGroupId === group.skillGroupId).sort(byLevel);
      required(key && !plan[key] && rows.length === rankCaps.at(-1) - 1 && rows.every((row, i) => row.level === i + 2),
        'incomplete upgrade costs ' + group.skillGroupId);
      plan[key] = rows.map(row => recipe(row.itemBundle, row.goldCost));
    }
    training[id] = plan;
    talents[id] = talentsFor(id, t, text, recipe);
    const base = baseSkillsFor(id, t, text, recipe);
    if (base) baseSkills[id] = base;
  }

  // Base attack varies by template. Only share the EXP and T-Cred curve after checking every row.
  const tuning = {};
  let weaponLevels;
  for (const id of Object.keys(weapons)) {
    const weapon = t.WeaponBasicTable[id];
    const rows = t.WeaponUpgradeTemplateTable[weapon.levelTemplateId].list.slice(0, -1);
    const costs = rows.map(({ lvUpExp, lvUpGold }) => [lvUpExp, lvUpGold]);
    required(costs.every(([exp, gold]) => Number.isSafeInteger(exp) && exp > 0 && Number.isSafeInteger(gold) && gold >= 0),
      'invalid weapon costs ' + id);
    weaponLevels ??= costs;
    required(JSON.stringify(costs) === JSON.stringify(weaponLevels), 'different weapon cost curve ' + id);
    const breaks = t.WeaponBreakThroughTemplateTable[weapon.breakthroughTemplateId].list.slice(1);
    required(breaks.length === stages.length - 1 && breaks.every((row, i) => row.breakthroughLv === stages[i].maxCharLevel),
      'invalid tuning stages ' + id);
    tuning[id] = Object.fromEntries(breaks.map(row => [row.breakthroughLv, recipe(row.breakItemList, row.breakthroughGold)]));
  }
  const expItems = Object.values(t.WeaponExpItemTable).filter(row => row.expItemId).sort((a, b) => a.itemExp - b.itemExp);
  const { expItemId, itemExp } = expItems.at(-1);
  const refundUnit = expItems[0].itemExp;
  required(itemExp > 0 && refundUnit > 0 && itemExp % refundUnit === 0, 'invalid weapon EXP items');
  ids.add(expItemId);
  return { recipes, training, baseSkills, talents, rankCaps, weaponLevels, tuning, expItemId, itemExp, refundUnit };
}

export function buildData(t, reference) {
  const text = field => plainText(required(t.I18nTextTable_EN[field.id], 'missing text ' + field.id));
  const { gear, sets } = gearData(t, text);
  const operators = Object.fromEntries(Object.entries(reference.operators).map(([id, op]) => [id, operatorData(id, op, t, text)]));
  const weapons = Object.fromEntries(reference.weapons.map(w => [w.id, weaponData(w, t, text)]));
  const essences = Object.values(t.GemTable).map(g => ({ id: g.tagId, name: text(g.tagName), slot: g.termType }))
    .sort((a, b) => a.slot - b.slot || a.name.localeCompare(b.name, 'en'));
  for (const { skills } of Object.values(weapons)) for (const skill of skills) {
    required(essences.some(e => e.id === skill.tag), 'missing essence ' + skill.tag);
  }
  const ids = new Set(['item_gold']);
  const costs = Array.from({ length: t.CharacterConst.maxLevel - 1 }, (_, i) => {
    const { exp, gold } = t.CharLevelUpTable[i + 1];
    const stage = Object.values(t.CharBreakTable).find(s => s.maxLevel > i + 1);
    const card = stage.availableExpItems.find(id => t.ExpItemDataMap[id].expGain === 10000);
    ids.add(required(card, 'missing EXP item'));
    return { [card]: exp, item_gold: gold };
  });
  for (const op of Object.values(operators)) for (const recipe of Object.values(op.promotions)) {
    for (const id of Object.keys(recipe)) ids.add(id);
  }
  const upgrades = upgradeData(t, operators, weapons, ids, text);
  const materials = Object.fromEntries([...ids].sort().map(id =>
    [id, { name: text(t.ItemTable[id].name), image: '/endfield/materials/' + id + '.webp' }]));
  const skillRanks = Object.fromEntries(Object.keys(operators).flatMap(id => buildSkillRanks(id, t, text)));
  return { gear, sets, operators, weapons, essences, materials, costs, skillRanks, upgrades };
}

export async function syncBuilds(fetcher = fetch) {
  const ref = pinnedRef(UPSTREAM_REPO);
  const pin = ref === 'main' ? read(LOCK).repositories[UPSTREAM_REPO].commit : ref;
  const data = buildData(await readTables(fetcher, pin, TABLES), read('data/endfield-reference.json'));
  console.log(data.gear.length, 'gear,', data.sets.length, 'sets,', Object.keys(data.operators).length, 'operators,',
    Object.keys(data.weapons).length, 'weapons,', data.essences.length, 'essences');
  const previous = fs.existsSync(FILE) ? read(FILE) : null;
  for (const category of ['gear', 'sets', 'essences']) {
    const ids = new Set(data[category].map(x => x.id));
    required(ids.size && ids.size === data[category].length && previous?.[category].every(x => ids.has(x.id)) !== false,
      'incomplete or duplicate ' + category);
  }
  if (!process.argv.includes('--dry-run')) {
    const temporary = FILE + '.' + process.pid + '.tmp';
    try {
      fs.writeFileSync(temporary, JSON.stringify(data) + '\n');
      fs.renameSync(temporary, FILE);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await syncBuilds();
