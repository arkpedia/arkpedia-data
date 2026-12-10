/** Join client medal text to the Global catalogue by game ID. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const output = 'data/official-medal-text.json';
const languages = ['ja', 'ko', 'zh-CN'];

function index(rows, id, label) {
  const entries = new Map();
  for (const row of rows) {
    const key = row?.[id];
    if (typeof key !== 'string' || !key || entries.has(key)) throw new Error(`${label}: invalid or duplicate ${id}: ${key}`);
    entries.set(key, row);
  }
  return entries;
}

function selectText(catalogue, client, id, fields, label) {
  return Object.fromEntries(catalogue.flatMap(({ id: key }) => {
    const record = client.get(key);
    if (!record) return [];
    const text = Object.fromEntries(fields.flatMap(([field, source]) => {
      const word = record[source];
      if (word == null || word === '') return [];
      if (typeof word !== 'string') throw new Error(`${label}: invalid ${id} ${key} field ${source}`);
      return word.trim() ? [[field, word.trim()]] : [];
    }));
    return Object.keys(text).length ? [[key, text]] : [];
  }));
}

export function officialMedalText(catalogue, table, label) {
  if (!Array.isArray(table?.medalList) || !table.medalTypeData || typeof table.medalTypeData !== 'object' || Array.isArray(table.medalTypeData)) {
    throw new Error(`${label}: missing medal list or categories`);
  }
  const categories = Object.values(table.medalTypeData);
  const medals = selectText(catalogue.medals, index(table.medalList, 'medalId', label), 'medal', [
    ['name', 'medalName'], ['description', 'description'], ['requirement', 'getMethod'],
  ], label);
  const sets = selectText(catalogue.sets, index(categories.flatMap(category => Array.isArray(category.groupData) ? category.groupData : []), 'groupId', label), 'set', [
    ['name', 'groupName'], ['description', 'groupDesc'],
  ], label);
  const categoryText = selectText(catalogue.categories, index(categories, 'medalGroupId', label), 'category', [['name', 'medalName']], label);

  // Clients can differ in category IDs and the newest releases. A short table or a
  // failed join must not erase the last usable slice.
  for (const [rows, words, labelName] of [[catalogue.medals, medals, 'medals'], [catalogue.sets, sets, 'sets']]) {
    const joined = Object.values(words).filter(entry => entry.name).length;
    if (joined < rows.length * 0.8) throw new Error(`${label}: only ${joined} of ${rows.length} ${labelName} have names`);
  }
  return { medals, sets, categories: categoryText };
}

export function syncOfficialMedalText(root, tables) {
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const catalogue = read(path.join(root, 'public/medal-catalogue.json'));
  if (catalogue.version !== 1 || !catalogue.medals?.length || !catalogue.sets?.length || !catalogue.categories?.length) {
    throw new Error('Global medal catalogue is missing medals, sets or categories');
  }
  const text = Object.fromEntries(languages.map(lang => [lang, officialMedalText(catalogue, read(tables[lang]), lang)]));
  fs.writeFileSync(path.join(root, output), `${JSON.stringify({ version: 1, text })}\n`);
  return text;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // official-names has already checked out JP/KR at this refresh's pinned revision.
  const regional = process.env.ARKPEDIA_REGIONAL || '.cache/upstream/regional-gamedata';
  const tableFile = 'gamedata/excel/medal_table.json';
  const tables = {
    ja: path.join(regional, 'jp', tableFile),
    ko: path.join(regional, 'kr', tableFile),
    'zh-CN': path.join(process.env.ARKPEDIA_CN || '.cache/upstream/cn-resource', tableFile),
  };
  for (const [lang, slice] of Object.entries(syncOfficialMedalText(process.cwd(), tables))) {
    console.log(`${lang}: ${Object.keys(slice.medals).length} medals, ${Object.keys(slice.sets).length} sets, ${Object.keys(slice.categories).length} categories.`);
  }
}
