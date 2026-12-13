#!/usr/bin/env node
/**
 * The game's own words for an operator's record text in the languages its other clients
 * print: Japanese from the JP client, Korean from the KR client, Simplified Chinese from the
 * CN client. Written to data/official-record-text.json for the site's language layer, which
 * shows a reader of one of those languages what their own game shows, and English otherwise.
 *
 * What it covers, per operator: skill names and every level's description, talent names and
 * rows, the trait, potential benefits, base skill names and descriptions, module names,
 * unlock missions, each stage's effect lines, and displayed summons by token id.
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
 * Separately, reviewed CN-only records use the CN client directly. The operator id must
 * be absent from both EN character tables. See native-cn-operators.mjs for the review.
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
 * KEYWORD LINKS. The game underlines a status in its text and explains it on a tap
 * (`<$ba.stun>スタン</>`). The text here is plain, so each operator also carries `links`:
 * for a string that holds such a link, by its place in the operator's text (`skills/0/levels/3`,
 * `baseSkills/<buff id>/description`), as one string of `start:length:term id` per link, space
 * apart, counted in UTF-16 units as JavaScript counts them (`"11:3:ba.stun 15:4:ba.dt.erosion"`,
 * a string so the indented file keeps a place on one line), and `terms`: each linked term's name and the client's
 * own explanation. A link is found by rendering the client's tables a second time with every
 * link turned into a marker, and kept only where the marked rendering, markers removed,
 * equals the plain one. A word the game only colours as a keyword (`<@ba.kw>元素損傷</>`) counts
 * as a link where it is exactly one term's name. A term the game links in two variants (ba.dt.erosion for what an
 * enemy does to an operator, ba.dt.erosion2 for what an operator does to an enemy, "- Ally"
 * in EN) is one term with both explanations, as the site's English keywords are
 * (combat-keywords.mjs). The positions are kept rather than the words, because a term's word
 * is often in a client's text unlinked: JP 移動 is linked 50 times and written plainly 411
 * times (2026-12-08), and Japanese, Korean and Chinese have no word boundaries to tell them
 * apart.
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
import { characterTables, nativeReview, skillReceipt, unkeyedReceipt } from './native-cn-operators.mjs';
import { summonPhases } from '../build/build-operator-summons.mjs';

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
export function clientTables(read, region) {
  const characters = characterTables(read, region);
  const equip = read('uniequip_table.json') ?? {};
  return { characters, skills: read('skill_table.json') ?? {}, building: read('building_data.json') ?? {}, equip, battle: read('battle_equip_table.json') ?? {},
    terms: read('gamedata_const.json')?.termDescriptionDict ?? {} };
}

/* ---- keyword links ---- */

// Private-use characters: no table writes them, and stripRichText leaves them alone.
const OPEN = '\uE000', MID = '\uE001', CLOSE = '\uE002';
const LINK = /<\$([a-z0-9_.]+)>((?:(?!<\/>)[^\uE000-\uE002])*?)<\/>/gi;
const MARKER = /\uE000([^\uE001]*)\uE001([^\uE002]*)\uE002/g;

// The game colours a keyword without linking it (`<@ba.kw>元素損傷</>` in Botani's trait).
const KEYWORD = /<@ba\.kw>([^<\uE000-\uE002]*)<\/>/g;

/** Each status or damage term's name in a client, where exactly one term has it, by name. */
function termNames(terms) {
  const ids = new Map();
  for (const [id, term] of Object.entries(terms ?? {})) {
    if (!id.startsWith('ba.') || !term?.termName) continue;
    // An ally variant (ba.dt.erosion2) is its base's term.
    const base = /^(.*\D)2$/.exec(id)?.[1];
    const own = base && terms[base] ? base : id;
    ids.set(term.termName, [...new Set([...(ids.get(term.termName) ?? []), own])]);
  }
  return new Map([...ids].filter(([, found]) => found.length === 1).map(([name, [id]]) => [name, id]));
}

/**
 * The tables with every keyword link turned into a marker that survives the rendering. A word
 * the game colours as a keyword without a link is marked too when it is exactly one term's
 * name, as the English page explains "Elemental Injury" wherever it reads it.
 */
export function markedTables(tables) {
  const names = termNames(tables.terms);
  const mark = value => JSON.parse(JSON.stringify(value)
    .replace(LINK, (_, id, words) => `${OPEN}${id}${MID}${words}${CLOSE}`)
    .replace(KEYWORD, (whole, words) => (names.has(words) ? `${OPEN}${names.get(words)}${MID}${words}${CLOSE}` : whole)));
  return { ...tables, characters: mark(tables.characters), skills: mark(tables.skills), building: mark(tables.building), equip: mark(tables.equip), battle: mark(tables.battle),
    ...(tables.meta ? { meta: mark(tables.meta) } : {}) };
}

/** A marked string as its plain text and the links in it, or null where it has none. */
export function linksOf(marked) {
  if (typeof marked !== 'string' || !marked.includes(OPEN)) return null;
  const links = [];
  let plain = '';
  let at = 0;
  for (const match of marked.matchAll(MARKER)) {
    plain += marked.slice(at, match.index);
    const words = match[2];
    if (words) links.push([plain.length, words.length, match[1]]);
    plain += words;
    at = match.index + match[0].length;
  }
  plain += marked.slice(at);
  return /[\uE000-\uE002]/.test(plain) ? null : { plain, links };
}

/* A term's two variants: what an enemy does to an operator (ba.dt.erosion) and what an operator
   does to an enemy (ba.dt.erosion2, "Corrosion - Ally" in EN). EN's names decide the pairing. */
const allyOf = (id, enTerms, variants) => variants?.[id] ?? (String(enTerms[`${id}2`]?.termName ?? '').endsWith(' - Ally') ? `${id}2` : null);
const baseOf = (id, enTerms, variants) => {
  const base = /^(.*\D)2$/.exec(id)?.[1];
  return base && allyOf(base, enTerms, variants) === id ? base : id;
};

/** A linked term in a client's words: its name, and the explanation for each side it has. */
function clientTerm(id, terms, enTerms, variants) {
  const own = terms[id];
  if (!own?.termName) return null;
  const ally = allyOf(id, enTerms, variants);
  if (variants?.[id] && (!own.description || !terms[ally]?.description)) {
    throw new Error(`Missing CN explanations for ${id} and ${ally}`);
  }
  const enemies = ally && terms[ally]?.description ? stripRichText(terms[ally].description) : null;
  return { name: String(own.termName).trim(), description: stripRichText(own.description), ...(enemies ? { enemies } : {}) };
}

/**
 * The links in an operator's text: walks the plain text and the marked rendering together and
 * keeps the links of each string whose marked rendering, markers removed, is the plain one.
 */
export function operatorLinks(plainText, markedText, client, enTerms, variants) {
  const links = {};
  const terms = {};
  const walk = (plain, marked, at) => {
    if (typeof plain === 'string') {
      const found = linksOf(marked);
      if (!found || found.plain !== plain) return;
      const kept = [];
      for (const [start, length, id] of found.links) {
        const base = baseOf(id, enTerms, variants);
        const term = terms[base] ?? clientTerm(base, client.terms, enTerms, variants);
        if (!term) continue;
        terms[base] = term;
        kept.push(`${start}:${length}:${base}`);
      }
      if (kept.length) links[at.join('/')] = kept.join(' ');
      return;
    }
    if (plain && typeof plain === 'object' && marked && typeof marked === 'object') {
      for (const key of Object.keys(plain)) walk(plain[key], marked[key], [...at, key]);
    }
  };
  walk(plainText, markedText, []);
  return Object.keys(links).length ? { links: sorted(links), terms: sorted(terms) } : null;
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

const modulePrefix = equip => `${equip.typeName1}-${({ A: 'α', B: 'β', D: 'Δ' }[equip.typeName2] ?? equip.typeName2)}: `;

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
    const prefix = module.type === 'Upgrade' ? modulePrefix(enEquip) : '';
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

function summonText(summons, en, client, owner) {
  const out = {};
  for (const summon of summons) {
    const enToken = en.characters[summon.id];
    const clientToken = client.characters[summon.id];
    if (!enToken || !clientToken?.phases?.length
      || !en.characters[owner]?.displayTokenDict?.[summon.id]
      || !client.characters[owner]?.displayTokenDict?.[summon.id]) continue;
    const name = enToken.name === summon.name ? stripRichText(clientToken.name) : '';
    const paired = summon.description && stripRichText(enToken.description) === summon.description
      && !!attempt(() => same(summon.phases, summonPhases(enToken)) && same(summon.phases, summonPhases(clientToken)));
    const description = paired ? stripRichText(clientToken.description) : '';
    if (name || description) out[summon.id] = { ...(name ? { name } : {}), ...(description ? { description } : {}) };
  }
  return out;
}

/** One operator's text in one client, or null when nothing paired. */
export function operatorText(record, en, client, summons = []) {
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
  const tokens = summonText(summons, en, client, id);
  if (Object.keys(tokens).length) text.summons = sorted(tokens);
  return Object.keys(text).length ? text : null;
}

/* ---- Reviewed CN records without a Global counterpart ---- */

const nativeLine = value => stripRichText(value).replaceAll('\\n', '\n');

function nativeSkill(source, slot, receipt, original, client) {
  const id = slot?.skillId;
  const skill = client.skills[id];
  if (!source || !receipt || id !== receipt.id || skill?.skillId !== id || !id) return null;
  // Check the original table for both renderings. The other copy carries keyword markers.
  if (skillReceipt(source, original.skills[id]) !== receipt.sha256) return null;
  const name = skill.levels[0]?.name?.trim();
  const ranks = skillRows(skill);
  if (!name || !ranks.length || ranks.length !== source.levels.length) return null;
  for (const [i, rank] of ranks.entries()) {
    const row = source.levels[i];
    const duration = ['–', '∞'].includes(row.duration) ? null : row.duration;
    if (row.level !== rank.level || row.mastery !== rank.mastery || row.spCost !== rank.spCost
      || row.initialSp !== rank.initialSp || duration !== rank.duration || !rank.description) return null;
  }
  return { name, levels: ranks.map(rank => rank.description.replaceAll('\\n', '\n')) };
}

function nativeTalents(record, character, review, meta) {
  let source = rows(record.talents);
  const groups = namedTalents(character).map(({ talent }) => talent.candidates);
  // Koromaru's six source slots are a replacement chain. The app merges them
  // into one talent with six named rows, which is also how the CN client stores it.
  if (record.internalName === 'char_4220_kormr') {
    if (groups.length !== 1 || groups[0].length !== 6 || source.length !== 6
      || source.some((slot, i) => slot.rows?.length !== 1 || (i > 0 && !slot.name?.includes('Replaces'))
        || groups[0][i].requiredPotentialRank !== i)) return null;
    source = [{ rows: source.map(slot => slot.rows[0]) }];
  }
  const masters = review.masters ?? [];
  if (groups.length + masters.length !== source.length) return null;
  const talents = groups.map((group, index) => {
    const expected = rows(source[index]?.rows);
    if (group.length !== expected.length) return null;
    for (const [i, candidate] of group.entries()) {
      const stage = { PHASE_0: 'Base', PHASE_1: 'Elite 1', PHASE_2: 'Elite 2' }[candidate.unlockCondition?.phase];
      const potential = candidate.requiredPotentialRank ? `Potential ${candidate.requiredPotentialRank + 1}` : null;
      if (!stage || !candidate.name || !candidate.description || stage !== expected[i].stage || potential !== expected[i].potential) return null;
    }
    const names = group.map(row => row.name);
    return { name: names.at(-1), rows: group.map(row => nativeLine(row.description)),
      ...(new Set(names).size > 1 ? { rowNames: names } : {}) };
  });
  // Mechanist's last six entries are Integrated Strategies masteries, in the menu's
  // declared order. The combat-only master table omits rows and reverses I and II.
  if (masters.length && !same(meta?.charIdMasterListMap?.[record.internalName], masters)) return null;
  for (const id of masters) {
    const entry = meta.charMasterDataMap?.[id];
    const levels = rows(entry?.levelList);
    if (entry?.charId !== record.internalName || entry.masterId !== id || !levels.length
      || levels.length !== source[talents.length]?.rows?.length
      || levels.some((l, i) => l.level !== i + 1 || !l.name || l.name !== levels[0].name || !l.description)) return null;
    talents.push({ name: levels[0].name, rows: levels.map(row => nativeLine(row.description)) });
  }
  return talents.some(Boolean) ? talents : null;
}

function nativeBaseSkills(record, building) {
  const out = {};
  const slots = building.chars?.[record.internalName]?.buffChar;
  const skills = rows(record.baseSkills);
  for (const skill of skills) {
    const id = skill.buffId;
    const entries = rows(slots?.[skill.slot]?.buffData).filter(b => b.buffId === id);
    const buff = building.buffs?.[id];
    if (!id || buff?.buffId !== id || skills.filter(b => b.buffId === id).length !== 1 || entries.length !== 1
      || rows(slots).flatMap(slot => rows(slot.buffData)).filter(b => b.buffId === id).length !== 1
      || entries[0].cond?.phase !== `PHASE_${skill.phase}` || entries[0].cond.level !== skill.level
      || !buff?.buffName || !buff.description) continue;
    out[id] = { name: buff.buffName, description: nativeLine(buff.description) };
  }
  return sorted(out);
}

// An extra printed modifier in the record (e.g. Makoto's +0.4) must not
// disappear on a language switch. This veto runs after the owner and id checks.
const printedNumbers = text => (String(linksOf(text)?.plain ?? text).match(/\d+(?:\.\d+)?/g) ?? []).sort();

function nativeStages(source, equip, battle, names) {
  if (!battle) return null;
  const stages = moduleStages(equip, battle, names, () => '');
  if (!stages.length || stages.length !== source.stages?.length) return null;
  const out = [];
  // The reader merges lines using the record's labels. Keep the entire source group
  // when even one kind differs (including Jacinta, Timeslot and Makoto at Stage 1).
  for (const [i, stage] of stages.entries()) {
    const recorded = source.stages[i];
    const kinds = labelKinds(stage.effectLabel);
    const expected = labelKinds(recorded.effectLabel);
    // A single talent can wrap onto two lines (Alga). One label still owns both.
    const lines = kinds.length === 1 && stage.effectText ? [stage.effectText] : stage.effectText?.split('\n') ?? [];
    if (recorded.stage !== stage.stage || recorded.attributesIncreased !== stage.attributesIncreased
      || !same(printedNumbers(recorded.effectText), printedNumbers(stage.effectText))
      || !same(expected.map(k => k.kind), kinds.map(k => k.kind)) || kinds.some(k => k.kind === 'other')
      || kinds.length !== lines.length || lines.some(line => !line.trim())) return null;
    out.push({ effects: kinds.map((k, j) => ({ ...k, text: lines[j].replaceAll('\\n', '\n') })) });
  }
  return out;
}

function nativeModules(record, client) {
  const out = {};
  const owner = record.internalName;
  const ids = rows(client.equip.charEquip?.[owner]);
  for (const source of rows(record.modules)) {
    const id = source.moduleId;
    const equip = client.equip.equipDict?.[id];
    if (!id || ids.filter(key => key === id).length !== 1 || equip?.charId !== owner || equip.uniEquipId !== id
      || !equip.uniEquipName || equip.type !== ({ Upgrade: 'ADVANCED', Original: 'INITIAL' })[source.type]) continue;
    const prefix = source.type === 'Upgrade' ? modulePrefix(equip) : '';
    if (!source.name.startsWith(prefix)) continue;
    const entry = { name: prefix + equip.uniEquipName };
    const missions = rows(equip.missionList);
    if (source.mission?.requirement1 && source.mission?.requirement2 && missions.length === 2
      && missions.every((key, i) => {
        const row = client.equip.missionList?.[key];
        return row?.uniEquipId === id && row.uniEquipMissionId === key && row.uniEquipMissionSort === i + 1 && row.desc;
      })) entry.missions = missions.map(key => nativeLine(client.equip.missionList[key].desc));
    if (source.type === 'Upgrade') {
      const stages = nativeStages(source, equip, client.battle[id], talentNamesOf(client.characters[owner]));
      if (stages) entry.stages = stages;
    }
    out[id] = entry;
  }
  return sorted(out);
}

/** The CN client's text for reviewed slots, before any English overlay is applied. */
export function nativeOperatorText(record, review, original, client = original, tokens = []) {
  const c = client.characters[record.internalName];
  const text = {};
  const recorded = rows(record.skills?.skillList);
  if (recorded.length === c.skills?.length && recorded.length === review.skills.length) {
    const skills = recorded.map((skill, i) => nativeSkill(skill, c.skills[i], review.skills[i], original, client));
    if (skills.some(Boolean)) text.skills = skills;
  }
  if (unkeyedReceipt(record, original) === review.unkeyed) {
    const talents = nativeTalents(record, c, review, client.meta);
    if (talents) text.talents = talents;
    const trait = officialTrait(c);
    if (trait && typeof trait === typeof record.trait && (typeof trait === 'string' || same(Object.keys(trait), Object.keys(record.trait ?? {})))) {
      text.trait = typeof trait === 'string' ? trait.replaceAll('\\n', '\n')
        : Object.fromEntries(Object.entries(trait).map(([key, line]) => [key, line.replaceAll('\\n', '\n')]));
    }
    const ranks = rows(record.potential?.levels);
    if (ranks.length && ranks.length === c.potentialRanks?.length
      && ranks.every((row, i) => row.level === i + 2 && c.potentialRanks[i].description)) {
      text.potentials = c.potentialRanks.map(rank => nativeLine(rank.description));
    }
  }
  const base = nativeBaseSkills(record, client.building);
  if (Object.keys(base).length) text.baseSkills = base;
  const modules = nativeModules(record, client);
  if (Object.keys(modules).length) text.modules = modules;
  const summons = {};
  for (const token of tokens) {
    const native = client.characters[token.id];
    if (!c.displayTokenDict?.[token.id] || !native?.name || native.name !== token.name || !native.description
      || !same(token.phases, summonPhases(native))) continue;
    summons[token.id] = { name: native.name, description: nativeLine(native.description) };
  }
  if (Object.keys(summons).length) text.summons = sorted(summons);
  return Object.keys(text).length ? text : null;
}

/** The text file from the site's records and each client's tables. */
export function officialRecordText(records, en, clients, summons = {}, supplement = []) {
  const languages = {};
  for (const language of Object.keys(LANGUAGES)) {
    const operators = {};
    const client = clients[language];
    const marked = markedTables(client);
    for (const record of records) {
      if (!record.name) continue;
      const tokens = rows(summons[record.internalName]);
      const review = nativeReview(record, language, en, client);
      if (record.sourceRegion === 'CN' && !review) continue;
      const render = tables => review ? nativeOperatorText(record, review, client, tables, tokens) : operatorText(record, en, tables, tokens);
      const text = render(client);
      if (!text) continue;
      // A CN-only status can have two sides before the EN client names them. Use only
      // the explicit enemyTerm pairing scoped to this operator, never a guessed suffix.
      const variants = review ? Object.fromEntries(supplement.filter(t => t.enemyTerm && t.scopes?.[record.internalName])
        .map(t => [t.term, t.enemyTerm])) : undefined;
      const links = () => operatorLinks(text, render(marked), client, en.terms ?? {}, variants);
      const keywords = review ? links() : attempt(links);
      operators[record.name] = { id: record.internalName, ...text, ...(keywords ?? {}) };
    }
    languages[language] = sorted(operators);
  }
  return { version: 1, languages: LANGUAGES, text: languages };
}

function readClient(excel, label, native) {
  const read = file => {
    const at = path.join(excel, file);
    if (!fs.existsSync(at)) throw new Error(`${label}: ${at} is missing`);
    return JSON.parse(fs.readFileSync(at, 'utf8'));
  };
  const tables = clientTables(read, native && (label === 'CN' || label === 'EN') ? label : undefined);
  if (native && label === 'CN') tables.meta = read('char_meta_table.json');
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
  const records = siteRecords(root);
  const native = records.some(record => record.sourceRegion === 'CN');
  const en = readClient(excel.en, 'EN', native);
  const clients = Object.fromEntries(Object.entries(LANGUAGES).map(([language, region]) => [language, readClient(excel[region], region.toUpperCase(), native)]));
  const summonsPath = path.join(root, 'data/operator-summons.json');
  const summons = fs.existsSync(summonsPath) ? JSON.parse(fs.readFileSync(summonsPath, 'utf8')) : {};
  const supplement = native ? JSON.parse(fs.readFileSync(path.join(root, 'data/combat-keyword-supplement.json'), 'utf8')).terms : [];
  const file = officialRecordText(records, en, clients, summons, supplement);
  const counts = {};
  for (const [language, operators] of Object.entries(file.text)) {
    const values = Object.values(operators);
    const items = kind => values.reduce((sum, op) => sum + (Array.isArray(op[kind]) ? op[kind].filter(Boolean).length : op[kind] && typeof op[kind] === 'object' ? Object.keys(op[kind]).length : op[kind] ? 1 : 0), 0);
    counts[language] = { operators: values.length, skills: items('skills'), talents: items('talents'), traits: items('trait'), potentials: items('potentials'), baseSkills: items('baseSkills'), modules: items('modules'), summons: items('summons'), links: items('links') };
    const globalPairs = values.filter(op => Object.hasOwn(en.characters, op.id)).length;
    if (globalPairs < records.length * LEAST_SHARE) throw new Error(`${language}: only ${globalPairs} of ${records.length} operators paired`);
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
