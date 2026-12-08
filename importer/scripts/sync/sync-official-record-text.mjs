#!/usr/bin/env node
/**
 * The game's own words for an operator's record text in the languages its other clients
 * print: Japanese from the JP client, Korean from the KR client, Simplified Chinese from the
 * CN client. Written to data/official-record-text.json for the site's language layer, which
 * shows a reader of one of those languages what their own game shows, and English otherwise.
 *
 * What it covers, per operator: skill names and every level's description, talent names and
 * rows, the trait, potential benefits, base skill names and descriptions, module names,
 * unlock missions and each stage's effect lines.
 *
 * HOW AN ITEM IS PAIRED. The record's English was built from the EN client's tables by
 * sync-operator-english.mjs. Every item here is rendered from the EN tables by the same code
 * (skillRows, officialTrait, moduleStages, gametext.mjs) and from the other client's tables
 * at the same game id; the client's text is written only where the EN rendering equals the
 * record's English at that place, and the client's numbers and shape equal Global's. So:
 *
 *   - a record whose English was edited by hand keeps its English there;
 *   - a client whose numbers differ (a balance change not on Global) keeps English there;
 *   - an item a client does not have (a newer operator) keeps English.
 *
 * Measured 2026-12-08 over the 443 site operators: every skill, talent, trait, potential,
 * base skill and module the EN tables give is in the JP, KR and CN tables with the same
 * blackboard values.
 *
 * WHAT STAYS OUT, on purpose:
 *   - Traditional Chinese, French, Russian: no client prints them (sync-official-names.mjs).
 *   - Words the site's code assembles around game text ("New trait", "Elite 2", "Level 30",
 *     "Improves Second Talent" comes from the game and is kept): module effect labels are
 *     written as a kind and the client's talent name, for the site's text layer to word.
 *   - Profiles, archive files and voice lines: a later stage.
 *
 * The file has no times and its keys are sorted, so a quiet night writes the same bytes.
 * A table that is missing or too short, or a language that pairs with too few operators,
 * fails the stage, and yesterday's file stays.
 *
 * Run after official-names, whose JP and KR checkout it reuses:
 *   node scripts/sync/sync-official-record-text.mjs
 * ARKPEDIA_EN, ARKPEDIA_CN and ARKPEDIA_REGIONAL point it at other checkouts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { normaliseBaseSkillText, stripRichText } from '../lib/gametext.mjs';
import { officialTrait, skillRows } from './sync-operator-english.mjs';
import { moduleStages } from './module-stages.mjs';
import { LANGUAGES } from './sync-official-names.mjs';

export const OUTPUT = 'data/official-record-text.json';
export { LANGUAGES };
const OPERATOR_FOLDERS = /^operators-\dstar$/;
/* The fewest rows a real table has, well under today's (EN 2026-12: 1,291 characters with
   patch forms, ~3,000 skills, ~1,300 base skills, ~500 modules). */
const FEWEST = { characters: 600, skills: 1500, buffs: 600, modules: 300 };
/* Under this share of the site's operators paired, a language read the wrong tables. */
const LEAST_SHARE = 0.6;

const rows = value => (Array.isArray(value) ? value : []);
const sorted = object => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const board = list => rows(list).map(entry => [String(entry?.key).toLowerCase(), entry?.valueStr ?? entry?.value]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
const talentNamesOf = character => rows(character?.talents).flatMap(talent => rows(talent.candidates).map(c => c.name)).filter(Boolean);

/** One client's tables, by the keys the pairing reads. */
export function clientTables(read) {
  const characters = { ...(read('character_table.json') ?? {}), ...(read('char_patch_table.json')?.patchChars ?? {}) };
  const equip = read('uniequip_table.json') ?? {};
  return { characters, skills: read('skill_table.json') ?? {}, building: read('building_data.json') ?? {}, equip, battle: read('battle_equip_table.json') ?? {} };
}

function attempt(fn) {
  try { return fn(); } catch { return null; }
}

/* ---- each kind: [record place, English check, client text] ---- */

/** Skill i: the client's name and level descriptions, where EN's rendering is the record's. */
function skillText(recordSkill, enSkill, clientSkill) {
  if (!recordSkill || !enSkill || !clientSkill) return null;
  if (rows(enSkill.levels).length !== rows(clientSkill.levels).length) return null;
  const sameNumbers = rows(enSkill.levels).every((level, i) => same(board(level.blackboard), board(clientSkill.levels[i].blackboard)) && level.duration === clientSkill.levels[i].duration);
  if (!sameNumbers) return null;
  const en = attempt(() => skillRows(enSkill));
  const client = attempt(() => skillRows(clientSkill));
  if (!en || !client) return null;
  const recorded = rows(recordSkill.levels);
  if (recorded.length !== en.length || !en.every((row, i) => row.description === recorded[i]?.description)) return null;
  const name = String(clientSkill.levels?.[0]?.name ?? '').trim();
  return { ...(name ? { name } : {}), levels: client.map(row => row.description) };
}

/**
 * The talents the record keeps from the game, in game order: the named ones (and a visible
 * nameless one, which keeps the record's own and is left out here). Hidden internal talents
 * take no record talent (officialTalents in sync-operator-english.mjs).
 */
function namedTalents(character) {
  return rows(character?.talents).map((talent, index) => ({ talent, index }))
    .filter(({ talent }) => rows(talent.candidates).some(candidate => candidate.name));
}

function talentText(recordTalents, enCharacter, clientCharacter) {
  const en = namedTalents(enCharacter);
  const client = namedTalents(clientCharacter);
  if (en.length !== client.length) return null;
  return en.map(({ talent, index }, position) => {
    const recorded = recordTalents[position];
    const other = client[position];
    if (!recorded || other.index !== index) return null;
    const enRows = rows(talent.candidates);
    const clientRows = rows(other.talent.candidates);
    if (enRows.length !== clientRows.length || rows(recorded.rows).length !== enRows.length) return null;
    if (!enRows.every((candidate, i) => same(board(candidate.blackboard), board(clientRows[i].blackboard)))) return null;
    if (!enRows.every((candidate, i) => stripRichText(candidate.description) === recorded.rows[i]?.description)) return null;
    // A talent whose name changes along the way names each row; one with one name, the talent.
    let carried = null;
    const names = clientRows.map(candidate => (carried = candidate.name || carried));
    const enNames = new Set(enRows.map(candidate => candidate.name).filter(Boolean));
    const out = { name: names.at(-1), rows: clientRows.map(candidate => stripRichText(candidate.description)) };
    if (enNames.size > 1) out.rowNames = names;
    return out;
  });
}

function traitText(recordTrait, enCharacter, clientCharacter) {
  const en = attempt(() => officialTrait(enCharacter));
  if (en == null || !same(en, recordTrait)) return null;
  const enRows = rows(enCharacter?.trait?.candidates);
  const clientRows = rows(clientCharacter?.trait?.candidates);
  if (enRows.length !== clientRows.length || !enRows.every((row, i) => same(board(row.blackboard), board(clientRows[i].blackboard)))) return null;
  const client = attempt(() => officialTrait(clientCharacter));
  // The same shape: one string, or the same promotions.
  if (client == null || typeof client !== typeof en || (typeof en === 'object' && !same(Object.keys(en), Object.keys(client)))) return null;
  return client;
}

function potentialText(recordPotential, enCharacter, clientCharacter) {
  const recorded = rows(recordPotential?.levels);
  const enRanks = rows(enCharacter?.potentialRanks);
  const clientRanks = rows(clientCharacter?.potentialRanks);
  if (!recorded.length || enRanks.length !== clientRanks.length || recorded.length !== enRanks.length) return null;
  return enRanks.map((rank, i) => {
    if (stripRichText(rank.description) !== recorded[i]?.benefit || !same(rank.buff, clientRanks[i].buff)) return null;
    return stripRichText(clientRanks[i].description) || null;
  });
}

function baseSkillText(recordBaseSkills, enBuilding, clientBuilding) {
  const out = {};
  for (const skill of rows(recordBaseSkills)) {
    const en = enBuilding.buffs?.[skill.buffId];
    const client = clientBuilding.buffs?.[skill.buffId];
    if (!skill.buffId || !en || !client) continue;
    if (stripRichText(normaliseBaseSkillText(en.description)) !== skill.description) continue;
    /* normaliseBaseSkillText repairs English spacing only; the other clients' text keeps theirs. */
    const description = stripRichText(client.description);
    if (description) out[skill.buffId] = { name: String(client.buffName ?? '').trim(), description };
  }
  return out;
}

/* moduleStages words each line's label in English: the kind, and the talent it names. */
function labelKinds(effectLabel) {
  return String(effectLabel ?? '').split(' · ').filter(Boolean).map(label => {
    if (label === 'New trait') return { kind: 'newTrait' };
    if (label === 'Trait improved') return { kind: 'traitImproved' };
    const added = /^New talent: (.*)$/.exec(label);
    if (added) return { kind: 'newTalent', name: added[1] };
    const improved = /^(.*) improved$/.exec(label);
    return improved ? { kind: 'talentImproved', name: improved[1] } : { kind: 'other' };
  });
}

function moduleText(recordModules, characterId, en, client) {
  const out = {};
  const enNames = talentNamesOf(en.characters[characterId]);
  const clientNames = talentNamesOf(client.characters[characterId]);
  for (const module of rows(recordModules)) {
    const id = module.moduleId;
    const enEquip = en.equip.equipDict?.[id];
    const clientEquip = client.equip.equipDict?.[id];
    if (!id || !enEquip || !clientEquip) continue;
    const entry = {};
    // The code prefix ("GEE-X: ") is the game's letters in every client.
    const prefix = module.type === 'Upgrade' ? `${enEquip.typeName1}-${({ A: 'α', B: 'β', D: 'Δ' }[enEquip.typeName2] ?? enEquip.typeName2)}: ` : '';
    if (`${prefix}${enEquip.uniEquipName}` === module.name && clientEquip.uniEquipName) entry.name = `${prefix}${clientEquip.uniEquipName}`;
    const missions = table => rows(table.equip === en.equip ? enEquip.missionList : clientEquip.missionList).map(m => table.equip.missionList?.[m]?.desc).filter(Boolean);
    const enMissions = missions(en);
    const clientMissions = missions(client);
    if (module.mission && enMissions.length === clientMissions.length
      && enMissions[0] === module.mission.requirement1 && (enMissions[1] ?? '') === module.mission.requirement2) {
      entry.missions = clientMissions.map(stripRichText);
    }
    const enBattle = en.battle[id];
    const clientBattle = client.battle[id];
    if (module.type === 'Upgrade' && enBattle && clientBattle) {
      const enStages = attempt(() => moduleStages(enEquip, enBattle, enNames, () => ''));
      const clientStages = attempt(() => moduleStages(clientEquip, clientBattle, clientNames, () => ''));
      const recorded = rows(module.stages);
      if (enStages && clientStages && enStages.length === clientStages.length && recorded.length === enStages.length) {
        entry.stages = enStages.map((stage, i) => {
          const other = clientStages[i];
          if (stage.effectText !== recorded[i]?.effectText || stage.attributesIncreased !== other.attributesIncreased) return null;
          const kinds = labelKinds(stage.effectLabel);
          const otherKinds = labelKinds(other.effectLabel);
          const lines = String(other.effectText ?? '').split('\n');
          if (!same(kinds.map(k => k.kind), otherKinds.map(k => k.kind)) || kinds.some(k => k.kind === 'other') || lines.length !== kinds.length) return null;
          return { effects: otherKinds.map((k, j) => ({ ...k, text: lines[j] })) };
        });
      }
    }
    if (Object.keys(entry).length) out[id] = entry;
  }
  return out;
}

/** One operator's text in one client, or null when nothing paired. */
export function operatorText(record, en, client) {
  const id = record.internalName;
  const enCharacter = en.characters[id];
  const clientCharacter = client.characters[id];
  if (!id || !enCharacter || !clientCharacter) return null;
  const text = {};
  const skills = rows(enCharacter.skills).map((slot, i) => skillText(record.skills?.skillList?.[i], en.skills[slot.skillId], client.skills[slot.skillId]));
  if (rows(record.skills?.skillList).length === skills.length && skills.some(Boolean)) text.skills = skills;
  const talents = talentText(rows(record.talents), enCharacter, clientCharacter);
  if (talents?.some(Boolean)) text.talents = talents;
  const trait = record.trait == null ? null : traitText(record.trait, enCharacter, clientCharacter);
  if (trait != null) text.trait = trait;
  const potentials = potentialText(record.potential, enCharacter, clientCharacter);
  if (potentials?.some(Boolean)) text.potentials = potentials;
  const baseSkills = baseSkillText(record.baseSkills, en.building, client.building);
  if (Object.keys(baseSkills).length) text.baseSkills = sorted(baseSkills);
  const modules = moduleText(record.modules, id, en, client);
  if (Object.keys(modules).length) text.modules = sorted(modules);
  return Object.keys(text).length ? text : null;
}

/** The text file from the site's records and each client's tables. */
export function officialRecordText(records, en, clients) {
  const languages = {};
  for (const language of Object.keys(LANGUAGES)) {
    const operators = {};
    for (const record of records) {
      if (!record.name) continue;
      const text = operatorText(record, en, clients[language]);
      if (text) operators[record.name] = { id: record.internalName, ...text };
    }
    languages[language] = sorted(operators);
  }
  return { version: 1, languages: LANGUAGES, text: languages };
}

function readClient(excel, label) {
  const read = file => {
    const at = path.join(excel, file);
    if (!fs.existsSync(at)) throw new Error(`${label}: ${at} is missing`);
    return JSON.parse(fs.readFileSync(at, 'utf8'));
  };
  const tables = clientTables(read);
  const counts = { characters: Object.keys(tables.characters).length, skills: Object.keys(tables.skills).length, buffs: Object.keys(tables.building.buffs ?? {}).length, modules: Object.keys(tables.equip.equipDict ?? {}).length };
  for (const [kind, fewest] of Object.entries(FEWEST)) {
    if (counts[kind] < fewest) throw new Error(`${label}: ${counts[kind]} ${kind}, fewer than the ${fewest} a real table has`);
  }
  return tables;
}

function siteRecords(root) {
  const data = path.join(root, 'data');
  return fs.readdirSync(data).filter(folder => OPERATOR_FOLDERS.test(folder)).sort().flatMap(folder =>
    fs.readdirSync(path.join(data, folder)).filter(file => file.endsWith('.json')).sort()
      .map(file => JSON.parse(fs.readFileSync(path.join(data, folder, file), 'utf8'))));
}

/** Writes data/official-record-text.json under `root` from the four clients' excel folders. */
export function syncOfficialRecordText(root, excel) {
  const en = readClient(excel.en, 'EN');
  const clients = Object.fromEntries(Object.entries(LANGUAGES).map(([language, region]) => [language, readClient(excel[region], region.toUpperCase())]));
  const records = siteRecords(root);
  const file = officialRecordText(records, en, clients);
  const counts = {};
  for (const [language, operators] of Object.entries(file.text)) {
    const values = Object.values(operators);
    const items = kind => values.reduce((sum, op) => sum + (Array.isArray(op[kind]) ? op[kind].filter(Boolean).length : op[kind] && typeof op[kind] === 'object' ? Object.keys(op[kind]).length : op[kind] ? 1 : 0), 0);
    counts[language] = { operators: values.length, skills: items('skills'), talents: items('talents'), traits: items('trait'), potentials: items('potentials'), baseSkills: items('baseSkills'), modules: items('modules') };
    if (values.length < records.length * LEAST_SHARE) throw new Error(`${language}: only ${values.length} of ${records.length} operators paired`);
  }
  const next = `${JSON.stringify(file, null, 1)}\n`;
  const at = path.join(root, OUTPUT);
  const changed = !fs.existsSync(at) || fs.readFileSync(at, 'utf8') !== next;
  if (changed) fs.writeFileSync(at, next);
  return { counts, changed, operators: records.length, bytes: Buffer.byteLength(next) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const root = process.cwd();
  try {
    let regional = process.env.ARKPEDIA_REGIONAL;
    if (!regional) {
      // official-names checked these out this run; upstream.sh keeps a checkout at its pin.
      execFileSync('bash', ['scripts/lib/upstream.sh', 'regional-gamedata', 'https://github.com/ArknightsAssets/ArknightsGamedata.git',
        'default', 'jp/gamedata/excel', 'kr/gamedata/excel'], { cwd: root, stdio: 'inherit' });
      regional = '.cache/upstream/regional-gamedata';
    }
    const result = syncOfficialRecordText(root, {
      en: path.join(process.env.ARKPEDIA_EN || '.cache/upstream/en-gamedata/en', 'gamedata/excel'),
      cn: path.join(process.env.ARKPEDIA_CN || '.cache/upstream/cn-resource', 'gamedata/excel'),
      jp: path.join(regional, 'jp/gamedata/excel'),
      kr: path.join(regional, 'kr/gamedata/excel'),
    });
    for (const [language, count] of Object.entries(result.counts)) console.log(`  ${language}: ${JSON.stringify(count)} of ${result.operators} operators`);
    console.log(result.changed ? `Wrote ${OUTPUT} (${Math.round(result.bytes / 1024)} KB).` : `${OUTPUT} is unchanged.`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
