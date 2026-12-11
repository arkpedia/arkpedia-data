#!/usr/bin/env node
/**
 * The game's own words for its terms, in the languages its other clients print, written to
 * data/game-terms.json: the glossary the site's translations keep to. A reader of Japanese,
 * Korean or Simplified Chinese gets their client's word for "Arts damage" or "Stun"; a
 * language with no client gets a person's choice, made once per term on the site, and every
 * AI translation into it is held to that choice.
 *
 * Three sources, each joined on the game's ids, never on a display name:
 *
 *   - Status and effect terms: gamedata_const's termDescriptionDict, the terms the game itself
 *     links in skill texts (ba.stun -> Stun / スタン / 기절 / 晕眩), with the EN client's own
 *     description as the note. Variants for one side ("Necrosis Damage - Player", ids that end
 *     in a digit) and event-only terms (cc.*) are left out.
 *   - Recruitment tags: gacha_table's gachaTags by tag id.
 *   - The curated core (config/game-terms.json): damage types, stats, currencies and the
 *     site's own vocabulary. Each official form there is CHECKED every run: of the skill,
 *     talent, trait and item texts whose English uses the term, the share whose text in that
 *     client (same id) contains the form must reach `minimumAgreement`. A form the client
 *     does not write, or a term too rare in those texts to check, fails the stage. A currency
 *     takes its forms from the item's own name in each client instead. Mission texts are read
 *     too: the interface's own words (Elite, Trust, Module, Outfit) are rare in skills.
 *   - `evidence`, for a curated term whose English word has more senses in the game's texts
 *     than the client's word covers. English "Trust" is the operator's bond level, but JP also
 *     says "high five" (ハイタッチ) where EN says "increase their Trust"; "Arts" is mostly
 *     "Arts damage" (法术伤害), and the setting's magic is 源石技艺 only in "Originium Arts".
 *     `evidence.match` picks the English texts where the word has the glossary's sense alone,
 *     and EVERY one of them must hold the form, from at least `evidence.minimumTexts` (5 or
 *     more) texts. `match` still says where the site's own text uses the term.
 *
 * What is left out, each on purpose: a term a client does not have (no guess, no
 * transliteration), and Traditional Chinese, whose client tables no mirror carries.
 *
 * The file has no times and its keys are sorted, so a quiet night writes the same bytes. A
 * table that is missing or too short to be the real one fails the stage, and yesterday's
 * file stays.
 *
 * Run after the stage refresh (EN tables) and upstream-cn (CN tables):
 *   node scripts/sync/sync-game-terms.mjs
 * The JP and KR tables come from the same repository and pinned commit as the EN ones
 * (scripts/lib/upstream.sh). ARKPEDIA_EN, ARKPEDIA_CN and ARKPEDIA_REGIONAL point it at other
 * checkouts; with ARKPEDIA_REGIONAL set nothing is fetched.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const OUTPUT = 'data/game-terms.json';
export const CONFIG = 'config/game-terms.json';
/** Each language and the client whose tables print it (as in sync-official-names.mjs). */
export const LANGUAGES = { ja: 'jp', ko: 'kr', 'zh-CN': 'cn' };
/* The fewest a real table has, well under today's (EN 2026-12: 121 terms, 31 tags, about
   20,000 texts): a truncated download must not empty the file. */
const FEWEST = { terms: 60, tags: 25, texts: 5000 };

const text = value => (typeof value === 'string' ? value.trim() : '');
const sorted = object => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
/** A game text without its markup: <@ba.vup>, <$ba.stun>, </> and {atk:0%} placeholders. */
export const plain = value => text(value).replace(/<[@$/][^>]*>|<\/>|\{[^}]*\}/g, '').replace(/\s+/g, ' ').trim();

/** One client's texts by game id, for the agreement check: skills (each level), traits,
 *  talents, items and missions. */
export function clientTexts({ skills, characters, items, missions }) {
  const texts = new Map();
  const put = (id, value) => { const found = plain(value); if (found) texts.set(id, found); };
  for (const [id, skill] of Object.entries(skills ?? {})) (skill?.levels ?? []).forEach((level, at) => put(`skill:${id}:${at}`, level?.description));
  for (const [id, character] of Object.entries(characters ?? {})) {
    put(`trait:${id}`, character?.description);
    (character?.talents ?? []).forEach((talent, at) => (talent?.candidates ?? []).forEach((candidate, which) => put(`talent:${id}:${at}:${which}`, candidate?.description)));
  }
  for (const [id, item] of Object.entries(items?.items ?? {})) put(`item:${id}`, [item?.usage, item?.description].filter(Boolean).join(' '));
  for (const [id, mission] of Object.entries(missions?.missions ?? {})) put(`mission:${id}`, mission?.description);
  return texts;
}

/** One client's tables as the stage reads them. */
export function clientTerms(tables) {
  const terms = {};
  for (const [id, row] of Object.entries(tables.constants?.termDescriptionDict ?? {})) {
    if (text(row?.termName)) terms[id] = { name: text(row.termName), description: plain(row.description) };
  }
  const tags = {};
  for (const tag of tables.gacha?.gachaTags ?? []) if (text(tag?.tagName)) tags[String(tag.tagId)] = text(tag.tagName);
  const items = {};
  for (const [id, item] of Object.entries(tables.items?.items ?? {})) if (text(item?.name)) items[id] = text(item.name);
  return { terms, tags, items, texts: clientTexts(tables) };
}

const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Where an English text uses the term: the term's own pattern, else the word itself and its
 *  plural. An abbreviation (DP, ATK, LMD) matches in capitals only and takes no plural: "DPS"
 *  is not DP. The site's check matches the same way (arkpedia-app lib/i18n/gameTerms.ts). */
export function englishPattern(term) {
  if (term.match) return new RegExp(term.match, 'iu');
  const abbreviation = term.en === term.en.toUpperCase();
  return new RegExp(`(?<![\\p{L}\\p{N}])${escape(term.en)}${abbreviation ? '' : '(?:s|es)?'}(?![\\p{L}\\p{N}])`, abbreviation ? 'u' : 'iu');
}

/** Of the English texts that use the term, how many the client has, and the share of those
 *  that contain the form or one of its accepted alternatives. */
export function agreement(english, client, term, forms, pattern = englishPattern(term)) {
  let texts = 0, agree = 0;
  for (const [id, value] of english.texts) {
    if (!pattern.test(value) || !client.texts.has(id)) continue;
    texts += 1;
    if (forms.some(form => client.texts.get(id).includes(form))) agree += 1;
  }
  return { texts, share: texts ? agree / texts : 0 };
}

/** The glossary from the EN client's tables, each other client's, and the curated core. */
export function gameTerms(config, english, clients) {
  const terms = {};
  const failures = [];
  const languages = Object.keys(LANGUAGES);
  for (const [id, row] of Object.entries(english.terms)) {
    // A side's variant ("- Player", "- Ally"; ids ending in a digit) and event-only terms.
    if (!id.startsWith('ba.') || /\d$/.test(id) || / - /.test(row.name)) continue;
    const forms = Object.fromEntries(languages.map(language => [language, clients[language].terms[id]?.name]).filter(([, name]) => name));
    terms[id] = { en: row.name, kind: id.startsWith('ba.dt.') ? 'damage' : 'status', source: 'term-table', ...(row.description ? { note: row.description } : {}), ...forms };
  }
  for (const [id, name] of Object.entries(english.tags)) {
    // 1000 and up are not recruitment tags (1012 "Male").
    if (Number(id) >= 1000) continue;
    const forms = Object.fromEntries(languages.map(language => [language, clients[language].tags[id]]).filter(([, value]) => value));
    terms[`tag.${id}`] = { en: name, kind: 'recruitment-tag', source: 'recruitment-tags', note: 'A recruitment tag, as the Recruitment screen prints it.', ...forms };
  }
  for (const term of config.terms) {
    if (terms[term.id]) throw new Error(`${term.id} is in config/game-terms.json twice, or takes a game id`);
    if (term.evidence && !(typeof term.evidence.match === 'string' && Number.isInteger(term.evidence.minimumTexts) && term.evidence.minimumTexts >= 5)) {
      throw new Error(`${term.id}: evidence needs a match pattern and minimumTexts of 5 or more`);
    }
    const row = { en: term.en, kind: term.kind, source: 'curated', note: term.note, ...(term.match ? { match: term.match } : {}) };
    if (term.item) {
      if (english.items[term.item] !== term.en) failures.push(`${term.id}: item ${term.item} is "${english.items[term.item] ?? 'missing'}" in EN, not "${term.en}"`);
      for (const language of languages) if (clients[language].items[term.item]) row[language] = clients[language].items[term.item];
      row.source = 'item';
    } else if (term.forms) {
      const shares = {};
      for (const language of languages) {
        // A form, or a list: the glossary's word first, then words the client also writes for
        // it in context (JP says 味方, "ally", for "allied operators").
        const forms = [term.forms[language] ?? []].flat();
        if (!forms.length) continue;
        const [form, ...also] = forms;
        const evidence = term.evidence;
        const found = agreement(english, clients[language], term, forms, evidence ? new RegExp(evidence.match, 'u') : undefined);
        const fewest = evidence ? evidence.minimumTexts : config.minimumTexts;
        const needed = evidence ? 1 : config.minimumAgreement;
        if (found.texts < fewest) failures.push(`${term.id} (${language}): only ${found.texts} texts use "${evidence ? evidence.match : term.en}", fewer than the ${fewest} that check a form`);
        else if (found.share < needed) failures.push(`${term.id} (${language}): "${form}" is in ${Math.round(found.share * 100)}% of ${found.texts} texts, under ${Math.round(needed * 100)}%`);
        row[language] = form;
        if (also.length) (row.also ??= {})[language] = also;
        shares[language] = Math.round(found.share * 100) / 100;
      }
      row.agreement = shares;
    }
    terms[term.id] = row;
  }
  if (failures.length) throw new Error(`config/game-terms.json:\n  ${failures.join('\n  ')}`);
  return { version: 1, languages: LANGUAGES, terms: sorted(terms) };
}

function readTables(excel, label) {
  const read = file => {
    const at = path.join(excel, file);
    if (!fs.existsSync(at)) throw new Error(`${label}: ${at} is missing`);
    return JSON.parse(fs.readFileSync(at, 'utf8'));
  };
  const found = clientTerms({ constants: read('gamedata_const.json'), gacha: read('gacha_table.json'), items: read('item_table.json'),
    skills: read('skill_table.json'), characters: read('character_table.json'), missions: read('mission_table.json') });
  const counts = { terms: Object.keys(found.terms).length, tags: Object.keys(found.tags).length, texts: found.texts.size };
  for (const [kind, fewest] of Object.entries(FEWEST)) {
    if (counts[kind] < fewest) throw new Error(`${label}: ${counts[kind]} ${kind}, fewer than the ${fewest} a real table has`);
  }
  return found;
}

/** Writes data/game-terms.json under `root` from the four clients' excel folders. */
export function syncGameTerms(root, excel) {
  const config = JSON.parse(fs.readFileSync(path.join(root, CONFIG), 'utf8'));
  const english = readTables(excel.en, 'EN');
  const clients = Object.fromEntries(Object.entries(LANGUAGES).map(([language, region]) => [language, readTables(excel[region], region.toUpperCase())]));
  const terms = gameTerms(config, english, clients);
  const next = `${JSON.stringify(terms, null, 2)}\n`;
  const at = path.join(root, OUTPUT);
  const changed = !fs.existsSync(at) || fs.readFileSync(at, 'utf8') !== next;
  if (changed) fs.writeFileSync(at, next);
  const rows = Object.values(terms.terms);
  const counts = Object.fromEntries(Object.keys(LANGUAGES).map(language => [language, rows.filter(row => row[language]).length]));
  return { total: rows.length, counts, changed, unofficial: rows.filter(row => Object.keys(LANGUAGES).every(language => !row[language])).map(row => row.en) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const root = process.cwd();
  try {
    let regional = process.env.ARKPEDIA_REGIONAL;
    if (!regional) {
      execFileSync('bash', ['scripts/lib/upstream.sh', 'regional-gamedata', 'https://github.com/ArknightsAssets/ArknightsGamedata.git',
        'default', 'jp/gamedata/excel', 'kr/gamedata/excel'], { cwd: root, stdio: 'inherit' });
      regional = '.cache/upstream/regional-gamedata';
    }
    const result = syncGameTerms(root, {
      en: path.join(process.env.ARKPEDIA_EN || '.cache/upstream/en-gamedata/en', 'gamedata/excel'),
      cn: path.join(process.env.ARKPEDIA_CN || '.cache/upstream/cn-resource', 'gamedata/excel'),
      jp: path.join(regional, 'jp/gamedata/excel'),
      kr: path.join(regional, 'kr/gamedata/excel'),
    });
    console.log(`  ${result.total} terms; with an official form: ${Object.entries(result.counts).map(([language, count]) => `${language} ${count}`).join(', ')}`);
    if (result.unofficial.length) console.log(`  no official form (a person decides each language): ${result.unofficial.join(', ')}`);
    console.log(result.changed ? `Wrote ${OUTPUT}.` : `${OUTPUT} is unchanged.`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
