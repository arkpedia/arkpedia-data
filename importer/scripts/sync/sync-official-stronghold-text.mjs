#!/usr/bin/env node
/**
 * The game's own words for Stronghold Protocol in the languages its other clients print:
 * each alliance's name and effect, each tactical and bounty decision, each strategy and each
 * piece of equipment, as the JP, KR and CN clients write them. Written to
 * data/official-stronghold-text.json for the site's language layer.
 *
 * The site's records (data/gamemodes/stronghold/*.json) were typed from the EN client and
 * carry few ids, so each is joined to an id through the EN client's own table, never by a
 * name in another language:
 *
 *   - an alliance by the bond the EN client names as the record does (bondInfoDict);
 *   - a decision by its record's `effect_id` (effectInfoDataDict), where the EN client names
 *     that effect as the record does;
 *   - a strategy by the effect the EN client names as the record's [bracketed] name;
 *   - equipment by the effect the EN client names as the record and describes as its base
 *     effect (and, for its upgraded copy, as its advanced effect).
 *
 * Names are always the client's. An effect line is kept only where the EN client's line, its
 * colour markup taken out, is the record's English word for word: the client's line then says
 * the same thing. A record line the site worded otherwise keeps its English.
 *
 * The season is the EN client's AUTOCHESS_SEASON activity whose alliances the records name;
 * the other clients are read at the same activity id. A client without that season, or one
 * naming too few of the site's alliances, fails the stage and yesterday's file stays.
 *
 * Run after the stage refresh (EN tables), upstream-cn and official-names (which checks out
 * the JP and KR tables):
 *   node scripts/sync/sync-official-stronghold-text.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { strongholdSeasons } from '../lib/stronghold-season.mjs';

export const OUTPUT = 'data/official-stronghold-text.json';
const LANGUAGES = ['ja', 'ko', 'zh-CN'];
const RECORDS = 'data/gamemodes/stronghold';
/* The share of the site's alliances a client must name: every client named 23 of 23 on
   2026-12-11. A truncated table or another season names far fewer. */
const FEWEST_SHARE = 0.8;

const text = value => (typeof value === 'string' ? value.trim() : '');
/** Spacing as one within each line; the line breaks are the text's own. */
const lines = value => text(value).split('\n').map(line => line.replace(/[ \t]+/g, ' ').trim()).join('\n').trim();
/** A client line as the site prints it: colour and keyword markup out. */
export const plain = value => lines(text(value).replace(/<[@$][^>]*>|<\/>/g, ''));
const same = (client, record) => plain(client) === lines(record);
const sorted = object => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/**
 * The EN client's Stronghold season the records describe: its activity id, version and data.
 * Both table shapes are read (scripts/lib/stronghold-season.mjs): the seasonal one, and the
 * versioned one CN moved to with "Regulation". The records' own season.json, when there is
 * one, names the block; otherwise the season naming most of the site's alliances, the newest
 * of equals.
 */
export function strongholdSeason(english, alliances, recorded = null) {
  const seasons = strongholdSeasons(english);
  const own = recorded && seasons.find(season => season.id === recorded.id && (season.version ?? null) === (recorded.version ?? null));
  if (own) return own;
  const named = season => alliances.filter(alliance => Object.values(season.data.bondInfoDict).some(bond => text(bond.name) === alliance.alliance)).length;
  const best = seasons.map((season, order) => ({ season, order, count: named(season) }))
    .sort((a, b) => b.count - a.count || b.order - a.order)[0];
  if (!best || best.count < alliances.length * FEWEST_SHARE) throw new Error('en: no Stronghold season names the site\'s alliances');
  return best.season;
}

/** A client's data for the season, and whether it is that very season. A client that has
 *  moved on (CN runs a later season and drops the old one) is read at its own latest season,
 *  for alliance names only: a bond id names the alliance itself (yanShip), while an effect id
 *  is a slot a later season fills with another effect (aceffect_band_31 is Snowfield's Gift in
 *  EN's season and 重点监护 in CN's, 2026-12-11). */
function seasonData(table, season, label) {
  const seasons = strongholdSeasons(table);
  const exact = seasons.find(entry => entry.id === season.id && (entry.version ?? null) === (season.version ?? null));
  if (exact) return { data: exact.data, exact: true };
  const latest = seasons.at(-1);
  if (!latest) throw new Error(`${label}: activity_table has no Stronghold season`);
  return { data: latest.data, exact: false };
}

/** The record's ids, found through the EN client's table. */
export function strongholdIds(records, season) {
  const bonds = Object.values(season.bondInfoDict);
  const effects = Object.values(season.effectInfoDataDict ?? {});
  const named = name => effects.filter(effect => text(effect.effectName) === name);
  const alliances = Object.fromEntries(records.alliances.flatMap(row => {
    const bond = bonds.find(entry => text(entry.name) === row.alliance);
    return bond ? [[row.alliance, { id: bond.bondId, effect: same(bond.desc, row.effect) }]] : [];
  }));
  const decisions = Object.fromEntries([...records.tactical, ...records.bounty].flatMap(row => {
    const effect = season.effectInfoDataDict?.[row.effect_id];
    // The id is the record's own; the EN name must agree, or the record points at another effect.
    return effect && text(effect.effectName) === text(row.name) ? [[row.effect_id, { id: row.effect_id, effect: same(effect.effectDesc, row.effect) }]] : [];
  }));
  const strategies = Object.fromEntries(records.strategies.flatMap(row => {
    const name = /^\[(.+?)\]/.exec(text(row.effect))?.[1];
    const found = name ? named(name) : [];
    const exact = found.find(effect => same(effect.effectDesc, row.effect));
    const effect = exact ?? found[0];
    return effect ? [[name, { id: effect.effectId, effect: !!exact }]] : [];
  }));
  const items = Object.fromEntries(records.items.flatMap(row => {
    const found = named(row.name);
    const base = found.find(effect => same(effect.effectDesc, row.base_effect));
    if (!base) return [];
    const advanced = row.advanced_effect ? found.find(effect => effect !== base && same(effect.effectDesc, row.advanced_effect)) : undefined;
    return [[row.name, { id: base.effectId, advanced: advanced?.effectId }]];
  }));
  return { alliances, decisions, strategies, items };
}

/** One client's words for the ids. */
export function officialStrongholdText(ids, { data: season, exact }, label, alliancesWanted) {
  const bonds = Object.fromEntries(Object.values(season.bondInfoDict).map(bond => [bond.bondId, bond]));
  const effects = season.effectInfoDataDict ?? {};
  const line = (value, keep) => (exact && keep && plain(value) ? { effect: plain(value) } : {});
  const alliances = {};
  for (const [site, { id, effect }] of Object.entries(ids.alliances)) {
    const bond = bonds[id];
    if (text(bond?.name)) alliances[site] = { name: text(bond.name), ...line(bond.desc, effect) };
  }
  if (Object.keys(alliances).length < alliancesWanted * FEWEST_SHARE) throw new Error(`${label}: only ${Object.keys(alliances).length} of ${alliancesWanted} alliances have names`);
  const named = (entries, extra = () => ({})) => {
    const out = {};
    for (const [site, entry] of Object.entries(entries)) {
      const own = effects[entry.id];
      if (text(own?.effectName)) out[site] = { name: text(own.effectName), ...line(own.effectDesc, entry.effect), ...extra(entry) };
    }
    return sorted(out);
  };
  const items = named(ids.items, entry => {
    const advanced = exact && entry.advanced ? plain(effects[entry.advanced]?.effectDesc) : '';
    return advanced ? { advanced } : {};
  });
  // An item's base line is the client's whenever its effect joined: the join itself was the EN line.
  for (const [site, entry] of Object.entries(ids.items)) if (exact && items[site] && plain(effects[entry.id]?.effectDesc)) items[site].base = plain(effects[entry.id].effectDesc);
  if (!exact) return { alliances: sorted(alliances), decisions: {}, strategies: {}, items: {} };
  return { alliances: sorted(alliances), decisions: named(ids.decisions), strategies: named(ids.strategies), items };
}

export function syncOfficialStrongholdText(root, tables) {
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const record = name => read(path.join(root, RECORDS, `${name}.json`));
  const records = { alliances: record('alliances'), tactical: record('tactical_decisions'), bounty: record('bounty_decisions'), strategies: record('strategies'), items: record('items') };
  const recordedFile = path.join(root, RECORDS, 'season.json');
  const season = strongholdSeason(read(tables.en), records.alliances, fs.existsSync(recordedFile) ? read(recordedFile) : null);
  const ids = strongholdIds(records, season.data);
  const text = Object.fromEntries(LANGUAGES.map(lang => [lang, officialStrongholdText(ids, seasonData(read(tables[lang]), season, lang), lang, records.alliances.length)]));
  fs.writeFileSync(path.join(root, OUTPUT), `${JSON.stringify({ version: 1, season: season.id, ...(season.version ? { seasonVersion: season.version } : {}), text })}\n`);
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
  const tableFile = 'gamedata/excel/activity_table.json';
  const tables = {
    en: path.join(process.env.ARKPEDIA_EN || '.cache/upstream/en-gamedata/en', tableFile),
    ja: path.join(regional, 'jp', tableFile),
    ko: path.join(regional, 'kr', tableFile),
    'zh-CN': path.join(process.env.ARKPEDIA_CN || '.cache/upstream/cn-resource', tableFile),
  };
  for (const [lang, slice] of Object.entries(syncOfficialStrongholdText(process.cwd(), tables))) {
    const lines = Object.values(slice).flatMap(Object.values).filter(entry => entry.effect || entry.base).length;
    console.log(`${lang}: ${Object.keys(slice.alliances).length} alliances, ${Object.keys(slice.decisions).length} decisions, ${Object.keys(slice.strategies).length} strategies, ${Object.keys(slice.items).length} items; ${lines} effect lines.`);
  }
}
