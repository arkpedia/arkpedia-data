#!/usr/bin/env node
/**
 * The game's own names for operators, outfits and branches in the languages its other
 * clients print: Japanese from the JP client, Korean from the KR client, Simplified Chinese
 * from the CN client. Written to data/official-names.json for the site's language layer,
 * which shows a reader of one of those languages the name their own game shows.
 *
 * Every name is joined on the game's id, never on a display name:
 *
 *   - an operator by its record's `internalName` (char_002_amiya), in character_table or,
 *     for Amiya's other forms, char_patch_table;
 *   - an outfit by its `skinId` in data/skins.json (char_002_amiya@winter#1), in skin_table;
 *   - a branch by the id the EN client's uniequip_table gives the site's branch name
 *     (Marksman -> fastshot), and only when that English name belongs to one id.
 *
 * The operator records' own `otherLanguages` are not a source: they were typed in from the
 * wiki, and against these tables 54 of 404 Japanese and 17 of 396 Korean names differed
 * (2026-12-08): typing slips, a space inside an alter's name, and the collaboration
 * operators whose official JP and KR name is the Latin one ("Blitz").
 *
 * What is left out, each on purpose:
 *
 *   - A name a client does not have. An operator not yet released on JP has no `ja`, and
 *     the site prints English for it. Nothing is transliterated or guessed.
 *   - Traditional Chinese. No mirror carries the TW client's tables, and a zh-TW name
 *     derived from the zh-CN one would be a guess: the two clients name operators apart.
 *   - Class names (Vanguard, Guard, ...). No table carries them; they are interface text.
 *
 * A name that equals the English one is kept: it is that client's official name.
 *
 * The file has no times and its keys are sorted, so a quiet night writes the same bytes.
 * A table that is missing, or too short to be the real one, fails the stage, and
 * yesterday's file stays.
 *
 * Run after the stage refresh (EN tables) and upstream-cn (CN tables):
 *   node scripts/sync/sync-official-names.mjs
 * The JP and KR tables are checked out here, from the same repository and pinned commit as
 * the EN ones (scripts/lib/upstream.sh). ARKPEDIA_EN, ARKPEDIA_CN and ARKPEDIA_REGIONAL
 * point it at other checkouts; with ARKPEDIA_REGIONAL set nothing is fetched.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const OUTPUT = 'data/official-names.json';
/** Each language and the client whose tables print it. */
export const LANGUAGES = { ja: 'jp', ko: 'kr', 'zh-CN': 'cn' };
const OPERATOR_FOLDERS = /^operators-\dstar$/;
/* The fewest rows a real table has, well under today's (EN 2026-12: 1,100 characters with
   tokens and traps, 494 named outfits, 76 branches): a truncated download must not empty
   the file. */
const FEWEST = { characters: 600, outfits: 300, branches: 50 };

const text = value => (typeof value === 'string' ? value.trim() : '');
const sorted = object => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** One client's names by game id: {characters, outfits, branches}, each id -> name. */
export function clientNames(tables) {
  const characters = {};
  for (const source of [tables.patch?.patchChars, tables.characters]) {
    for (const [id, row] of Object.entries(source ?? {})) if (text(row?.name)) characters[id] = text(row.name);
  }
  const outfits = {};
  for (const [id, row] of Object.entries(tables.skins?.charSkins ?? {})) {
    if (text(row?.displaySkin?.skinName)) outfits[id] = text(row.displaySkin.skinName);
  }
  const branches = {};
  for (const [id, row] of Object.entries(tables.modules?.subProfDict ?? {})) {
    if (text(row?.subProfessionName)) branches[id] = text(row.subProfessionName);
  }
  return { characters, outfits, branches };
}

/**
 * The names file from the site's records and each client's names.
 *
 * @param site {operators: [{name, internalName, branch}], skins: [{name, model, skinId}]}
 * @param english the EN client's names (clientNames), for the branch ids
 * @param clients {ja: clientNames, ko: clientNames, 'zh-CN': clientNames}
 */
export function officialNames(site, english, clients) {
  const named = (kind, id) => {
    const names = {};
    for (const language of Object.keys(LANGUAGES)) {
      const name = clients[language]?.[kind]?.[id];
      if (name) names[language] = name;
    }
    return names;
  };
  const operators = {};
  for (const operator of site.operators) {
    if (!operator.name || !operator.internalName) continue;
    const names = named('characters', operator.internalName);
    if (Object.keys(names).length) operators[operator.name] = { id: operator.internalName, ...names };
  }
  const outfits = {};
  for (const skin of site.skins) {
    if (!skin.skinId) continue;
    const names = named('outfits', skin.skinId);
    if (Object.keys(names).length) outfits[skin.skinId] = { name: skin.name, model: skin.model, ...names };
  }
  // A site branch is an English name; the EN client says which id carries it. Two ids
  // under one English name (none today) would make the join a guess, so it is left out.
  const ids = new Map();
  for (const [id, name] of Object.entries(english.branches)) ids.set(name.toLowerCase(), [...(ids.get(name.toLowerCase()) ?? []), id]);
  const branches = {};
  for (const branch of new Set(site.operators.map(operator => operator.branch).filter(Boolean))) {
    const found = ids.get(branch.toLowerCase()) ?? [];
    if (found.length !== 1) continue;
    const names = named('branches', found[0]);
    if (Object.keys(names).length) branches[branch] = { id: found[0], ...names };
  }
  return { version: 1, languages: LANGUAGES, operators: sorted(operators), outfits: sorted(outfits), branches: sorted(branches) };
}

function readTables(excel, label) {
  const read = file => {
    const at = path.join(excel, file);
    if (!fs.existsSync(at)) throw new Error(`${label}: ${at} is missing`);
    return JSON.parse(fs.readFileSync(at, 'utf8'));
  };
  const names = clientNames({ characters: read('character_table.json'), patch: read('char_patch_table.json'), skins: read('skin_table.json'), modules: read('uniequip_table.json') });
  for (const [kind, fewest] of Object.entries(FEWEST)) {
    const count = Object.keys(names[kind]).length;
    if (count < fewest) throw new Error(`${label}: ${count} ${kind} with a name, fewer than the ${fewest} a real table has`);
  }
  return names;
}

function siteRecords(root) {
  const data = path.join(root, 'data');
  const operators = fs.readdirSync(data).filter(folder => OPERATOR_FOLDERS.test(folder)).sort().flatMap(folder =>
    fs.readdirSync(path.join(data, folder)).filter(file => file.endsWith('.json')).sort().map(file => {
      const { name, internalName, branch } = JSON.parse(fs.readFileSync(path.join(data, folder, file), 'utf8'));
      return { name, internalName, branch };
    }));
  const skins = JSON.parse(fs.readFileSync(path.join(data, 'skins.json'), 'utf8'));
  return { operators, skins: (Array.isArray(skins) ? skins : skins.skins ?? []).map(({ name, model, skinId }) => ({ name, model, skinId })) };
}

/** Writes data/official-names.json under `root` from the four clients' excel folders. */
export function syncOfficialNames(root, excel) {
  const english = readTables(excel.en, 'EN');
  const clients = Object.fromEntries(Object.entries(LANGUAGES).map(([language, region]) => [language, readTables(excel[region], region.toUpperCase())]));
  const site = siteRecords(root);
  const names = officialNames(site, english, clients);
  const counts = Object.fromEntries(Object.keys(LANGUAGES).map(language => [language, {
    operators: Object.values(names.operators).filter(row => row[language]).length,
    outfits: Object.values(names.outfits).filter(row => row[language]).length,
    branches: Object.values(names.branches).filter(row => row[language]).length,
  }]));
  // The site's released operators are in the JP and KR clients almost to a row; a join that
  // found few of them read the wrong table or lost the ids, and must not replace the file.
  for (const [language, count] of Object.entries(counts)) {
    if (count.operators < site.operators.length * 0.6) throw new Error(`${language}: only ${count.operators} of ${site.operators.length} operators have a name`);
  }
  const next = `${JSON.stringify(names, null, 2)}\n`;
  const at = path.join(root, OUTPUT);
  const changed = !fs.existsSync(at) || fs.readFileSync(at, 'utf8') !== next;
  if (changed) fs.writeFileSync(at, next);
  // What the site has and no client names, for the run's log: a branch here is one the EN
  // client spells another way (or gives to two ids), and the site prints English for it.
  const unnamed = {
    operators: site.operators.map(operator => operator.name).filter(name => name && !names.operators[name]).sort(),
    branches: [...new Set(site.operators.map(operator => operator.branch).filter(Boolean))].filter(branch => !names.branches[branch]).sort(),
  };
  return { counts, changed, unnamed, operators: site.operators.length, outfits: site.skins.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const root = process.cwd();
  try {
    let regional = process.env.ARKPEDIA_REGIONAL;
    if (!regional) {
      // The same repository as the EN tables, at the commit this run pinned for it.
      execFileSync('bash', ['scripts/lib/upstream.sh', 'regional-gamedata', 'https://github.com/ArknightsAssets/ArknightsGamedata.git',
        'default', 'jp/gamedata/excel', 'kr/gamedata/excel'], { cwd: root, stdio: 'inherit' });
      regional = '.cache/upstream/regional-gamedata';
    }
    const result = syncOfficialNames(root, {
      en: path.join(process.env.ARKPEDIA_EN || '.cache/upstream/en-gamedata/en', 'gamedata/excel'),
      cn: path.join(process.env.ARKPEDIA_CN || '.cache/upstream/cn-resource', 'gamedata/excel'),
      jp: path.join(regional, 'jp/gamedata/excel'),
      kr: path.join(regional, 'kr/gamedata/excel'),
    });
    for (const [language, count] of Object.entries(result.counts)) {
      console.log(`  ${language}: ${count.operators} of ${result.operators} operators, ${count.outfits} of ${result.outfits} outfits, ${count.branches} branches`);
    }
    for (const [kind, list] of Object.entries(result.unnamed)) if (list.length) console.log(`  ${kind} no client names (English stays): ${list.join(', ')}`);
    console.log(result.changed ? `Wrote ${OUTPUT}.` : `${OUTPUT} is unchanged.`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
