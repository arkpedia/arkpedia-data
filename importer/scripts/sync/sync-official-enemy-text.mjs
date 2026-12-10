#!/usr/bin/env node
/**
 * The game's own words for each enemy's handbook text in the languages its other clients
 * print: Japanese from the JP client, Korean from the KR client, Simplified Chinese from the
 * CN client. Written to data/official-enemy-text.json for the site's language layer, which
 * shows a reader of one of those languages what their own handbook shows, and English
 * otherwise. The enemies' names are official-names' (sync-official-names.mjs); this is the
 * rest of what the enemy pages print from enemy_handbook_table:
 *
 *   - the description (`description`, the record's `flavour_text`);
 *   - the ability lines (`abilityList`, the record's `abilities`);
 *   - the race (`raceData`, the record's `race`).
 *
 * HOW AN ITEM IS PAIRED. Each enemy is joined on its record's game `id` (enemy_1007_slime) and
 * keyed by its slug, as official-names keys its name. The record's English was written by
 * build-enemy-records.mjs from the EN handbook; here the EN row and the client's row are both
 * rendered by that builder's own functions (enemy-handbook-text.mjs), and the client's text is
 * written only where the EN rendering equals the record's English. So:
 *
 *   - a record whose English was edited by hand keeps its English there;
 *   - an ability list is written whole or not at all, and only where the client has as many
 *     lines as English, with the same format (normal, title, silence) line by line: the line
 *     a reader sees beside English's silence mark must be the same line. Otherwise that enemy
 *     keeps English abilities in that language (CN reworded 13 enemies' lists, 2026-12-10);
 *   - an enemy a client does not have (a newer one) keeps English.
 *
 * A race is a game id in raceData (sarkaz); the record keeps the EN client's name for it, so
 * a race is joined through the one id the EN client gives that name, as official-names joins
 * a branch, and left out where two ids share it (none today).
 *
 * WHAT STAYS OUT, on purpose:
 *   - Traditional Chinese, French, Russian: no client prints them (sync-official-names.mjs).
 *   - The rank (Normal, Elite, Boss), movement, attack position and damage types: the
 *     record carries the site's words for the client's codes, which are interface text.
 *   - The game's keyword links (`<$ba.stun>`): the text is plain, as the English record's is.
 *
 * The file has no times and its keys are sorted, so a quiet night writes the same bytes.
 * A table that is missing or too short, or a language that pairs with too few enemies,
 * fails the stage, and yesterday's file stays.
 *
 * Run after the stage refresh's enemy-records (the records it pairs with) and official-names,
 * whose JP and KR checkout it reuses:
 *   node scripts/sync/sync-official-enemy-text.mjs
 * ARKPEDIA_EN, ARKPEDIA_CN and ARKPEDIA_REGIONAL point it at other checkouts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { handbookAbilities, handbookDescription } from '../build/enemy-handbook-text.mjs';
import { LANGUAGES } from './sync-official-names.mjs';

export const OUTPUT = 'data/official-enemy-text.json';
export { LANGUAGES };
/* The fewest rows a real handbook has, well under today's (EN 2026-12: 1,687 enemies, 11 races). */
const FEWEST = { enemies: 1200, races: 8 };
/* Under this share of the site's described enemies paired, a language read the wrong tables
   (every one pairs in JP and KR today, all but a handful in CN). */
const LEAST_SHARE = 0.6;

const sorted = object => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const own = (object, key) => (object && typeof object === 'object' && Object.hasOwn(object, key) ? object[key] : undefined);

/** One enemy's handbook text in one client, paired with its record, or null where nothing pairs. */
export function pairedText(record, english, client) {
  if (!english || !client) return null;
  const out = {};
  // The description, where the record's English is the EN handbook's.
  const description = handbookDescription(client);
  if (record.flavour_text && description && handbookDescription(english) === record.flavour_text) out.description = description;
  // The abilities, whole, where the record's are the EN handbook's and the client's lines
  // match them one for one in number and format.
  const abilities = handbookAbilities(client);
  const recordAbilities = Array.isArray(record.abilities) ? record.abilities : [];
  if (recordAbilities.length && same(handbookAbilities(english), recordAbilities)
    && same(abilities.map(a => a.format), recordAbilities.map(a => a.format))) {
    out.abilities = abilities.map(a => a.text);
  }
  return Object.keys(out).length ? out : null;
}

/**
 * The file from the site's enemy records and each client's handbook.
 *
 * @param records [{slug, id, flavour_text, abilities: [{text, format}], race}]
 * @param english the EN client's enemy_handbook_table
 * @param clients {ja, ko, 'zh-CN'}: each client's enemy_handbook_table
 */
export function officialEnemyText(records, english, clients) {
  const enemies = {};
  for (const record of records) {
    if (!record?.slug || !record?.id) continue;
    const row = { id: String(record.id) };
    for (const language of Object.keys(LANGUAGES)) {
      const text = pairedText(record, own(english?.enemyData, record.id), own(clients[language]?.enemyData, record.id));
      if (text) row[language] = text;
    }
    if (Object.keys(row).length > 1) enemies[record.slug] = row;
  }
  // A race by the one id the EN client gives the record's name.
  const ids = new Map();
  for (const [id, race] of Object.entries(english?.raceData ?? {})) {
    if (typeof race?.raceName === 'string' && race.raceName.trim()) ids.set(race.raceName.trim(), [...(ids.get(race.raceName.trim()) ?? []), id]);
  }
  const races = {};
  for (const name of new Set(records.map(record => record?.race).filter(Boolean))) {
    const found = ids.get(name) ?? [];
    if (found.length !== 1) continue;
    const row = { id: found[0] };
    for (const language of Object.keys(LANGUAGES)) {
      const official = own(clients[language]?.raceData, found[0])?.raceName;
      if (typeof official === 'string' && official.trim()) row[language] = official.trim();
    }
    if (Object.keys(row).length > 1) races[name] = row;
  }
  return { version: 1, languages: LANGUAGES, races: sorted(races), enemies: sorted(enemies) };
}

function readHandbook(excel, label) {
  const at = path.join(excel, 'enemy_handbook_table.json');
  if (!fs.existsSync(at)) throw new Error(`${label}: ${at} is missing`);
  const table = JSON.parse(fs.readFileSync(at, 'utf8'));
  const counts = { enemies: Object.keys(table?.enemyData ?? {}).length, races: Object.keys(table?.raceData ?? {}).length };
  for (const [kind, fewest] of Object.entries(FEWEST)) {
    if (counts[kind] < fewest) throw new Error(`${label}: ${counts[kind]} ${kind} in enemy_handbook_table, fewer than the ${fewest} a real table has`);
  }
  return table;
}

function siteRecords(root) {
  const folder = path.join(root, 'data/enemies');
  if (!fs.existsSync(folder)) throw new Error(`${folder} is missing`);
  return fs.readdirSync(folder).filter(file => file.endsWith('.json')).sort()
    .flatMap(file => JSON.parse(fs.readFileSync(path.join(folder, file), 'utf8')).enemies ?? [])
    .map(({ slug, id, flavour_text, abilities, race }) => ({ slug, id, flavour_text, abilities, race }));
}

/** Coverage per language: enemies with any text, descriptions, ability lists written and kept English, races. */
export function coverage(file, records) {
  const counts = {};
  const withAbilities = records.filter(record => Array.isArray(record.abilities) && record.abilities.length).length;
  for (const language of Object.keys(LANGUAGES)) {
    const rows = Object.values(file.enemies).map(row => row[language]).filter(Boolean);
    const abilityLists = rows.filter(row => row.abilities).length;
    counts[language] = {
      enemies: rows.length,
      descriptions: rows.filter(row => row.description).length,
      abilityLists,
      abilityListsEnglish: withAbilities - abilityLists,
      races: Object.values(file.races).filter(row => row[language]).length,
    };
  }
  return counts;
}

/** Writes data/official-enemy-text.json under `root` from the four clients' excel folders. */
export function syncOfficialEnemyText(root, excel) {
  const english = readHandbook(excel.en, 'EN');
  const clients = Object.fromEntries(Object.entries(LANGUAGES).map(([language, region]) => [language, readHandbook(excel[region], region.toUpperCase())]));
  const records = siteRecords(root);
  const file = officialEnemyText(records, english, clients);
  const counts = coverage(file, records);
  const described = records.filter(record => record.flavour_text).length;
  const withAbilities = records.filter(record => record.abilities?.length).length;
  const races = new Set(records.map(record => record.race).filter(Boolean)).size;
  // Each kind on its own: a renamed format code would leave every ability list English while
  // the descriptions still pair.
  for (const [language, count] of Object.entries(counts)) {
    if (count.descriptions < described * LEAST_SHARE) throw new Error(`${language}: only ${count.descriptions} of ${described} described enemies paired`);
    if (count.abilityLists < withAbilities * LEAST_SHARE) throw new Error(`${language}: only ${count.abilityLists} of ${withAbilities} ability lists paired`);
    if (count.races < races * LEAST_SHARE) throw new Error(`${language}: only ${count.races} of ${races} races named`);
  }
  const next = `${JSON.stringify(file, null, 1)}\n`;
  const at = path.join(root, OUTPUT);
  const changed = !fs.existsSync(at) || fs.readFileSync(at, 'utf8') !== next;
  if (changed) fs.writeFileSync(at, next);
  return { counts, changed, enemies: records.length, described, withAbilities, races, bytes: Buffer.byteLength(next) };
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
    const result = syncOfficialEnemyText(root, {
      en: path.join(process.env.ARKPEDIA_EN || '.cache/upstream/en-gamedata/en', 'gamedata/excel'),
      cn: path.join(process.env.ARKPEDIA_CN || '.cache/upstream/cn-resource', 'gamedata/excel'),
      jp: path.join(regional, 'jp/gamedata/excel'),
      kr: path.join(regional, 'kr/gamedata/excel'),
    });
    for (const [language, count] of Object.entries(result.counts)) {
      console.log(`  ${language}: ${count.enemies} of ${result.enemies} enemies, ${count.descriptions} of ${result.described} descriptions, `
        + `${count.abilityLists} of ${result.withAbilities} ability lists (${count.abilityListsEnglish} keep English), ${count.races} of ${result.races} races`);
    }
    console.log(result.changed ? `Wrote ${OUTPUT} (${Math.round(result.bytes / 1024)} KB).` : `${OUTPUT} is unchanged.`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
