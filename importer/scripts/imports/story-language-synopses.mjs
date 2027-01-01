/** Offline only. Read the unmodified English reader and the five pinned
 * story_review tables. Regional packs contain [uc]info text, never media.
 * A complete local game tree can replace both the pack and table cache. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const revision = '40b8daff438a09f3b560b807a8b1c69f16545fda';
const pack = 'cd758bf6e2f24b61805c019f63c70f64c2940dc2';
const output = new URL('../../story-language-synopses.json', import.meta.url);
const languages = ['en','jp','kr','cn','tw'];
const absentTW = new Set([
  ...Array.from({ length:7 }, (_, i) => 'act21mini/' + i),
  'story_doberm_set_1/0', 'story_rfalcn_set_2/0', 'story_tanya_set_1/0', 'story_turdus_set_1/0',
]);
const git = (dir, args, input) => execFileSync('git', ['--no-replace-objects', '-C', dir, ...args], {
  input, env:{ ...process.env, GIT_NO_LAZY_FETCH:'1' }, maxBuffer:12 * 1024 * 1024,
});
const decode = bytes => new TextDecoder('utf-8', { fatal:true }).decode(bytes);
const blob = bytes => createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
const tag = { 'Before Operation':'before', 'After Operation':'after', Interlude:'' };

function tables(game, language, cache) {
  const name = 'story_review_table.json';
  const table = language + '/gamedata/excel/' + name;
  const hash = git(game, ['rev-parse','--verify',revision + ':' + table]).toString().trim();
  const body = language === 'en' || !cache || cache === '-' ? git(game, ['cat-file','blob',hash])
    : readFileSync(join(cache,language + '-' + name));
  assert.equal(blob(body), hash, table);
  return JSON.parse(decode(body));
}

function synopsisFiles(game, language) {
  const prefix = language + '/gamedata/story/';
  const tree = decode(git(game, ['ls-tree','-rz',revision,'--',prefix + '[uc]info']));
  const files = new Map();
  for (const entry of tree.split('\0').filter(Boolean)) {
    const [, hash, path] = /^100644 blob ([0-9a-f]{40})\t(.+)\.txt$/.exec(entry) ?? [];
    assert(path?.startsWith(prefix + '[uc]info/'), 'Unexpected synopsis source');
    const key = path.slice(prefix.length + 4).toLowerCase();
    assert(!files.has(key), 'Duplicate synopsis file ' + key);
    files.set(key,hash);
  }
  return files;
}

function readBatch(repository, ids) {
  const bytes = git(repository, ['cat-file','--batch'], ids.join('\n') + '\n');
  let offset = 0;
  const values = ids.map(id => {
    const first = bytes.indexOf(10,offset);
    const [hash, type, size] = bytes.toString('ascii',offset,first).split(' ');
    assert(hash === id && type === 'blob' && Number(size) > 0 && Number(size) < 4096, 'Missing or invalid synopsis ' + id);
    const body = bytes.subarray(first + 1, first + 1 + Number(size));
    assert.equal(blob(body), id);
    offset = first + 2 + Number(size);
    const text = decode(body).trim();
    assert(text && !/[\0\uFFFD]/u.test(text), 'Unreadable synopsis ' + id);
    return text;
  });
  assert.equal(offset, bytes.length);
  return values;
}

/** Repeated chapter names and gaps in before/after numbering are valid.
 * Resolve the original row by explicit index and path, never array position. */
export function englishEpisode(id, section, slots, group) {
  const { index, code, title, path, summary } = section;
  const key = id + '/' + index;
  const matches = slots.filter(([n]) => n === index);
  assert.deepEqual(matches, [[index,code,title,section.tag]], 'Mismatched reader index ' + key);
  const rows = group.infoUnlockDatas.filter(row => row.storyTxt?.toLowerCase() === path);
  const row = rows[0];
  assert(group.id === id && rows.length === 1 && row.storyGroup === id && row.storyId &&
    row.storyName === title && (row.storyCode || '') === code && tag[row.avgTag] === section.tag &&
    /^(activities|obt)(\/[a-z0-9_-]+)+$/.test(path) && row.storyInfo?.toLowerCase() === 'info/' + path &&
    typeof summary === 'string' && summary.trim(), 'Mismatched English record ' + key);
  return { id, index, key, path, summary, storyId:row.storyId, sort:row.storySort, code };
}

export function localInfo(episode, group) {
  const { id, key, storyId, path, code, sort } = episode;
  const rows = group?.infoUnlockDatas?.filter(row => row.storyId === storyId);
  const row = rows?.[0];
  assert(group?.id === id && rows?.length === 1 && row.storyGroup === id && row.storySort === sort &&
    (row.storyCode || '') === code && row.storyTxt?.toLowerCase() === path &&
    row.storyInfo?.toLowerCase() === 'info/' + path, 'Mismatched regional identity ' + key);
  return row.storyInfo.toLowerCase();
}

export function buildSynopses(game, reader, objects = '-', cache = '-') {
  const { chapters } = JSON.parse(readFileSync(new URL('../../../source/data/story-reader-chapters.json', import.meta.url), 'utf8'));
  const english = tables(game, 'en');
  const episodes = [];
  for (const file of readdirSync(reader).sort()) {
    if (!/^[a-z0-9_]+\.json$/.test(file)) continue;
    const id = file.slice(0,-5);
    const chapter = JSON.parse(readFileSync(join(reader,file), 'utf8'));
    if (!Array.isArray(chapter.sections)) continue;
    assert.equal(chapter.revision, revision, id);
    for (const section of chapter.sections) if (section.summary) {
      episodes.push(englishEpisode(id, section, chapters[id], english[id]));
    }
  }
  assert.equal(episodes.length,1962);
  for (const by of ['storyId','key']) assert.equal(new Set(episodes.map(row => row[by])).size, episodes.length);
  const rows = {};
  for (const language of languages) {
    const review = language === 'en' ? english : tables(game, language, cache);
    const files = synopsisFiles(game, language);
    const present = episodes.filter(({ id, key }) => {
      if (language !== 'tw' || !absentTW.has(key)) return true;
      assert(!review[id], 'Recheck Taiwan synopsis ' + key);
      return false;
    });
    const hashes = present.map(episode => {
      const info = localInfo(episode, review[episode.id]);
      const hash = files.get(info);
      assert(hash, 'Missing synopsis ' + language + '/' + episode.key);
      return hash;
    });
    const texts = readBatch(language === 'en' || objects === '-' ? game : objects, hashes);
    for (const [i,{ key, path, storyId, summary }] of present.entries()) {
      if (language === 'en') {
        // Keep the existing English text in its original package. This hash
        // lets the reader verify that exact source before replacing it.
        assert(texts[i] === summary, 'English synopsis drift ' + key);
        rows[key] = { storyId, path, english:createHash('sha256').update(summary).digest('hex'), translations:{} };
      } else rows[key].translations[language] = texts[i];
    }
  }
  return { version:1, package:pack, revision, rows };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [game, reader, objects, cache] = process.argv.slice(2).filter(value => value !== '--check');
  assert(game && reader, 'Expected local game checkout, reader fixture, optional object store and review cache');
  const body = JSON.stringify(buildSynopses(game, reader, objects, cache)) + '\n';
  if (process.argv.includes('--check')) assert(readFileSync(output, 'utf8') === body, 'Synopsis projection changed');
  else writeFileSync(output, body);
  console.log('Verified 1,962 English summaries and 7,837 regional synopses.');
}
