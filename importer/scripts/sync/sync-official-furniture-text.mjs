#!/usr/bin/env node
/**
 * The game's own words for the furniture the site lists on event pages, in the languages its
 * other clients print: a furniture theme's name and description, and each piece's name and
 * how it is had. Written to data/official-furniture-text.json for the site's language layer.
 *
 * Joined on the game's ids, never on a name: a theme by the `themeId` and a piece by the `id`
 * data/event-rewards.json gives it, in building_data's customData. A description or a "how it
 * is had" line is kept only where the EN client prints the English the record shows: the
 * record's line is the EN client's, so the other client's line says the same thing. A record
 * line the site wrote itself (a CN-only piece's "活动获得", an announcement's wording) keeps its
 * English. Names are always the client's: each is that client's official name for the id.
 *
 * A theme or piece a client does not have (a Global crossover, a CN-only set) is left out and
 * the site prints English. A client table that is missing, or joins too few of the site's
 * themes, fails the stage and yesterday's file stays.
 *
 * Run after the stage refresh (EN tables), upstream-cn and official-names (which checks out
 * the JP and KR tables):
 *   node scripts/sync/sync-official-furniture-text.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

export const OUTPUT = 'data/official-furniture-text.json';
const LANGUAGES = ['ja', 'ko', 'zh-CN'];
/* The share of the site's themes a real client table names: JP and KR held 77 of 82 on
   2026-12-11 (the rest Global-only crossovers), CN all. A truncated table names far fewer. */
const FEWEST_SHARE = 0.7;

const text = value => (typeof value === 'string' ? value.trim() : '');
const sorted = object => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/** The themes and pieces the site lists, with the English it prints for each. */
export function furnitureCatalogue(rewards) {
  const themes = new Map();
  const pieces = new Map();
  const walk = value => {
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (!value || typeof value !== 'object') return;
    if (value.kind === 'furniture-set' && text(value.themeId)) {
      themes.set(value.themeId, text(value.description));
      for (const piece of Array.isArray(value.pieces) ? value.pieces : []) {
        if (text(piece?.id)) pieces.set(piece.id, text(piece.obtain) || pieces.get(piece.id) || '');
      }
    }
    if (value.kind === 'furniture' && text(value.id) && !pieces.has(value.id)) pieces.set(value.id, '');
    Object.values(value).forEach(walk);
  };
  walk(rewards);
  return { themes, pieces };
}

function customData(table, label) {
  const data = table?.customData;
  if (!data || typeof data.themes !== 'object' || typeof data.furnitures !== 'object') throw new Error(`${label}: building_data has no customData themes and furnitures`);
  return data;
}

/** One client's text for the catalogue; `english` is the EN client's building_data. */
export function officialFurnitureText(catalogue, english, client, label) {
  const en = customData(english, 'en');
  const own = customData(client, label);
  const themes = {};
  for (const [id, description] of catalogue.themes) {
    const row = own.themes[id];
    const name = text(row?.name);
    if (!name) continue;
    const entry = { name };
    if (description && text(en.themes[id]?.desc) === description && text(row.desc)) entry.description = text(row.desc);
    themes[id] = entry;
  }
  const furniture = {};
  for (const [id, obtain] of catalogue.pieces) {
    const row = own.furnitures[id];
    const name = text(row?.name);
    if (!name) continue;
    const entry = { name };
    if (obtain && text(en.furnitures[id]?.obtainApproach) === obtain && text(row.obtainApproach)) entry.obtain = text(row.obtainApproach);
    furniture[id] = entry;
  }
  const joined = Object.keys(themes).length;
  if (catalogue.themes.size && joined < catalogue.themes.size * FEWEST_SHARE) {
    throw new Error(`${label}: only ${joined} of ${catalogue.themes.size} furniture themes have names`);
  }
  return { themes: sorted(themes), furniture: sorted(furniture) };
}

export function syncOfficialFurnitureText(root, tables) {
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const catalogue = furnitureCatalogue(read(path.join(root, 'data/event-rewards.json')));
  if (!catalogue.themes.size) throw new Error('data/event-rewards.json lists no furniture themes');
  const english = read(tables.en);
  const text = Object.fromEntries(LANGUAGES.map(lang => [lang, officialFurnitureText(catalogue, english, read(tables[lang]), lang)]));
  fs.writeFileSync(path.join(root, OUTPUT), `${JSON.stringify({ version: 1, text })}\n`);
  return text;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let regional = process.env.ARKPEDIA_REGIONAL;
  if (!regional) {
    // official-names checked these out this run; upstream.sh keeps a checkout at its pin.
    execFileSync('bash', ['scripts/lib/upstream.sh', 'regional-gamedata', 'https://github.com/ArknightsAssets/ArknightsGamedata.git',
      'default', 'jp/gamedata/excel', 'kr/gamedata/excel'], { stdio: 'inherit' });
    regional = '.cache/upstream/regional-gamedata';
  }
  const tableFile = 'gamedata/excel/building_data.json';
  const tables = {
    en: path.join(process.env.ARKPEDIA_EN || '.cache/upstream/en-gamedata/en', tableFile),
    ja: path.join(regional, 'jp', tableFile),
    ko: path.join(regional, 'kr', tableFile),
    'zh-CN': path.join(process.env.ARKPEDIA_CN || '.cache/upstream/cn-resource', tableFile),
  };
  for (const [lang, slice] of Object.entries(syncOfficialFurnitureText(process.cwd(), tables))) {
    console.log(`${lang}: ${Object.keys(slice.themes).length} themes, ${Object.keys(slice.furniture).length} pieces.`);
  }
}
