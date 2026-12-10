#!/usr/bin/env node
/**
 * The game's own words for the stage pages' record text in the languages its other clients
 * print: Japanese from the JP client, Korean from the KR client, Simplified Chinese from the
 * CN client. Written to data/official-stage-text.json for the site's language layer, which
 * shows a reader of one of those languages what their own game shows, and English otherwise.
 *
 * What it covers, each by the game's id and keyed the way the site prints it:
 *
 *   - `descriptions`: a stage's description (stage_table `description`), by the stage's slug.
 *   - `contents`: the name of the chapter, event, Annihilation map, supply zone, SSS tower,
 *     Integrated Strategies theme, Reclamation Algorithm topic or Contingency Contract season
 *     a stage belongs to (data/stages-content.json), by the content id: zone_table's
 *     zoneNameSecond/zoneNameFirst, activity_table, campaign_table, climb_tower_table,
 *     roguelike_topic_table, sandbox_perm_table, crisis_v2_table, as the stage build reads them
 *     (scripts/stage-pipeline/lib/contents.mjs).
 *   - `storylines`: the stage list's storyline headings (data/story-groups.json), by group id:
 *     a side-story line's name (stage_table `storylines`), and a main story act's title
 *     (chapter_table `chapterName`, reached through zone_table `mainlineAdditionInfo`).
 *   - `tiles`: a map tile's name and description (stage_table `tileInfo`), by tile key.
 *   - `devices`: the name and description of a device or supplied operator a map starts with
 *     (character_table), by its key (data/stage-devices.json).
 *
 * Stage names are not here: the official-names stage writes them (data/official-names.json).
 *
 * HOW AN ITEM IS PAIRED. The site's English came from the EN client's tables; every item is
 * read from the EN table at the same id and the same field, cleaned the way the stage build
 * cleans it, and the other client's text is written only where that equals the site's English.
 * So a record whose English the site wrote itself (the Tutorial, "Stationary Security
 * Service", a CN-only season named by its number) keeps English, and so does an item a client
 * lacks. Two things the site adds to an event's name are carried over: " - Rerun" comes off
 * (the client's own rerun mark comes off with it: JP 「・復刻」, KR " (재개방)", CN 「·复刻」), and
 * the year or run number the site appends to tell same-named events apart ("#6", "2026") is
 * appended to the client's name too.
 *
 * The CN tables write some line breaks as a backslash and an n; they are line breaks here.
 *
 * What is left out, on purpose:
 *   - Traditional Chinese, French, Russian: no client prints them (sync-official-names.mjs).
 *   - A stage's zone and act names (`zone`, `act` on the record): the site prints the
 *     content's name instead, and the storyline heading.
 *   - Words the site's code puts around game text ("Main Story --", "EP 01", "CC#3").
 *
 * The file has no times and its keys are sorted, so a quiet night writes the same bytes.
 * A table that is missing or too short, or a language that pairs with too few of the site's
 * records, fails the stage, and yesterday's file stays.
 *
 * Run after the stage refresh (EN tables and the stage records) and upstream-cn (CN tables):
 *   node scripts/sync/sync-official-stage-text.mjs
 * ARKPEDIA_EN, ARKPEDIA_CN and ARKPEDIA_REGIONAL point it at other checkouts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { text } from '../stage-pipeline/lib/text.mjs';
import { clean, eventName } from '../stage-pipeline/lib/contents.mjs';
import { plain } from '../stage-pipeline/lib/level.mjs';

export const OUTPUT = 'data/official-stage-text.json';
/** Each language and the client whose tables print it. */
export const LANGUAGES = { ja: 'jp', ko: 'kr', 'zh-CN': 'cn' };
/* The tables read, and the fewest rows a real one has, well under today's (EN 2026-12: 3,433
   stages, 84 tiles, 456 zones, 4 acts, 14 storylines, 1,100 characters with tokens and traps,
   about 250 activities): a truncated download must not empty the file. */
const TABLES = {
  stage: ['stage_table.json', table => [['stages', table.stages, 2500], ['tiles', table.tileInfo, 50], ['storylines', table.storylines, 7]]],
  zone: ['zone_table.json', table => [['zones', table.zones, 300]]],
  chapter: ['chapter_table.json', table => [['acts', table, 3]]],
  activity: ['activity_table.json', table => [['activities', table.basicInfo, 150]]],
  campaign: ['campaign_table.json', table => [['Annihilation maps', table.campaignZones, 10]]],
  tower: ['climb_tower_table.json', table => [['towers', table.towers, 10]]],
  topic: ['roguelike_topic_table.json', table => [['IS themes', table.topics, 3]]],
  sandbox: ['sandbox_perm_table.json', table => [['Reclamation topics', table.basicInfo, 1]]],
  crisis: ['crisis_v2_table.json', table => [['Battleplan seasons', table.seasonInfoDataMap, 1]]],
  character: ['character_table.json', table => [['characters', table, 600]]],
};
/* How each client marks a rerun's name, which the site's English drops (" - Rerun"): JP
   「・復刻」, KR " (재개방)", CN 「·复刻」 (one row 「 复刻」). */
const RERUN_MARK = { ja: /(?:\s*[・·]|\s+)復刻$/u, ko: /\s*\(재개방\)$/u, 'zh-CN': /(?:\s*[·・]|\s+)复刻$/u };
/* What the site appends to an event's name to tell two same-named ones apart (contents.mjs). */
const TELL_APART = /^(?:#\d+|\d{4})$/;

const sorted = object => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
/** The CN tables write some line breaks as backslash-n. */
const breaks = value => (typeof value === 'string' ? value.replace(/\\n/g, '\n') : value);
const trimmed = value => (typeof value === 'string' && value.trim() ? value.trim() : null);

/**
 * A content's name in one client, as [field, name] candidates in the order the stage build
 * tries them (contents.mjs addStageTable and the others). The EN table decides which field
 * the site's English came from; the other client is read at that field only.
 */
function contentFields(tables, kind, id) {
  const zone = tables.zone?.zones?.[id];
  const activity = tables.activity?.basicInfo?.[id];
  switch (kind) {
    // episode(): zoneNameSecond, else zoneNameFirst, trimmed.
    case 'story': return [['second', trimmed(zone?.zoneNameSecond)], ['first', trimmed(zone?.zoneNameFirst)]];
    case 'supply': return [['second', clean(zone?.zoneNameSecond)], ['first', clean(zone?.zoneNameFirst)]];
    case 'event': return [['activity', clean(activity?.name)]];
    case 'annihilation': return [['campaign', clean(tables.campaign?.campaignZones?.[id]?.name)]];
    case 'sss': return [['tower', clean(tables.tower?.towers?.[id]?.name)]];
    case 'integrated_strategies': return [['topic', clean(tables.topic?.topics?.[id]?.name)]];
    // A permanent topic in sandbox_perm_table; Reclamation Algorithm 1 only in activity_table.
    case 'reclamation': return [['sandbox', clean(tables.sandbox?.basicInfo?.[id]?.topicName)], ['activity', clean(activity?.name)]];
    case 'contingency_contract': return [['season', clean(tables.crisis?.seasonInfoDataMap?.[id]?.name)]];
    default: return [];
  }
}

/** The site's English for a content and the client's at the same field, or null where they do not pair. */
function contentName(site, en, client, language) {
  const fields = contentFields(en, site.kind, site.id);
  const found = fields.find(([, name]) => name);
  if (!found) return null;
  const [field, english] = found;
  const official = contentFields(client, site.kind, site.id).find(([name]) => name === field)?.[1];
  if (!official) return null;
  if (site.kind !== 'event') return english === site.name ? official : null;
  // An event: the site drops " - Rerun" (eventName) and may append a year or run number.
  const base = eventName(english);
  const extra = site.name === base ? '' : site.name.startsWith(`${base} `) ? site.name.slice(base.length + 1) : null;
  if (extra === null || (extra && !TELL_APART.test(extra))) return null;
  // The client's rerun mark comes off where the English " - Rerun" did, and only there: a name
  // the site keeps whole ("Operation Originium Dust - Retrospection") keeps the client's whole.
  const name = (base === english ? official : official.replace(RERUN_MARK[language], '')).trim();
  return name ? (extra ? `${name} ${extra}` : name) : null;
}

/** A side-story line's name or a main story act's title, with the EN client's, or null. */
function storylineName(group, tables) {
  if (!group.mainline) return trimmed(tables.stage?.storylines?.[group.id]?.storylineName);
  // An act: the chapter every one of its zones belongs to (mainlineAdditionInfo), by id.
  const chapters = new Set((group.contentIds ?? []).map(zone => tables.zone?.mainlineAdditionInfo?.[zone]?.chapterId).filter(Boolean));
  if (chapters.size !== 1) return null;
  const [chapter] = chapters;
  return trimmed(tables.chapter?.[chapter]?.chapterName);
}
/* The act's heading is "Main Story -- <title>", the title cased from the table's capitals
   (build-story-groups.mjs): the site's own words around the client's. */
const storylineEnglish = group => (group.mainline ? String(group.label).replace(/^Main Story -- /, '') : group.label);
const sameStoryline = (group, english) => (group.mainline ? english.toLowerCase() === storylineEnglish(group).toLowerCase() : english === group.label);

/** A tile's or device's {name, description}: the client's where the EN client's equals the site's. */
function namedRow(site, english, official) {
  if (!english || english.name !== site.name || (english.description ?? null) !== (site.description ?? null)) return null;
  if (!official?.name || (site.description && !official.description)) return null;
  return { name: official.name, description: site.description ? official.description : null };
}
const tile = (tables, key) => {
  const info = tables.stage?.tileInfo?.[key];
  return info ? { name: plain(breaks(info.name)), description: plain(breaks(info.description)) } : null;
};
const device = (tables, key) => {
  const row = tables.character?.[key];
  return row ? { name: trimmed(row.name), description: plain(breaks(row.description)) } : null;
};

/**
 * The text file from the site's records and each client's tables.
 *
 * @param site {stages: [{slug, id, description}], contents: {id: {kind, id, name}},
 *   storyGroups: [{id, label, mainline, contentIds}], tiles: {key: {name, description}},
 *   devices: {key: {name, description}}}
 * @param tables {en, ja, ko, 'zh-CN'}, each {stage, zone, chapter, activity, campaign, tower,
 *   topic, sandbox, crisis, character}: that client's parsed tables
 */
export function officialStageText(site, tables) {
  const languages = Object.keys(LANGUAGES);
  const en = tables.en;
  const rows = (records, read) => {
    const out = {};
    for (const [key, record] of records) {
      const row = {};
      for (const language of languages) {
        const value = read(record, tables[language] ?? {}, language);
        if (value) row[language] = value;
      }
      if (Object.keys(row).length) out[key] = row;
    }
    return sorted(out);
  };
  // A description is written where the EN table's, cleaned as the stage build cleans it
  // (records.mjs, text()), is the record's English.
  const describedStages = site.stages.filter(stage => stage.slug && stage.id && stage.description
    && text(en.stage?.stages?.[stage.id]?.description) === stage.description);
  const descriptions = rows(describedStages.map(stage => [stage.slug, stage]),
    (stage, client) => text(breaks(client.stage?.stages?.[stage.id]?.description)));
  for (const stage of describedStages) if (descriptions[stage.slug]) descriptions[stage.slug] = { id: stage.id, ...descriptions[stage.slug] };
  const contents = rows(Object.entries(site.contents), (content, client, language) => contentName(content, en, client, language));
  const pairedGroups = site.storyGroups.filter(group => {
    const english = storylineName(group, en);
    return english && sameStoryline(group, english);
  });
  const storylines = rows(pairedGroups.map(group => [group.id, group]), (group, client) => storylineName(group, client));
  const tiles = rows(Object.entries(site.tiles), (legend, client) => namedRow(legend, tile(en, legend.key), tile(client, legend.key)));
  const devices = rows(Object.entries(site.devices), (unit, client) => namedRow(unit, device(en, unit.key), device(client, unit.key)));
  return { version: 1, languages: LANGUAGES, descriptions, contents, storylines, tiles, devices, paired: { descriptions: describedStages.length, storylines: pairedGroups.length } };
}

/** One client's tables, each checked for size: a missing or truncated one throws. */
export function readTables(excel, label) {
  const tables = {};
  for (const [name, [file, sizes]] of Object.entries(TABLES)) {
    const at = path.join(excel, file);
    if (!fs.existsSync(at)) throw new Error(`${label}: ${at} is missing`);
    tables[name] = JSON.parse(fs.readFileSync(at, 'utf8'));
    for (const [what, rows, fewest] of sizes(tables[name])) {
      const count = rows && typeof rows === 'object' ? Object.keys(rows).length : 0;
      if (count < fewest) throw new Error(`${label}: ${file} has ${count} ${what}, fewer than the ${fewest} a real table has`);
    }
  }
  return tables;
}

/** The site's stage records and the files the stage refresh wrote beside them. */
export function siteRecords(root) {
  const data = path.join(root, 'data');
  const json = file => JSON.parse(fs.readFileSync(path.join(data, file), 'utf8'));
  const stages = fs.readdirSync(path.join(data, 'stages')).filter(file => file.endsWith('.json')).sort()
    .map(file => { const { slug, id, description } = json(path.join('stages', file)); return { slug, id, description }; });
  const devices = {};
  for (const units of Object.values(json('stage-devices.json'))) {
    for (const { key, name, description } of units) if (key && name && !devices[key]) devices[key] = { key, name, description: description ?? null };
  }
  const tiles = Object.fromEntries(Object.entries(json('stage-tile-legend.json')).map(([key, row]) => [key, { key, name: row?.name ?? null, description: row?.description ?? null }]));
  return { stages, contents: json('stages-content.json'), storyGroups: json('story-groups.json'), tiles, devices };
}

/* The fewest of the site's paired records a language must name: every one of them joins today
   but the newest (a CN-only season, the JP and KR clients a few events behind); far fewer is a
   broken join, not a slow client. */
const SHARE = { descriptions: 0.6, contents: 0.6, storylines: 0.6, tiles: 0.6, devices: 0.5 };

/** Writes data/official-stage-text.json under `root` from the four clients' excel folders. */
export function syncOfficialStageText(root, excel) {
  const tables = { en: readTables(excel.en, 'EN') };
  for (const [language, region] of Object.entries(LANGUAGES)) tables[language] = readTables(excel[region], region.toUpperCase());
  const site = siteRecords(root);
  const { paired, ...file } = officialStageText(site, tables);
  const described = site.stages.filter(stage => stage.description).length;
  // The EN table pairing with few descriptions is the wrong table, or the records' ids lost.
  if (paired.descriptions < described * 0.8) throw new Error(`EN: only ${paired.descriptions} of ${described} stage descriptions match the EN table`);
  const totals = { descriptions: paired.descriptions, contents: Object.keys(site.contents).length, storylines: site.storyGroups.length, tiles: Object.keys(site.tiles).length, devices: Object.keys(site.devices).length };
  const counts = Object.fromEntries(Object.keys(LANGUAGES).map(language => [language,
    Object.fromEntries(Object.keys(totals).map(kind => [kind, Object.values(file[kind]).filter(row => row[language]).length]))]));
  for (const [language, count] of Object.entries(counts)) {
    for (const [kind, share] of Object.entries(SHARE)) {
      if (count[kind] < totals[kind] * share) throw new Error(`${language}: only ${count[kind]} of ${totals[kind]} ${kind} pair with the client`);
    }
  }
  const next = `${JSON.stringify(file, null, 2)}\n`;
  const at = path.join(root, OUTPUT);
  const changed = !fs.existsSync(at) || fs.readFileSync(at, 'utf8') !== next;
  if (changed) fs.writeFileSync(at, next);
  // What the site names that no client text pairs with, for the run's log: English stays.
  const unpaired = {
    contents: Object.keys(site.contents).filter(id => !file.contents[id]).sort(),
    storylines: site.storyGroups.map(group => group.id).filter(id => !file.storylines[id]),
    tiles: Object.keys(site.tiles).filter(key => !file.tiles[key]).sort(),
  };
  return { counts, totals, changed, unpaired, bytes: Buffer.byteLength(next) };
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
    const result = syncOfficialStageText(root, {
      en: path.join(process.env.ARKPEDIA_EN || '.cache/upstream/en-gamedata/en', 'gamedata/excel'),
      cn: path.join(process.env.ARKPEDIA_CN || '.cache/upstream/cn-resource', 'gamedata/excel'),
      jp: path.join(regional, 'jp/gamedata/excel'),
      kr: path.join(regional, 'kr/gamedata/excel'),
    });
    for (const [language, count] of Object.entries(result.counts)) {
      console.log(`  ${language}: ${Object.entries(count).map(([kind, n]) => `${n} of ${result.totals[kind]} ${kind}`).join(', ')}`);
    }
    for (const [kind, list] of Object.entries(result.unpaired)) if (list.length) console.log(`  ${kind} no client text pairs with (English stays): ${list.join(', ')}`);
    console.log(result.changed ? `Wrote ${OUTPUT} (${Math.round(result.bytes / 1024)} KB).` : `${OUTPUT} is unchanged.`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
