#!/usr/bin/env node
/**
 * The game's own words for an operator's story text in the languages its other clients
 * print: Japanese from the JP client, Korean from the KR client, Simplified Chinese from the
 * CN client. Written to data/official-operator-story.json for the site's language layer,
 * which shows a reader of one of those languages what their own game shows, and English
 * otherwise. Skills, talents, the trait, potentials, base skills and modules are
 * official-record-text's (sync-official-record-text.mjs).
 *
 * What it covers, per operator, and where the record's English came from:
 *
 *   - the profile (`review.official`): the EN handbook's "Profile" story
 *     (localizeOperator in sync-operator-english.mjs, reconcileOperators in catalogue-model.mjs);
 *   - basic info and the physical exam (`basicInfo`, `physicalExam`): label and value rows
 *     typed in from the wiki long ago, row for row the EN handbook's "Basic Info" and
 *     "Physical Exam" stories less the code name, the values reworded ("Dec. 24" as
 *     "December 24th") and one label renamed ("Physical Resilience" as "Endurance");
 *   - the archive files (`files`: clinical analysis, archive files, promotion record): the EN
 *     handbook's other stories, by their titles (localizeOperator, archives in catalogue-model.mjs);
 *   - voice lines (data/operator-voice-lines.json, build-operator-voices.mjs): the EN
 *     charword_table's titles and text, by voice set (an operator's own, or an outfit's) and
 *     voice id.
 *
 * HOW AN ITEM IS PAIRED, always by game id (the operator's `internalName`, a voice set's word
 * key, a voice id) and never by a display name:
 *
 *   - a profile or file where the EN handbook's story, under the record's title, reads as the
 *     record does; the client's story is the one at the same place in its handbook, which
 *     must have as many stories, one text each, unlocked the same way (trust 50, Elite 2);
 *   - basic info and the physical exam by row, only where the record, the EN story and the
 *     client's story have the same number of rows. The values are not compared: the record
 *     reworded every date and height. Each row is the client's label and value;
 *   - a voice set where the client has exactly the voice ids EN has; in it, a line whose
 *     record text is EN's text at that id. A line from the supplementary EN table, the TLVR
 *     archive or an unused recording is in no EN set and keeps English.
 *
 * Reviewed CN-only records use their own handbook sections and voice sets, when both
 * EN character tables lack the id. They never contribute to the Global coverage gates.
 *
 * Where the shapes differ (a missing story, a different count of rows or voice lines) the item
 * is left out for that language rather than paired at a guess. Measured 2026-12-10 over the 443
 * site operators: every voice set of the 420 with EN text has the same ids in all three
 * clients; Amiya's forms keep English files (the record merges three forms' archives under
 * titles no client uses).
 *
 * WHAT STAYS OUT, on purpose:
 *   - Traditional Chinese, French, Russian: no client prints them (sync-official-names.mjs).
 *   - The unlock lines ("Unlocked at 50 trust"): the site words them from the unlock kind.
 *   - Recruitment lines (character_table itemUsage, itemDesc) and module descriptions
 *     (uniequip_table uniEquipDesc): no record carries their English and no page prints them.
 *     A page that shows them needs its English first.
 *   - Voice audio and its language labels.
 *
 * The file has no times and its keys are sorted, so a quiet night writes the same bytes.
 * A table that is missing or too short, or a language that pairs with too few operators,
 * fails the stage, and yesterday's file stays.
 *
 * Run after the English refresh and the voice lines, whose records it pairs with, and
 * official-names, whose JP and KR checkout it reuses:
 *   node scripts/sync/sync-official-operator-story.mjs
 * ARKPEDIA_EN, ARKPEDIA_CN and ARKPEDIA_REGIONAL point it at other checkouts.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { stripRichText } from '../lib/gametext.mjs';
import { characterTables, nativeReview } from './native-cn-operators.mjs';
import { LANGUAGES } from './sync-official-names.mjs';

export const OUTPUT = 'data/official-operator-story.json';
export const VOICES = 'data/operator-voice-lines.json';
export { LANGUAGES };
const OPERATOR_FOLDERS = /^operators-\dstar$/;
/* The fewest rows a real table has, well under today's (EN 2026-12: 428 handbook entries,
   17,785 voice lines). */
const FEWEST = { handbooks: 300, words: 10000 };
/* Under this share of the site's operators paired, a language read the wrong tables. */
const LEAST_SHARE = 0.6;

const rows = value => (Array.isArray(value) ? value : []);
const sorted = object => Object.fromEntries(Object.entries(object).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);

/** A story as the site prints it: no markup, one kind of line break, no indent or trailing space on a line. */
export function storyText(value) {
  return stripRichText(String(value ?? '').replace(/\r\n?/g, '\n')).split('\n').map(line => line.trim()).join('\n').trim();
}
/** For comparing the record with the EN table only: markup, spacing and line breaks aside. */
const comparable = value => stripRichText(String(value ?? '')).replace(/\s+/g, ' ').trim();

/**
 * A "Basic Info" or "Physical Exam" story as its rows: `[Gender] Female` (EN, KR) or
 * `【性別】女` (JP, CN), a value running to the next label, over line breaks (Infection Status).
 */
export function infoRows(value) {
  const text = String(value ?? '').replace(/\r\n?/g, '\n');
  const found = [];
  for (const match of text.matchAll(/[[【]([^\]】\n]+)[\]】]([^[【]*)/g)) {
    found.push({ label: match[1].trim(), value: storyText(match[2]) });
  }
  return found;
}

/** A handbook entry's stories: [{title, text, unlock}] where a group has one story, else null there. */
function stories(entry) {
  return rows(entry?.storyTextAudio).map(group => {
    const list = rows(group?.stories);
    if (list.length !== 1 || typeof list[0]?.storyText !== 'string') return null;
    return { title: String(group.storyTitle ?? '').trim(), text: list[0].storyText, unlock: `${list[0].unLockType}:${list[0].unLockParam ?? ''}` };
  });
}

/** The client's story at the place EN's is, when the two handbooks line up there. */
function sameStory(en, client, index) {
  if (!en || !client || en.length !== client.length) return null;
  const mine = client[index];
  return mine && en[index] && mine.unlock === en[index].unlock && storyText(mine.text) ? mine : null;
}

/** Rows of an info block in the client's words, by position, or null where the counts differ. */
function infoText(record, enStory, clientStory) {
  const entries = plain(record) ? Object.entries(record) : [];
  if (!entries.length || !enStory || !clientStory) return null;
  const en = infoRows(enStory.text);
  const client = infoRows(clientStory.text);
  if (en.length !== client.length) return null;
  // The code name is the story's first row in every client; the record has none. Found by
  // EN's label, and dropped at that place in both.
  const code = en.findIndex(row => /^code ?name$/i.test(row.label));
  const keep = (list) => list.filter((_, i) => i !== code);
  const enRows = keep(en);
  const clientRows = keep(client);
  if (enRows.length !== entries.length || clientRows.some(row => !row.label)) return null;
  return clientRows.map(row => [row.label, row.value]);
}

/** One operator's story text in one client, or null when nothing paired. */
export function operatorStory(record, voices, en, client) {
  const id = record.internalName;
  if (!id) return null;
  const out = {};
  const enStories = stories(en.handbooks[id]);
  const clientStories = stories(client.handbooks[id]);
  const at = (title, text) => enStories.findIndex(story => story && story.title === title && (text === undefined || comparable(story.text) === comparable(text)));

  const profile = at('Profile', record.review?.official ?? null);
  if (record.review?.official && profile >= 0) {
    const mine = sameStory(enStories, clientStories, profile);
    if (mine) out.profile = storyText(mine.text);
  }
  for (const [field, title] of [['basicInfo', 'Basic Info'], ['physicalExam', 'Physical Exam']]) {
    const index = at(title);
    const paired = index >= 0 ? infoText(record[field], enStories[index], sameStory(enStories, clientStories, index)) : null;
    if (paired) out[field] = paired;
  }
  const files = {};
  const titles = rows(record.files).map(file => file?.section);
  for (const file of rows(record.files)) {
    // A title the record repeats could not say which file is which.
    if (!file?.section || titles.filter(title => title === file.section).length !== 1) continue;
    const index = at(file.section, file.description);
    const mine = index >= 0 ? sameStory(enStories, clientStories, index) : null;
    if (mine) files[file.section] = { title: mine.title || file.section, text: storyText(mine.text) };
  }
  if (Object.keys(files).length) out.files = sorted(files);

  const sets = {};
  const own = voices?.textLocale === 'en' ? [[id, voices]] : [];
  const outfits = rows(voices?.skinVoices).filter(set => set?.id && set.textLocale === 'en').map(set => [set.id, set]);
  for (const [wordKey, set] of [...own, ...outfits]) {
    const enWords = en.words.get(wordKey);
    const clientWords = client.words.get(wordKey);
    if (!enWords || !clientWords || enWords.size !== clientWords.size || [...enWords.keys()].some(voiceId => !clientWords.has(voiceId))) continue;
    const lines = {};
    for (const line of rows(set.lines)) {
      const enWord = enWords.get(line?.id);
      const clientWord = clientWords.get(line?.id);
      if (line?.status !== 'current' || !enWord || !clientWord || !line.text || line.text !== enWord.voiceText) continue;
      const text = String(clientWord.voiceText ?? '').replace(/\r\n?/g, '\n').trim();
      const title = String(clientWord.voiceTitle ?? '').trim();
      if (text && title) lines[line.id] = { title, text };
    }
    if (Object.keys(lines).length) sets[wordKey] = sorted(lines);
  }
  if (Object.keys(sets).length) out.voices = sorted(sets);
  return Object.keys(out).length ? out : null;
}

/** One client's tables, by the keys the pairing reads: handbook entries by operator id, and voice lines by set and voice id. */
export function clientTables(read) {
  const handbooks = read('handbook_info_table.json')?.handbookDict ?? {};
  const words = new Map();
  const duplicateSets = new Set();
  for (const word of Object.values(read('charword_table.json')?.charWords ?? {})) {
    if (!word?.wordKey || !word.voiceId) continue;
    if (!words.has(word.wordKey)) words.set(word.wordKey, new Map());
    if (words.get(word.wordKey).has(word.voiceId)) duplicateSets.add(word.wordKey);
    words.get(word.wordKey).set(word.voiceId, word);
  }
  return { handbooks, words, duplicateSets };
}

/* CN-only files are indexed by character, known handbook section and exact unlock.
   No positional fallback: a newly added encrypted report does not shift a join. */
const sections = {
  Profile: ['客观履历', '学生概况'], 'Clinical Analysis': ['临床诊断分析', '特殊疾病筛查'],
  'Archive File 1': ['档案资料一'], 'Archive File 2': ['档案资料二'], 'Archive File 3': ['档案资料三'],
  'Archive File 4': ['档案资料四'], 'Promotion Record': ['晋升记录'],
};
const labels = {
  Gender: '性别', 'Entrance Grade': '入学年级', 'Combat Experience': '战斗经验', 'Place of Birth': '出身地',
  'Date of Birth': '生日', Race: '种族', Height: '身高', 'Infection Status': '矿石病感染情况',
  'Physical Strength': '物理强度', Mobility: '战场机动', Endurance: '生理耐受', 'Tactical Acumen': '战术规划',
  'Combat Skill': '战斗技巧', 'Originium Arts Assimilation': '源石技艺适应性',
  'Academic Proficiency': '学力水平', 'Physical Fitness': '身体素质', 'Mental Health': '心理健康',
  'Social Skills': '社会实践', 'Communication Skills': '沟通技巧', 'Firearms Aptitude': '铳械技艺适应性',
};

function unlockKey(unlock, name) {
  if (unlock === 'Obtain the operator') return 'DIRECT:';
  if (unlock === 'Unlocked at E2') return 'AWAKE:2;1';
  const trust = /^Unlocked at (\d+) trust$/.exec(unlock);
  if (trust) return `FAVOR:${trust[1]}`;
  const legacy = /^Have (?:at least )?(\d+)% Trust with (.+)$/.exec(unlock);
  if (legacy && legacy[2] === name) return `FAVOR:${legacy[1]}`;
  return /^(AWAKE|FAVOR) /.test(unlock) ? unlock.replace(' ', ':') : null;
}

function nativeInfo(record, direct, out) {
  const info = infoRows(direct(['基础档案'])?.text);
  const exam = infoRows(direct(['综合体检测试', '综合能力测试'])?.text);
  if (!['代号', '姓名'].includes(info.shift()?.label)) return;
  // Koromaru's two sticky notes are on the basic file in CN, but the site prints
  // them together in one untitled row after the exam. Keep both notes exactly once.
  if (record.internalName === 'char_4220_kormr') {
    const status = info.at(-1);
    const note = status?.value.match(/\n\n(\*贴在本页的便签之一：[^\n]+\n\*贴在本页的便签之二：[^\n]+)$/);
    if (!note || !record.physicalExam?.['']) return;
    status.value = status.value.slice(0, note.index);
    exam.push({ label: '', value: note[1] });
  }
  for (const [key, rows] of [['basicInfo', info], ['physicalExam', exam]]) {
    const fields = Object.keys(record[key] ?? {});
    if (!fields.length || fields.length !== rows.length || !rows.every(({ label, value }, i) =>
      value && label === (fields[i] === '' ? '' : labels[fields[i]]))) continue;
    out[key] = rows.map(({ label, value }) => [label, value]);
  }
}

function nativeVoices(id, voices, client) {
  const words = client.words.get(id);
  if (voices?.textLocale !== 'zh-CN' || !words?.size || client.duplicateSets?.has(id)) return null;
  const all = rows(voices.lines);
  const current = all.filter(line => line.status === 'current');
  if (current.length !== words.size || new Set(all.map(line => line.id)).size !== all.length) return null;
  const lines = {};
  for (const line of current) {
    const word = words.get(line.id);
    if (word?.charId !== id || word.wordKey !== id || word.voiceId !== line.id || word.charWordId !== `${id}_${line.id}`
      || !word.voiceTitle?.trim() || !word.voiceText?.trim() || word.voiceText !== line.text) return null;
    lines[line.id] = { title: word.voiceTitle.trim(), text: word.voiceText };
  }
  return { [id]: sorted(lines) };
}

function nativeStory(record, voices, en, client) {
  const id = record.internalName;
  const entry = client.handbooks[id];
  if (entry?.charID !== id || Object.hasOwn(en.handbooks, id) || en.words.has(id)) return null;
  const groups = stories(entry);
  const find = (titles, unlock) => {
    const candidates = groups.filter(group => titles.includes(group?.title));
    if (candidates.length !== 1 || candidates[0].unlock !== unlock || !storyText(candidates[0].text)) return null;
    return candidates[0];
  };
  const out = {};
  const direct = titles => find(titles, 'DIRECT:');
  const profile = direct(sections.Profile);
  if (record.review?.official && profile) out.profile = storyText(profile.text);
  nativeInfo(record, direct, out);
  const files = {};
  for (const file of rows(record.files)) {
    const title = file.section;
    if (!title || !file.description || record.files.filter(f => f.section === title).length !== 1) continue;
    const mine = find(sections[title] ?? [title], unlockKey(file.unlock, record.name));
    if (!mine || (mine.title === title && storyText(file.description) !== storyText(mine.text))) continue;
    files[title] = { title: mine.title, text: storyText(mine.text) };
  }
  if (Object.keys(files).length) out.files = sorted(files);
  const sets = nativeVoices(id, voices, client);
  if (sets) out.voices = sets;
  return Object.keys(out).length ? out : null;
}

/** The story file from the site's records, their voice lines and each client's tables. */
export function officialOperatorStory(records, voices, en, clients) {
  const languages = {};
  for (const language of Object.keys(LANGUAGES)) {
    const operators = {};
    for (const record of records) {
      if (!record.internalName || Object.hasOwn(operators, record.internalName)) continue;
      const client = clients[language];
      const native = nativeReview(record, language, en, client);
      if (record.sourceRegion === 'CN' && !native) continue;
      const text = (native ? nativeStory : operatorStory)(record, voices[record.internalName], en, client);
      if (text) operators[record.internalName] = text;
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
  const tables = clientTables(read);
  if (native && (label === 'EN' || label === 'CN')) {
    tables.characters = characterTables(read, label);
  }
  const counts = { handbooks: Object.keys(tables.handbooks).length, words: [...tables.words.values()].reduce((sum, set) => sum + set.size, 0) };
  for (const [kind, fewest] of Object.entries(FEWEST)) {
    if (counts[kind] < fewest) throw new Error(`${label}: ${counts[kind]} ${kind}, fewer than the ${fewest} a real table has`);
  }
  return tables;
}

function siteRecords(root) {
  const data = path.join(root, 'data');
  const records = fs.readdirSync(data).filter(folder => OPERATOR_FOLDERS.test(folder)).sort().flatMap(folder =>
    fs.readdirSync(path.join(data, folder)).filter(file => file.endsWith('.json')).sort()
      .map(file => JSON.parse(fs.readFileSync(path.join(data, folder, file), 'utf8'))));
  const voices = JSON.parse(fs.readFileSync(path.join(root, VOICES), 'utf8'))?.operators;
  if (!plain(voices)) throw new Error(`${VOICES} has no operators`);
  return { records, voices };
}

/** Writes data/official-operator-story.json under `root` from the four clients' excel folders. */
export function syncOfficialOperatorStory(root, excel) {
  const { records, voices } = siteRecords(root);
  const globalIds = new Set(records.filter(record => record.sourceRegion !== 'CN').map(record => record.internalName));
  const native = records.some(record => record.sourceRegion === 'CN');
  const en = readClient(excel.en, 'EN', native);
  const clients = Object.fromEntries(Object.entries(LANGUAGES).map(([language, region]) => [language, readClient(excel[region], region.toUpperCase(), native)]));
  const file = officialOperatorStory(records, voices, en, clients);
  const withEnglishVoices = records.filter(record => voices[record.internalName]?.textLocale === 'en').length;
  const counts = {};
  for (const [language, operators] of Object.entries(file.text)) {
    const values = Object.values(operators);
    const count = kind => values.filter(op => op[kind]).length;
    counts[language] = {
      operators: values.length, profiles: count('profile'), basicInfo: count('basicInfo'), physicalExam: count('physicalExam'),
      files: values.reduce((sum, op) => sum + Object.keys(op.files ?? {}).length, 0), withFiles: count('files'),
      voiceSets: values.reduce((sum, op) => sum + Object.keys(op.voices ?? {}).length, 0), withVoices: count('voices'),
      voiceLines: values.reduce((sum, op) => sum + Object.values(op.voices ?? {}).reduce((n, set) => n + Object.keys(set).length, 0), 0),
    };
    // Today every operator with an EN handbook pairs its files, and every one with EN voice
    // lines pairs them; far fewer is a broken join, not a slow client.
    const global = Object.entries(operators).filter(([id]) => globalIds.has(id));
    const files = global.filter(([, op]) => op.files).length;
    const sets = global.filter(([, op]) => op.voices).length;
    if (files < records.length * LEAST_SHARE) throw new Error(`${language}: only ${files} of ${records.length} operators paired their files`);
    if (sets < withEnglishVoices * LEAST_SHARE) throw new Error(`${language}: only ${sets} of ${withEnglishVoices} operators paired their voice lines`);
  }
  const next = `${JSON.stringify(file, null, 1)}\n`;
  const at = path.join(root, OUTPUT);
  const changed = !fs.existsSync(at) || fs.readFileSync(at, 'utf8') !== next;
  if (changed) fs.writeFileSync(at, next);
  return { counts, changed, operators: records.length, withEnglishVoices, bytes: Buffer.byteLength(next) };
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
    const result = syncOfficialOperatorStory(root, {
      en: path.join(process.env.ARKPEDIA_EN || '.cache/upstream/en-gamedata/en', 'gamedata/excel'),
      cn: path.join(process.env.ARKPEDIA_CN || '.cache/upstream/cn-resource', 'gamedata/excel'),
      jp: path.join(regional, 'jp/gamedata/excel'),
      kr: path.join(regional, 'kr/gamedata/excel'),
    });
    for (const [language, count] of Object.entries(result.counts)) console.log(`  ${language}: ${JSON.stringify(count)} of ${result.operators} operators (${result.withEnglishVoices} with English voice lines)`);
    console.log(result.changed ? `Wrote ${OUTPUT} (${Math.round(result.bytes / 1024)} KB).` : `${OUTPUT} is unchanged.`);
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}
