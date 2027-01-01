/** Optional Story text metadata. Run offline with a local ArknightsGamedata checkout,
 * an optional regional object store and optional directory of <lang>-story_review_table.json.
 * Verify each input against the pinned tree. Only labels are emitted, without scripts or media. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = new URL('../../../', import.meta.url);
const revision = '40b8daff438a09f3b560b807a8b1c69f16545fda';
const pack = 'cd758bf6e2f24b61805c019f63c70f64c2940dc2';
const read = name => JSON.parse(fs.readFileSync(new URL(name + '.json', root)));
const values = object => Object.values(object ?? {});
const norm = value => value?.toLowerCase();
const git = args => execFileSync('git', args, {
  env:{ ...process.env, GIT_NO_LAZY_FETCH:'1' }, maxBuffer:64 * 1024 * 1024,
});
function tables(repo, objects, cache, lang) {
  return name => {
    const filename = name + '_table.json';
    const key = lang + '/gamedata/excel/' + filename;
    const oid = git(['-C',repo,'rev-parse','--verify',revision + ':' + key]).toString().trim();
    assert.match(oid, /^[a-f0-9]{40}$/);
    const local = cache && path.join(cache, lang + '-' + filename);
    const input = lang === 'en' || !objects || objects === '-' ? ['-C', repo] : ['--git-dir=' + objects];
    const bytes = local && fs.existsSync(local) ? fs.readFileSync(local) : git([...input,'cat-file','blob',oid]);
    assert.equal(createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex'), oid, key);
    return JSON.parse(bytes);
  };
}

function unique(rows, key) {
  const map = new Map();
  for (const row of rows) {
    assert.ok(row[key] && !map.has(row[key]), 'Missing or duplicate ' + key + ' ' + row[key]);
    map.set(row[key], row);
  }
  return map;
}

/** Match by actual game IDs and script identity. The catalogue has gaps, aliases and
 * four pairs of identical English labels. Match those only if both titles agree. */
export function reviewTitles(id, parts, source, local) {
  assert.equal(local.id, id);
  assert.equal(source.id, id);
  const byId = unique(local.infoUnlockDatas, 'storyId');
  const result = new Map();
  const claimed = new Map();
  for (const [key, row] of unique(source.infoUnlockDatas, 'storyId')) {
    const other = byId.get(key);
    if (!other?.storyName?.trim()) continue;
    assert.ok(row.storyGroup === id && other.storyGroup === id && row.storyTxt &&
      norm(other.storyTxt) === norm(row.storyTxt), 'Changed story identity ' + key);
    const tag = { 'Before Operation':'before', 'After Operation':'after' }[row.avgTag] ?? '';
    const slots = parts.filter(([, code, name, side]) =>
      code === (row.storyCode || '') && name === row.storyName && side === tag);
    assert.ok(slots.length, 'Missing English slot ' + key);
    for (const [index] of slots) {
      const count = (claimed.get(index)?.count ?? 0) + 1;
      claimed.set(index, { count, expected:slots.length });
      const title = other.storyName.trim();
      assert.equal(result.get(index) ?? title, title, 'Ambiguous label ' + key);
      result.set(index, title);
    }
  }
  for (const [index, { count, expected }] of claimed) {
    assert.equal(count, expected, 'Incomplete duplicate group ' + id + '/' + index);
  }
  return result;
}

function pinnedData() {
  const { entries } = read('source/data/story-reader-library');
  const { chapters } = read('source/data/story-reader-chapters');
  const related = read('importer/story-related');
  const supplement = read('importer/story-catalogue-supplement');
  for (const source of [supplement, related]) {
    assert.equal(source.package, pack);
    assert.equal(source.revision, revision);
  }
  const paths = new Map();
  const add = (id, index, section) => {
    const slot = chapters[id].find(([i]) => i === index);
    assert.ok(slot && slot[1] === section.code && (!slot[2] || slot[2] === section.title) && slot[3] === section.tag);
    // Some original catalogue rows were blank. The supplement supplies their display names.
    slot[2] = section.title;
    paths.set(id + '/' + index, section.path);
  };
  for (const { id, sections } of supplement.entries) {
    for (const section of sections) add(id, section.index, section);
  }
  for (const id of ['rogue_6','rogue_6_month_team_1']) {
    for (const [i, section] of read('source/data/story-reader/' + id).sections.entries()) add(id, i, section);
  }
  const legion = supplement.entries.find(row => row.id === 'legion').sections[0];
  assert.equal(legion.path, 'obt/legion/system_legion_01');
  return { entries, chapters, paths, operators:related.operators, legion };
}

// Stationary Security Service has no activity entry. Its only reply on this
// turn is the exact mode name with a question mark, repeated later in dialogue.
function legionTitle(legion, englishTitle, language) {
  const data = read('importer/story-catalogue-languages/' + language);
  assert.ok(data.language === language && data.package === pack && data.revision === revision);
  const local = data.episodes['legion/0'];
  assert.ok(local.path === legion.path && local.rows.length === legion.lines.length);
  const choice = row => {
    assert.ok(row.kind === 'choice' && row.decision?.length === 1 && row.decision[0].value === '1');
    const label = row.decision[0].label;
    assert.match(label, /^.+[?？]$/u);
    return label.slice(0, -1);
  };
  assert.equal(choice(legion.lines[35]), englishTitle);
  const name = choice(local.rows[35]);
  assert.ok(local.rows[41].text.includes(name) && local.rows[45].text.includes(name));
  return name;
}

function compile({ entries, chapters, paths, operators, legion }, english, table, language) {
  const review = table('story_review');
  const characters = table('character');
  const equipment = table('uniequip');
  const activity = table('activity');
  const meta = table('story_review_meta');
  const rogue = table('roguelike_topic');
  const sandbox = table('sandbox_perm').basicInfo;
  const lore = read('importer/story-lore/' + language);
  assert.ok(lore.language === language && lore.revision === revision);
  const groups = {};
  for (const { id, category, title:englishTitle } of entries) {
    const parts = chapters[id];
    const local = review[id];
    let title = local?.name;
    const labels = local ? reviewTitles(id, parts, english[id], local) : new Map();
    const set = (index, name) => {
      assert.ok(name?.trim() && !labels.has(index), 'Missing or duplicate title ' + id + '/' + index);
      labels.set(index, name.trim());
    };
    const fromPath = (file, name) => {
      const matches = parts.filter(([i]) => paths.get(id + '/' + i) === norm(file));
      assert.equal(matches.length, 1, 'Unmatched game path ' + file);
      set(matches[0][0], name);
    };
    const owner = operators[id];
    if (category === 'record' && local) {
      const suffix = / \[\d+\]$/.exec(englishTitle)?.[0];
      assert.ok(characters[owner]?.name && suffix, id);
      title = characters[owner].name + suffix;
    }
    if (category === 'module') {
      const item = equipment.equipDict[id];
      if (!item) continue;
      // Class forms share the base operator's displayed name. Their designation
      // remains distinct. Verify the equippable class via the client relation.
      assert.ok(item.uniEquipId === id && equipment.charEquip[owner]?.includes(id));
      const operator = characters[item.charId]?.name;
      assert.ok(operator && item.typeName1);
      title = operator + ', ' + [item.typeName1, item.typeName2].filter(Boolean).join(' ');
      fromPath(id, item.uniEquipName);
    }
    if (category === 'extra' || id === 'act1sandbox' || id === 'rogue_0') {
      const key = id === 'rogue_0' ? 'act12d6' : id;
      const event = activity.basicInfo[key];
      if (event?.id === key) title = event.name + (/ 20\d{2}$/.exec(englishTitle)?.[0] ?? '');
    }
    if (id === 'legion') title = legionTitle(legion, englishTitle, language);
    if (sandbox[id]?.topicId === id) title = sandbox[id].topicName;
    if (id === 'rogue_0') {
      // Keep the historical client provenance from the lore importer. The current
      // mirror repeats the same Simplified Chinese file in all five directories.
      for (const row of lore.themes[id]?.groups.ending ?? []) {
        assert.match(row.id, /^ro_ending_[123]$/);
        fromPath('activities/act12d6/level_act12d6_ending_' + row.id.at(-1), row.title);
      }
    }
    const [topicId, team] = id.split('_month_team_');
    const topic = rogue.topics[topicId];
    if (topic?.id === topicId) {
      const detail = rogue.details[topicId];
      title = topic.name;
      if (team) {
        const squad = detail.monthSquad['month_team_' + team];
        assert.equal(squad.id, 'month_team_' + team);
        title += ' · M' + team + ' - ' + squad.teamName;
        const chat = detail.archiveComp.chat.chat[squad.chatId];
        for (const item of values(chat.clientChatItemData ?? chat.chatItemList)) {
          const zone = detail.zones[item.chatZoneId];
          const floor = item.chatFloor ?? item.floor;
          assert.ok(zone?.id === item.chatZoneId && zone.name && Number.isInteger(floor));
          fromPath(item.chatStoryId, floor + ' · ' + zone.name);
        }
      } else if (id === 'rogue_1') {
        for (const ending of values(detail.endings)) {
          assert.match(ending.id, /^ro_ending_[1-4]$/);
          // This season's alternate archive labels also refer to these paths.
          const path = 'obt/roguelike/ro1/level_rogue1_ending_' + ending.id.at(-1);
          const slot = parts.find(([i, code]) => !code && paths.get(id + '/' + i) === path);
          assert.ok(slot);
          set(slot[0], ending.name);
        }
      } else {
        for (const book of values(detail.archiveComp.endbook.endbook)) {
          if (!parts.some(([i]) => paths.get(id + '/' + i) === norm(book.avgId))) continue;
          fromPath(book.avgId, book.title);
          for (const item of values(book.clientEndbookItemDatas)) {
            fromPath(item.textId, book.title + ' - ' + item.endbookName);
          }
        }
      }
    }
    const archive = meta.actArchiveData.components[id];
    for (const { avgId } of values(archive?.avg?.avgs)) {
      const original = english.avgs[avgId];
      const regional = meta.actArchiveResData.avgs[avgId];
      assert.ok(regional.id === avgId && norm(regional.contentPath) === norm(original.contentPath));
      const slot = parts.find(([, code, name]) => code === original.desc && name === code);
      assert.ok(slot);
      set(slot[0], regional.desc);
    }
    if (id === 'act29side' || id === 'act42side') {
      for (const { storyId } of values(archive.challengeBook.stories)) {
        const book = meta.actArchiveResData.challengeBooks[storyId];
        assert.equal(book.storyId, storyId);
        fromPath(book.textId, book.storyName);
      }
    }
    if (id === 'act29side') {
      const names = new Map();
      for (const row of values(activity.activity.TYPE_ACT29SIDE[id].investDataMap)) {
        const file = norm(row.storyId);
        assert.equal(names.get(file) ?? row.investNpcName, row.investNpcName);
        names.set(file, row.investNpcName);
      }
      for (const [file, name] of names) fromPath(file, name);
    }
    if (id === 'act21side') {
      for (const [index, , name] of parts) {
        const match = /^([A-Za-z]+) (\d+)$/.exec(name);
        if (!match || !paths.get(id + '/' + index)?.startsWith('activities/act21side/task/text_')) continue;
        const card = activity.siracusaData.charCardMap['char_card_' + match[1]];
        assert.ok(card?.charCardName && card.charCardId === 'char_card_' + match[1]);
        set(index, card.charCardName + ' ' + match[2]);
      }
    }
    if (!title?.trim()) { assert.equal(labels.size, 0); continue; }
    const sections = parts.flatMap(([index, code, original]) => labels.has(index) ?
      [{ index, code, original:original.trim(), title:labels.get(index) }] : []);
    assert.equal(sections.length, labels.size);
    groups[id] = { title:title.trim(), sections };
  }
  return { version:1, revision, language, groups };
}

export function buildLanguageTitles(repo, objects, cache) {
  const base = tables(repo, objects, cache, 'en');
  const english = { ...base('story_review'), avgs:base('story_review_meta').actArchiveResData.avgs };
  const data = pinnedData();
  const editions = {};
  for (const language of ['jp','kr','cn','tw']) {
    editions[language] = compile(data, english, tables(repo, objects, cache, language), language);
  }
  return { version:1, revision, package:pack, editions };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2);
  const data = buildLanguageTitles(...args.filter(arg => arg !== '--check'));
  const file = new URL('importer/story-language-titles.json', root);
  const bytes = JSON.stringify(data) + '\n';
  if (args.includes('--check')) assert.ok(fs.readFileSync(file, 'utf8') === bytes, 'Stale Story language titles');
  else fs.writeFileSync(file, bytes);
  for (const { language, groups } of values(data.editions)) {
    console.log(language, Object.keys(groups).length, values(groups).flatMap(group => group.sections).length);
  }
}
