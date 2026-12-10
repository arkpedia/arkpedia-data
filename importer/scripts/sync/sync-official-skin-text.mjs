#!/usr/bin/env node
/**
 * The game's own words for what the site prints about an outfit, in the languages its other
 * clients print: Japanese from the JP client, Korean from the KR client, Simplified Chinese
 * from the CN client. Written to data/official-skin-text.json for the site's language layer.
 * The outfit names themselves are in data/official-names.json (sync-official-names.mjs).
 *
 * What it covers, each joined on the game's id:
 *
 *   - an outfit's blurb (the record's `description`) and its collection line (`code`,
 *     "Test Collection/Newsgirl."), by the record's `skinId` in skin_table, from the client's
 *     `displaySkin.dialog` split the way the catalogue splits the English
 *     (catalogue-model.mjs skinText);
 *   - a series (the record's `series`, which the /skins filter lists) by the brand id the EN
 *     tables give its outfits (brandList), as that client's `brandName`. The site's series
 *     stays the filter's key; only its label changes.
 *
 * HOW AN OUTFIT IS PAIRED. The catalogue cut the record's English into a collection line and
 * a blurb (skinText). A client's text is written only when it has the same shape:
 *
 *   - the record has a collection line, and so does the EN rendering (CN for an outfit Global
 *     does not have yet): the client's first sentence is its collection line only if it ends
 *     with that client's own outfit name, or the catalogue's rule (a "/" outside brackets)
 *     calls it one; the rest is its blurb. KR writes the line "테스트 컬렉션 시리즈 - 신문팔이
 *     소녀." with no "/", which the outfit name finds;
 *   - neither has one (the Coral Coast swimsuits open with prose): the client's text is the
 *     blurb only if its first sentence is not a collection line either;
 *   - anything else (a record the catalogue cut before its table gained or lost a collection
 *     line, a client that words the line apart from its outfit name, as KR does for 14
 *     outfits) is written for neither, and the site prints English.
 *
 * The record's English is not compared with the EN table word for word: 114 of 494 blurbs
 * (2026-12-10) differ from the EN client's, 62 in spacing only and 52 in quotes or a revised
 * phrase, and the outfit's blurb is the same item all the same.
 *
 * WHAT STAYS OUT, on purpose:
 *
 *   - How an outfit is had (`howToObtain`). The record's text is the site's own ("Outfit
 *     Store ( 18 Originite Prime )", "Login Event (Day 5)"), which the site reads prices from;
 *     the client's `obtainApproach` is a category ("Store") and equals none of the 494.
 *   - The client's `usage` and `description` lines: no page prints them.
 *   - Traditional Chinese: no mirror carries the TW client's tables (sync-official-names.mjs).
 *
 * The file has no times and its keys are sorted, so a quiet night writes the same bytes. A
 * table that is missing, or too short to be the real one, or a language that pairs with few of
 * the site's outfits, fails the stage, and yesterday's file stays.
 *
 * Run after the stage refresh (EN tables) and upstream-cn (CN tables):
 *   node scripts/sync/sync-official-skin-text.mjs
 * The JP and KR tables are the checkout official-names makes (scripts/lib/upstream.sh keeps it
 * at the run's pin). ARKPEDIA_EN, ARKPEDIA_CN and ARKPEDIA_REGIONAL point it at other
 * checkouts; with ARKPEDIA_REGIONAL set nothing is fetched.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { LANGUAGES } from './sync-official-names.mjs';
import { skinText } from './catalogue-model.mjs';
import { stripRichText } from '../lib/gametext.mjs';

export const OUTPUT = 'data/official-skin-text.json';
export { LANGUAGES };
/* The fewest named outfits and brands a real skin_table has, well under today's (EN 2026-12:
   494 named outfits, 25 brands): a truncated download must not empty the file. */
const FEWEST = { outfits: 300, brands: 15 };
/* The share of the site's outfits each client must pair (2026-12-10: ja 488, ko 475, zh-CN 525
   of 535); far fewer is a broken join or a reworded table, not a slow client. */
const SHARE = 0.5;

/* Where an outfit text's first sentence ends: catalogue-model.mjs skinText's own rule, which
   that file (kept byte-equal with arkpedia-app's copy) does not export. A test holds the two
   to the same cut. */
const CODE_END = /[。！？]|\.(?=\s|$)/u;

const text = value => (typeof value === 'string' ? value.trim() : '');
const sorted = object => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
/* An outfit name as the end of a collection line: no spaces, no closing dot ("7 a.m." ends "- 7 a.m"). */
const nameFold = value => text(value).replace(/\s+/g, '').replace(/[.。]+$/u, '');

/**
 * A client's outfit text cut at its collection line: {code, blurb}, code null for text that
 * opens with prose. The first sentence is a collection line when the catalogue's rule says so
 * or when it ends with the client's own name for the outfit.
 */
export function splitOutfitText(display) {
  const whole = stripRichText(display?.dialog || display?.content || display?.description);
  if (!whole) return null;
  const end = CODE_END.exec(whole);
  const first = end ? whole.slice(0, end.index + (/[！？]/u.test(end[0]) ? 1 : 0)).trim() : '';
  const own = nameFold(display?.skinName);
  const isCode = skinText(display).code !== null || (!!first && !!own && nameFold(first).endsWith(own));
  if (!isCode) return { code: null, blurb: whole };
  const blurb = whole.slice(end.index + end[0].length).trim();
  return { code: first, blurb: blurb || null };
}

/** The brand id of each skin group, from a client's brandList. */
function brandsByGroup(skins) {
  const groups = new Map();
  for (const brand of Object.values(skins?.brandList ?? {})) {
    for (const group of brand?.groupList ?? []) if (group?.skinGroupId && brand.brandId) groups.set(group.skinGroupId, brand.brandId);
  }
  return groups;
}

/**
 * The text file from the site's outfits and each client's skin_table.
 *
 * @param site [{name, model, skinId, series, code, description}] (data/skins.json)
 * @param english the EN skin_table, cn the CN one (for an outfit Global does not have yet)
 * @param clients {ja: skin_table, ko: skin_table, 'zh-CN': skin_table}
 */
export function officialSkinText(site, english, cn, clients) {
  const outfits = {};
  for (const skin of site) {
    if (!skin?.skinId) continue;
    // The record's shape, and the table it was cut from.
    const source = english?.charSkins?.[skin.skinId]?.displaySkin ?? cn?.charSkins?.[skin.skinId]?.displaySkin;
    if (!source) continue;
    // The catalogue cut the record with skinText; a record whose cut differs from today's
    // table (a blurb that still carries its line) is left English.
    const coded = !!skin.code;
    if (coded !== (skinText(source).code !== null)) continue;
    const row = {};
    for (const language of Object.keys(LANGUAGES)) {
      const split = splitOutfitText(clients[language]?.charSkins?.[skin.skinId]?.displaySkin);
      if (!split || (split.code !== null) !== coded) continue;
      const out = {};
      if (coded && split.code) out.code = split.code;
      if (skin.description && split.blurb) out.description = split.blurb;
      if (Object.keys(out).length) row[language] = out;
    }
    if (Object.keys(row).length) outfits[skin.skinId] = { name: skin.name, model: skin.model, ...row };
  }
  // A site series is the brand of its outfits in the EN tables (CN for an outfit Global lacks);
  // a series whose outfits name two brands would make the label a guess, so it is left out.
  const groups = { en: brandsByGroup(english), cn: brandsByGroup(cn) };
  const ids = new Map();
  for (const skin of site) {
    if (!skin?.series || !skin.skinId) continue;
    const onGlobal = english?.charSkins?.[skin.skinId]?.displaySkin;
    const group = (onGlobal ?? cn?.charSkins?.[skin.skinId]?.displaySkin)?.skinGroupId;
    const id = group ? groups[onGlobal ? 'en' : 'cn'].get(group) : undefined;
    if (!id) continue;
    ids.set(skin.series, new Set([...(ids.get(skin.series) ?? []), id]));
  }
  const series = {};
  for (const [name, found] of ids) {
    if (found.size !== 1) continue;
    const [id] = found;
    const row = {};
    for (const language of Object.keys(LANGUAGES)) {
      const brand = Object.values(clients[language]?.brandList ?? {}).find(entry => entry?.brandId === id);
      if (text(brand?.brandName)) row[language] = text(brand.brandName);
    }
    if (Object.keys(row).length) series[name] = { id, ...row };
  }
  return { version: 1, languages: LANGUAGES, outfits: sorted(outfits), series: sorted(series) };
}

function readSkins(excel, label) {
  const at = path.join(excel, 'skin_table.json');
  if (!fs.existsSync(at)) throw new Error(`${label}: ${at} is missing`);
  const table = JSON.parse(fs.readFileSync(at, 'utf8'));
  const outfits = Object.values(table?.charSkins ?? {}).filter(row => text(row?.displaySkin?.skinName)).length;
  const brands = Object.keys(table?.brandList ?? {}).length;
  if (outfits < FEWEST.outfits) throw new Error(`${label}: ${outfits} outfits with a name, fewer than the ${FEWEST.outfits} a real table has`);
  if (brands < FEWEST.brands) throw new Error(`${label}: ${brands} brands, fewer than the ${FEWEST.brands} a real table has`);
  return table;
}

/** Writes data/official-skin-text.json under `root` from the four clients' excel folders. */
export function syncOfficialSkinText(root, excel) {
  const english = readSkins(excel.en, 'EN');
  const cn = readSkins(excel.cn, 'CN');
  const clients = Object.fromEntries(Object.entries(LANGUAGES).map(([language, region]) => [language, region === 'cn' ? cn : readSkins(excel[region], region.toUpperCase())]));
  const records = JSON.parse(fs.readFileSync(path.join(root, 'data/skins.json'), 'utf8'));
  const site = (Array.isArray(records) ? records : records.skins ?? []).map(({ name, model, skinId, series, code, description }) => ({ name, model, skinId, series, code, description }));
  const file = officialSkinText(site, english, cn, clients);
  const counts = Object.fromEntries(Object.keys(LANGUAGES).map(language => [language, {
    outfits: Object.values(file.outfits).filter(row => row[language]).length,
    descriptions: Object.values(file.outfits).filter(row => row[language]?.description).length,
    codes: Object.values(file.outfits).filter(row => row[language]?.code).length,
    series: Object.values(file.series).filter(row => row[language]).length,
  }]));
  for (const [language, count] of Object.entries(counts)) {
    if (count.outfits < site.length * SHARE) throw new Error(`${language}: only ${count.outfits} of ${site.length} outfits have the client's text`);
  }
  const next = `${JSON.stringify(file, null, 2)}\n`;
  const at = path.join(root, OUTPUT);
  const changed = !fs.existsSync(at) || fs.readFileSync(at, 'utf8') !== next;
  if (changed) fs.writeFileSync(at, next);
  // What no client words, for the run's log: a series here is one whose outfits name two brands
  // or none, and the site prints its English name.
  const unnamed = { series: [...new Set(site.map(skin => skin.series).filter(Boolean))].filter(name => !file.series[name]).sort() };
  return { counts, changed, unnamed, outfits: site.length, series: new Set(site.map(skin => skin.series).filter(Boolean)).size, bytes: Buffer.byteLength(next) };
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
    const result = syncOfficialSkinText(root, {
      en: path.join(process.env.ARKPEDIA_EN || '.cache/upstream/en-gamedata/en', 'gamedata/excel'),
      cn: path.join(process.env.ARKPEDIA_CN || '.cache/upstream/cn-resource', 'gamedata/excel'),
      jp: path.join(regional, 'jp/gamedata/excel'),
      kr: path.join(regional, 'kr/gamedata/excel'),
    });
    for (const [language, count] of Object.entries(result.counts)) {
      console.log(`  ${language}: ${count.outfits} of ${result.outfits} outfits (${count.descriptions} blurbs, ${count.codes} collection lines), ${count.series} of ${result.series} series`);
    }
    if (result.unnamed.series.length) console.log(`  series no client names (English stays): ${result.unnamed.series.join(', ')}`);
    console.log(result.changed ? `Wrote ${OUTPUT} (${Math.round(result.bytes / 1024)} KB).` : `${OUTPUT} is unchanged.`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
