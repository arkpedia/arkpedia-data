/** Offline projection of authored IS and RA archive text. Never guess an
 * event graph by splitting a filename or similarly numbered choice IDs. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { battleSource } from './story-battle.mjs';
import { challengeBooks, desertRoutes, levelBindings, originalRoutes, originalScripts,
  reclamationScripts, strategyLinks, strategyTranscripts } from './story-lore-scripts.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const revision = '40b8daff438a09f3b560b807a8b1c69f16545fda';
const languages = ['en','jp','kr','cn','tw'];
const archived = {
  // Kengxxiao/ArknightsGameData. The English checksum is shared with the
  // existing Fungimist planner's build-is1-archive.mjs.
  roguelike: {
    revision:'1be695b5f0b768dc2db6702fa6d0c9d8438ed601',
    en_US:'d8fe7ba54565f52f5cb8ce96997f2aa3ae59688f1df3505fd03a38dbacffe11d',
    ja_JP:'f5df7fce3d66815a41d16d69352807bb56e18394026c28ce448c772009b6b19b',
    ko_KR:'203bbedc8bd51cb89956e3d701b9c5572a6167bcaeb184da2919f6ef811b6339',
  },
  // PuppiizSunniiz/ArknightsGameData_YoStar, the same client revision
  // as the Fire Within the Sand opening and ending scripts.
  sandbox: {
    revision:'0d714c5426d7f3d947607122eab688fa72d5f4eb',
    en_US:'b5d208df03bea5a9169407e690646e332ed78ab9ef66adf22f8e2db58a045159',
    ja_JP:'f12f3c0076993e787cd4032f31ccb58fb5d814850db6b43f28e700aeccaaed43',
    ko_KR:'6ed457d4ef8498a05abe17203abab96e043c1a90d89f72d2e0492f526fb4996d',
  },
};
// Keep the localized IS1 and RA1 records that were later replaced with
// identical Simplified Chinese tables across the five primary folders.
// Each RA1 edition supplies its table and all dialogue at one revision.
const regionalArchives = {
  tw: { // aelurum/ArknightsGameData
    roguelike: {
      revision:'d410def93ce625273635667a5509073be3dc6b33',
      zh_TW:'60d44963504c77cdf81382b9552eafcb9153b461da19974693ded793b83e24d1',
    },
    sandbox: {
      revision:'3c14731ed552fe5e86c9684185423734e4e981c8',
      zh_TW:'2fcfa6fde5cf8ee22b3dc606464391601a145fb69ae6cebbc062c5aa0e4368f5',
    },
  },
  cn: { // Kengxxiao/ArknightsGameData
    sandbox: {
      revision:'c9e02612fd2129653135c27b6e4409440caf14cf',
      zh_CN:'2fe9f464b6cd3f179f616c6fd5c91fb3e0bedce49ba8d1237725cd8724d79d3b',
    },
  },
};
const locale = { en:'en_US', jp:'ja_JP', kr:'ko_KR', cn:'zh_CN', tw:'zh_TW' };
// The main mirror has the V3 scripts and items but omits the localized
// V3 hierarchy in these three editions. Use the stage importer's pinned
// PuppiizSunniiz/ArknightsGameData_YoStar tables only for that hierarchy.
const v3Mirror = {
  revision:'57c5d4b7459e0ea015fe3a106a3a89fdbda7d98b',
  en_US:'c103028b3673c7c5640aaf77222738f6b068b0e9efd2dc84a911ee38a5cccad5',
  ja_JP:'a9b5df14cc785c44d3058d51c47dc4f084099d25ec28161fac4ed340c8a3f9ff',
  ko_KR:'a18231f60a58851ca3f3c9d82c58d6411296ae43f1b90ee83cda7d4b91421aa0',
};
const git = args => execFileSync('git', args, {
  env:{ ...process.env, GIT_NO_LAZY_FETCH:'1' }, maxBuffer:64 * 1024 * 1024,
});
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
function archivedTable(history, language, file, historical) {
  const bytes = fs.readFileSync(path.join(history, historical.revision, locale[language], file));
  assert.equal(sha256(bytes), historical[locale[language]], 'Wrong archive for ' + language + '/' + file);
  return { source:historical.revision, table:JSON.parse(bytes) };
}

function table(repo, pack, history, language, name, historical = regionalArchives[language]?.[name] ?? archived[name]) {
  const file = 'gamedata/excel/' + name + '_table.json';
  if (historical && Object.hasOwn(historical, locale[language])) {
    return archivedTable(history, language, file, historical);
  }
  if (historical) assert.ok(language === 'cn' && name === 'roguelike');
  const filename = language + '/' + file;
  const hash = git(['-C', repo, 'rev-parse', '--verify', revision + ':' + filename]).toString().trim();
  assert.match(hash, /^[a-f0-9]{40}$/);
  const input = language === 'en' || historical || pack === '-' ? ['-C', repo] : ['--git-dir=' + pack];
  const bytes = git([...input, 'cat-file', 'blob', hash]);
  const digest = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  assert.equal(digest, hash);
  return { source:revision, table:JSON.parse(bytes) };
}

const values = rows => Object.values(rows ?? {});
// Retain actual terms in angle brackets. They are not HTML.
export function cleanLore(value) {
  if (typeof value !== 'string') return;
  const text = value.replace(/<(?:@[\w.]+|\/|color=#[\da-f]+|\/color|\/?i|\/?b)>/gi, '')
    .replace(/\\n|\r\n?/g, '\n').trim();
  return text || undefined;
}

function records() {
  const groups = {};
  const keys = new Set();
  function add(kind, id, title, text, detail, extra) {
    title = cleanLore(title);
    text = cleanLore(text);
    detail = cleanLore(detail);
    if (!title && !text && !detail) return;
    assert.ok(title && typeof id === 'string' && /^[\w-]+$/.test(id), 'Missing title or ID in ' + kind + '/' + id);
    const key = kind + '/' + id;
    assert.ok(!keys.has(key), 'Duplicate record ' + key);
    keys.add(key);
    const row = { id, title, text, detail:detail === text ? undefined : detail, ...extra };
    (groups[kind] ??= []).push(row);
  }
  function finish() {
    for (const scene of groups.scene ?? []) for (const key of scene.choices ?? []) {
      assert.ok(keys.has('choice/' + key), 'Missing choice ' + key);
    }
    for (const choice of groups.choice ?? []) if (choice.next) {
      assert.ok(keys.has('scene/' + choice.next), 'Missing outcome ' + choice.next);
    }
    return groups;
  }
  return { add, finish };
}

export function strategies(topic) {
  const { add, finish } = records();
  // Other choices have no explicit originating scene in these tables.
  // The ending report links a subset. It does not define every possible
  // option in the game or the conditions for selecting one.
  const related = new Map();
  for (const event of values(topic.endingDetailList)) {
    const scene = event.choiceSceneId;
    if (!Object.hasOwn(topic.choiceScenes, scene)) continue;
    for (const id of values(event.paramList)) {
      if (!Object.hasOwn(topic.choices, id)) continue;
      if (!related.has(scene)) related.set(scene, new Set());
      related.get(scene).add(id);
    }
  }
  for (const v of values(topic.choiceScenes)) {
    const ids = related.get(v.id);
    add('scene', v.id, v.title, v.description, null, ids ? { choices:[...ids] } : {});
  }
  for (const v of values(topic.choices)) {
    add('choice', v.id, v.title, v.description, null, v.nextSceneId ? { next:v.nextSceneId } : {});
  }
  const floors = new Set();
  for (const v of values(topic.zones)) {
    const copy = JSON.stringify([v.name, v.description, v.endingDescription]);
    if (floors.has(copy)) continue;
    floors.add(copy);
    add('floor', v.id, v.name, v.description, v.endingDescription);
  }
  for (const v of values(topic.stages)) if (v.isBoss) add('boss', v.id, v.name, v.description, v.eliteDesc);
  for (const v of values(topic.items ?? topic.itemTable?.items)) if (v.type === 'RELIC') {
    add('collectible', v.id, v.name, v.description, v.usage);
  }
  for (const v of values(topic.endings)) add('ending', v.id, v.name, v.description ?? v.desc);
  return finish();
}

export function reclamation(theme, items, prefix) {
  const { add, finish } = records();
  const entrances = new Set(values(theme?.eventData ?? theme?.eventDatas).map(event => event.enterSceneId ?? event.eventSceneId));
  for (const v of values(theme?.eventSceneData ?? theme?.eventSceneDatas)) {
    const id = v.eventSceneId ?? v.choiceSceneId ?? v.sceneId;
    const choices = v.choiceIds ?? v.choices ?? v.choiceIdList;
    add('scene', id, v.title, v.desc ?? v.description, null, {
      choices:choices?.length ? choices : undefined, entrance:entrances.has(id) || undefined,
    });
  }
  // A type such as NEXT or TRADE does not identify a target. Even where
  // a suffix appears to match, show only the supplied text of that choice.
  for (const v of values(theme?.eventChoiceData ?? theme?.eventChoiceDatas)) {
    add('choice', v.choiceId, v.title, v.desc ?? v.description);
  }
  for (const v of values(theme?.questLineData)) add('route', v.questLineId, v.questLineTitle, v.questLineDesc);
  for (const v of values(theme?.questData)) if (v.isDisplay) {
    add('quest', v.questId, v.questTitle, v.questDesc, v.questTargetDesc);
  }
  for (const v of values(theme?.stageData ?? theme?.stageDatas)) add('stage', v.stageId, v.name, v.description);
  for (const v of values(items)) if (v.itemId.startsWith(prefix + '_') && v.itemType !== 'PLACEHOLDER') {
    add('item', v.itemId, v.itemName, v.itemDesc, v.itemUsage);
  }
  return finish();
}

/** Keep optional chapter names and the field archive on the same hierarchy. */
export function sandboxDetail(ra, id, language, history) {
  const mirror = id === 'sandbox_2' && Object.hasOwn(v3Mirror, locale[language])
    ? archivedTable(history, language, 'gamedata/excel/sandbox_perm_table.json', v3Mirror) : undefined;
  if (mirror) assert.equal(mirror.table.basicInfo[id].topicName, ra.basicInfo[id].topicName);
  const detail = id === 'sandbox_1' ? ra.detail.SANDBOX_V2[id] :
    (mirror?.table ?? ra).detail.SANDBOX_V3[id];
  assert.equal(ra.basicInfo[id].topicId, id);
  return { detail, metadata:mirror?.source };
}

function compile(repo, pack, history, language, levels, operations) {
  const read = name => table(repo, pack, history, language, name);
  const source = battleSource(repo, '-', pack, language);
  const themes = {};
  const first = read('roguelike');
  themes.rogue_0 = { source:first.source, groups:strategies(first.table) };
  const desert = read('sandbox');
  const theme = desert.table.sandboxActTables.act1sandbox;
  const groups = reclamation(theme, desert.table.itemDatas, 'sandbox_0');
  Object.assign(groups, originalScripts(source, path.join(history, desert.source), locale[language], theme, cleanLore));
  themes.act1sandbox = { source:desert.source, groups, routes:originalRoutes(groups) };
  const topics = read('roguelike_topic').table.details;
  for (let number = 1; number <= 6; number++) {
    const id = 'rogue_' + number;
    if (language === 'tw' && number === 6) { assert.equal(topics[id], undefined); continue; }
    themes[id] = { source:revision, groups:strategies(topics[id]) };
  }
  themes.rogue_3.groups.challenge = challengeBooks(source, topics.rogue_3, cleanLore);
  strategyTranscripts(source, topics, themes, operations);
  const ra = read('sandbox_perm').table;
  for (const id of ['sandbox_1', 'sandbox_2']) {
    const { detail, metadata } = sandboxDetail(ra, id, language, history);
    const archive = reclamation(detail, ra.itemData, id);
    // Preserve the existing first page of the Relaunch Anchor archive.
    const groups = id === 'sandbox_2' ? { item:archive.item, ...archive } : archive;
    const scripts = reclamationScripts(source, id, detail, levels, cleanLore);
    Object.assign(groups, scripts);
    const routes = id === 'sandbox_1' ? desertRoutes(detail, groups) : undefined;
    themes[id] = { source:revision, metadata, groups, routes };
  }
  return { version:1, revision, language, themes };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const [repo, pack, history, ...options] = process.argv.slice(2);
  assert.ok(repo && pack && history, 'Pass source checkout, regional object directory or -, and historical table folder');
  const check = options.includes('--check');
  const english = battleSource(repo, options.find(arg => arg !== '--check') ?? '-', pack, 'en');
  const levels = levelBindings(english);
  const operations = strategyLinks(english);
  const folder = path.join(root, 'story-lore');
  if (!check) fs.mkdirSync(folder, { recursive:true });
  for (const language of languages) {
    const data = compile(repo, pack, history, language, levels, operations);
    const bytes = JSON.stringify(data) + '\n';
    const file = path.join(folder, language + '.json');
    if (check) assert.ok(fs.readFileSync(file, 'utf8') === bytes, 'Stale lore projection ' + language);
    else fs.writeFileSync(file, bytes);
    console.log(language, Object.keys(data.themes).length, Buffer.byteLength(bytes), sha256(bytes));
  }
}
