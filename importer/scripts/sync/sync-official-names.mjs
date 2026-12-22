#!/usr/bin/env node
/**
 * The game's own names for operators, outfits, branches, enemies, materials and stages in the
 * languages its other clients print: Japanese from the JP client, Korean from the KR client, Simplified Chinese
 * from the CN client. Written to data/official-names.json for the site's language layer,
 * which shows a reader of one of those languages the name their own game shows.
 *
 * Every name is joined on the game's id, never on a display name:
 *
 *   - an operator by its record's `internalName` (char_002_amiya), in character_table or,
 *     for Amiya's other forms, char_patch_table;
 *   - an outfit by its `skinId` in data/skins.json (char_002_amiya@winter#1), in skin_table;
 *   - a branch by the id the EN client's uniequip_table gives the site's branch name
 *     (Marksman -> fastshot), and only when that English name belongs to one id;
 *   - an enemy by its record's `id` (enemy_1007_slime) in enemy_handbook_table, keyed by the
 *     record's slug, which the enemy pages and the search link by;
 *   - a material by its `itemId` in data/material-catalogue.json (30011), in item_table, keyed
 *     by the site's name for it. The catalogue is rebuilt later in the same run, so a material
 *     new tonight is named the night after;
 *   - any other item an event's reward list prints (Originite Prime, permits, sanity potions,
 *     event currencies) by the item id data/event-rewards.json gives it, in item_table, keyed by
 *     the site's name like the materials. Only where the EN client gives every id under that
 *     name the site's own name: a name the site worded itself ("... Permit (ten-roll)", an
 *     announcement's name for an item not on Global yet) is not the client's, so the client's
 *     name for the id would say something else. A name over several ids (each rerun's copy of
 *     an event currency) is kept in a language only where that client names every id alike;
 *     a material in the catalogue keeps its catalogue id;
 *   - a faction by its team ID (handbook_team_table); the display lookup keeps the site's labels.
 *   - a stage by its record's `id` (main_01-07) in stage_table, keyed by its slug.
 *     Integrated Strategies and Reclamation use the level IDs from their own mode tables.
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
 *   - Contingency Contract and modes without an entry in stage_table, roguelike_topic_table
 *     or sandbox_perm_table. The site prints their English names.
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
import { clientFactions, factionNames } from './official-factions.mjs';
import { modeStageNames } from './official-mode-stage-names.mjs';

export const OUTPUT = 'data/official-names.json';
/** Each language and the client whose tables print it. */
export const LANGUAGES = { ja: 'jp', ko: 'kr', 'zh-CN': 'cn' };
const OPERATOR_FOLDERS = /^operators-\dstar$/;
/* What an event's reward list holds that is not an item: those are named elsewhere (operators,
   outfits) or not at all (furniture, the free roll). */
const NOT_ITEMS = new Set(['furniture', 'operator', 'outfit', 'free-roll']);
/* The fewest rows a real table has, well under today's (EN 2026-12: 1,100 characters with
   tokens and traps, 494 named outfits, 76 branches, 1,687 enemies, 1,498 items, 3,433
   stages): a truncated download must not empty the file. */
const FEWEST = { characters: 600, outfits: 300, branches: 50, enemies: 1200, items: 1000, stages: 2500 };

const text = value => (typeof value === 'string' ? value.trim() : '');
const sorted = object => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** One client's names by game id: {characters, outfits, branches, enemies, items, stages}, each id -> name. */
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
  const byName = source => Object.fromEntries(Object.entries(source ?? {}).flatMap(([id, row]) => (text(row?.name) ? [[id, text(row.name)]] : [])));
  const factions = clientFactions(tables.teams);
  return { characters, outfits, branches, ...(tables.teams ? { factions } : {}), enemies: byName(tables.enemies?.enemyData), items: byName(tables.items?.items), stages: byName(tables.stages?.stages) };
}

/**
 * The items an event reward list names that the material catalogue does not, with the ids each
 * name was given and the client's names for it: {site name: {ids, names: {language: name}}}.
 * A name joins only where the EN client calls every one of its game ids by that name; a language
 * keeps a name only where that client has every id and names them all alike.
 */
export function rewardItemNames(rewardItems, materials, english, clients) {
  const ids = new Map();
  for (const item of rewardItems ?? []) {
    // An item an announcement listed has no game id there (`announcement:<name>`): not a join.
    if (!item?.name || !item?.id || materials.has(item.name) || String(item.id).startsWith('announcement:')) continue;
    ids.set(item.name, new Set([...(ids.get(item.name) ?? []), String(item.id)]));
  }
  const out = {};
  for (const [name, set] of ids) {
    const list = [...set].sort();
    if (!list.every(id => english.items[id] === name)) continue;
    const names = {};
    for (const language of Object.keys(LANGUAGES)) {
      const found = new Set(list.map(id => clients[language]?.items?.[id]));
      const [only] = found;
      if (found.size === 1 && only) names[language] = only;
    }
    out[name] = { ids: list, names };
  }
  return out;
}

/**
 * The names file from the site's records and each client's names.
 *
 * @param site {operators: [{name, internalName, branch}], skins: [{name, model, skinId}],
 *   enemies: [{slug, id}], items: [{name, itemId}], rewardItems: [{name, id}], stages: [{slug, id}]}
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
  // Enemies and stages by the slug the site links them by, materials by the site's name; each
  // row keeps the game id it was joined on.
  const byId = (records, kind, key, id) => {
    const out = {};
    for (const record of records ?? []) {
      if (!record?.[key] || !record?.[id]) continue;
      const names = named(kind, String(record[id]));
      if (Object.keys(names).length) out[record[key]] = { id: String(record[id]), ...names };
    }
    return sorted(out);
  };
  const factions = factionNames(english.factions, Object.fromEntries(Object.keys(LANGUAGES).map(lang => [lang, clients[lang]?.factions])));
  // The other items a reward list prints, after the materials, under the lowest of their ids.
  const items = byId(site.items, 'items', 'name', 'itemId');
  const materials = new Set((site.items ?? []).map(item => item?.name).filter(Boolean));
  for (const [name, row] of Object.entries(rewardItemNames(site.rewardItems, materials, english, clients))) {
    if (Object.keys(row.names).length) items[name] = { id: row.ids[0], ...row.names };
  }
  return {
    version: 1, languages: LANGUAGES, ...(Object.keys(factions).length ? { factions: sorted(factions) } : {}), operators: sorted(operators), outfits: sorted(outfits), branches: sorted(branches),
    enemies: byId(site.enemies, 'enemies', 'slug', 'id'), items: sorted(items), stages: byId(site.stages, 'stages', 'slug', 'id'),
  };
}

function readTables(excel, label) {
  const read = file => {
    const at = path.join(excel, file);
    if (!fs.existsSync(at)) throw new Error(`${label}: ${at} is missing`);
    return JSON.parse(fs.readFileSync(at, 'utf8'));
  };
  const names = clientNames({
    characters: read('character_table.json'), patch: read('char_patch_table.json'), skins: read('skin_table.json'), modules: read('uniequip_table.json'),
    teams: read('handbook_team_table.json'), enemies: read('enemy_handbook_table.json'), items: read('item_table.json'), stages: read('stage_table.json'),
  });
  for (const [kind, fewest] of Object.entries(FEWEST)) {
    const count = Object.keys(names[kind]).length;
    if (count < fewest) throw new Error(`${label}: ${count} ${kind} with a name, fewer than the ${fewest} a real table has`);
  }
  if (Object.keys(names.factions ?? {}).length < 20) throw new Error(`${label}: faction table is incomplete`);
  // Guard the ordinary stage table independently. Mode records cannot make up for a truncated file.
  const modes = modeStageNames(read('roguelike_topic_table.json'), read('sandbox_perm_table.json'));
  names.stages = { ...modes, ...names.stages };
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
  const folder = name => (fs.existsSync(path.join(data, name)) ? fs.readdirSync(path.join(data, name)).filter(file => file.endsWith('.json')).sort()
    .map(file => JSON.parse(fs.readFileSync(path.join(data, name, file), 'utf8'))) : []);
  const enemies = folder('enemies').flatMap(file => (file.enemies ?? []).map(({ slug, id }) => ({ slug, id })));
  // A V3 map is used by multiple parent operations. Only the parents have
  // localized titles, so the named-operation coverage guard applies to V2.
  const stages = folder('stages').map(({ slug, id, content, reclamationSublevel }) =>
    ({ slug, id, kind: reclamationSublevel ? 'reclamation_sublevel' : content?.kind }));
  const catalogue = path.join(data, 'material-catalogue.json');
  const items = fs.existsSync(catalogue) ? Object.entries(JSON.parse(fs.readFileSync(catalogue, 'utf8')).items ?? {}).map(([name, row]) => ({ name, itemId: row?.itemId })) : [];
  // Every item an event's reward list gives, each with the id the tables gave it.
  const rewardsFile = path.join(data, 'event-rewards.json');
  const rewardItems = [];
  const collect = value => {
    if (Array.isArray(value)) { value.forEach(collect); return; }
    if (!value || typeof value !== 'object') return;
    if (typeof value.name === 'string' && typeof value.kind === 'string' && value.id && !NOT_ITEMS.has(value.kind)) rewardItems.push({ name: value.name, id: String(value.id) });
    Object.values(value).forEach(collect);
  };
  if (fs.existsSync(rewardsFile)) collect(JSON.parse(fs.readFileSync(rewardsFile, 'utf8')).events ?? {});
  return { operators, skins: (Array.isArray(skins) ? skins : skins.skins ?? []).map(({ name, model, skinId }) => ({ name, model, skinId })), enemies, items, rewardItems, stages };
}

/** Writes data/official-names.json under `root` from the four clients' excel folders. */
export function syncOfficialNames(root, excel) {
  const english = readTables(excel.en, 'EN');
  const clients = Object.fromEntries(Object.entries(LANGUAGES).map(([language, region]) => [language, readTables(excel[region], region.toUpperCase())]));
  const site = siteRecords(root);
  const names = officialNames(site, english, clients);
  const materials = new Set(site.items.map(item => item.name).filter(Boolean));
  // The reward items whose site name is the EN client's: the ones a client could name.
  const rewards = Object.keys(rewardItemNames(site.rewardItems, materials, english, clients)).length;
  const counts = Object.fromEntries(Object.keys(LANGUAGES).map(language => [language, {
    operators: Object.values(names.operators).filter(row => row[language]).length,
    outfits: Object.values(names.outfits).filter(row => row[language]).length,
    branches: Object.values(names.branches).filter(row => row[language]).length,
    enemies: Object.values(names.enemies).filter(row => row[language]).length,
    items: Object.entries(names.items).filter(([name, row]) => materials.has(name) && row[language]).length,
    rewards: Object.entries(names.items).filter(([name, row]) => !materials.has(name) && row[language]).length,
    stages: Object.values(names.stages).filter(row => row[language]).length,
  }]));
  // The site's released operators are in the JP and KR clients almost to a row; a join that
  // found few of them read the wrong table or lost the ids, and must not replace the file.
  for (const [language, count] of Object.entries(counts)) {
    for (const kind of ['integrated_strategies', 'reclamation']) {
      const stages = site.stages.filter(stage => stage.kind === kind);
      const joined = stages.filter(stage => names.stages[stage.slug]?.[language]).length;
      if (joined < stages.length * 0.8) throw new Error(`${language}: only ${joined} of ${stages.length} ${kind} stages have a name`);
    }
    if (count.operators < site.operators.length * 0.6) throw new Error(`${language}: only ${count.operators} of ${site.operators.length} operators have a name`);
    // Every site enemy and material joins today; four in five stages do (the rest are modes
    // with tables of their own). Far fewer is a broken join, not a slow client.
    for (const [kind, share] of [['enemies', 0.6], ['items', 0.6], ['stages', 0.5]]) {
      if (count[kind] < site[kind].length * share) throw new Error(`${language}: only ${count[kind]} of ${site[kind].length} ${kind} have a name`);
    }
    // The other reward items apart, so they cannot hide a broken material join: most are on
    // every client (2026-12-10: JP and KR 141 of 141, CN 140); an event not on JP or KR yet is a few.
    if (count.rewards < rewards * 0.6) throw new Error(`${language}: only ${count.rewards} of ${rewards} reward items have a name`);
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
  return { counts, changed, unnamed, operators: site.operators.length, outfits: site.skins.length, enemies: site.enemies.length, items: site.items.length, rewards, stages: site.stages.length };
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
      console.log(`  ${language}: ${count.operators} of ${result.operators} operators, ${count.outfits} of ${result.outfits} outfits, ${count.branches} branches, `
        + `${count.enemies} of ${result.enemies} enemies, ${count.items} of ${result.items} materials, ${count.rewards} of ${result.rewards} other reward items, ${count.stages} of ${result.stages} stages`);
    }
    for (const [kind, list] of Object.entries(result.unnamed)) if (list.length) console.log(`  ${kind} no client names (English stays): ${list.join(', ')}`);
    console.log(result.changed ? `Wrote ${OUTPUT}.` : `${OUTPUT} is unchanged.`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
