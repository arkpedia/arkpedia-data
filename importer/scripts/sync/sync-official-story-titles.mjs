/** Official group and section titles, joined on the client's group and story IDs. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const output = 'data/official-story-titles.json';
const words = value => typeof value === 'string' ? value.trim() : '';

function byId(rows, label) {
  const ids = new Map();
  for (const row of rows) {
    const id = words(row?.id ?? row?.storyId);
    if (!id || ids.has(id)) throw new Error(`${label}: missing or duplicate story ID ${id}`);
    ids.set(id, row);
  }
  return ids;
}

/** Preserve the EN metadata the readers already use to identify their section. */
export function officialStoryTitles(english, client, lang) {
  const local = byId(Object.values(client), lang);
  const groups = [];
  for (const [id, group] of byId(Object.values(english), 'en')) {
    const own = local.get(id);
    if (!own) continue;
    const stories = byId(own.infoUnlockDatas ?? [], `${lang} ${id}`);
    const sections = [...byId(group.infoUnlockDatas ?? [], `en ${id}`)].flatMap(([storyId, row]) => {
      const title = words(stories.get(storyId)?.storyName);
      const original = words(row.storyName);
      return title && original ? [{ code: words(row.storyCode), original, title }] : [];
    });
    const title = words(own.name);
    if (title || sections.length) groups.push([id, { title, sections }]);
  }
  return Object.fromEntries(groups);
}

export function syncOfficialStoryTitles(root, files) {
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const english = read(files.en);
  if (Object.keys(english).length < 300) throw new Error('The English story review table is incomplete.');
  const text = Object.fromEntries(['ja', 'ko', 'zh-CN'].map(lang => {
    const groups = officialStoryTitles(english, read(files[lang]), lang);
    if (Object.keys(groups).length < Object.keys(english).length * 0.8) throw new Error(`${lang}: insufficient story groups`);
    return [lang, groups];
  }));
  fs.writeFileSync(path.join(root, output), `${JSON.stringify({ version: 1, text })}\n`);
  return text;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const regional = process.env.ARKPEDIA_REGIONAL || '.cache/upstream/regional-gamedata';
  const file = 'gamedata/excel/story_review_table.json';
  const files = {
    en: path.join(process.env.ARKPEDIA_EN || '.cache/upstream/en-gamedata/en', file),
    ja: path.join(regional, 'jp', file),
    ko: path.join(regional, 'kr', file),
    'zh-CN': path.join(process.env.ARKPEDIA_CN || '.cache/upstream/cn-resource', file),
  };
  for (const [lang, groups] of Object.entries(syncOfficialStoryTitles(process.cwd(), files))) {
    const rows = Object.values(groups);
    console.log(`${lang}: ${rows.length} groups, ${rows.reduce((count, row) => count + row.sections.length, 0)} section names.`);
  }
}
