/** Optional companion to the immutable English Story package. Run from a
 * checked app checkout with node --import tsx (see docs/importer.md).
 * No media, network requests or changes to the normal import path. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { storyCues } from './story-cues.mjs';
import { storySource } from './story-source.mjs';
import { characterFile } from './story-illustrations.mjs';
import { timoEntries } from '../lib/timo-chapters.mjs';
import { timoSandboxRows } from '../lib/timo-library.mjs';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const pack = 'cd758bf6e2f24b61805c019f63c70f64c2940dc2';
const revision = '40b8daff438a09f3b560b807a8b1c69f16545fda';
// These expired events have no source scripts at the primary revision.
// Git blob IDs from PuppiizSunniiz/ArknightsGameData_YoStar, en_US.
const archiveRevision = '0d714c5426d7f3d947607122eab688fa72d5f4eb';
// The current English review table still provides the six exact script
// names, but their bodies survive only in the akgcc.github.io archive.
const miniRevision = 'e51a17c62db332f19f1b031095c3cd6d2472d5c4';
const miniBlobs = [
  'df5d05f49b09069cf5be50274713e25140c01752', '3eac8fb8f8b84bcdbcc662015fb2b2e39fbf65a0',
  '717777365799b90b10d61a6c0f555094988ae330', '931c23dda75d913a8f1d873668899410fd344893',
  '646b656e30d03b895b5bd651e96d2690645c5516', '9153f36502f20a4dd2b87064bb333b9664063f9b',
];
const archived = {
  act1sandbox: [
    ['Intro', 'entry', '13d028d4184ea33ce2e4a45d24eea068781f72ed'],
    ['Ending 1', 'ending_1', '189b07289bb4d550950aa0edcb9744483e2dd456'],
    ['Ending 2', 'ending_2', '00e93a052566970ff4068d038b8f3ad4f99e2fe2'],
    ['Ending 3', 'ending_3', 'dee46f46aca9f82f4f98ad5955b181498f266d58'],
  ],
  act17d1: [['Intro', 'entry', '4d764888946198937ca29460be74f1f0de6e9664']],
};
const normalize = key => key?.toLowerCase();

export function legacyRogue(id, topic, detail, reviewMeta, exists) {
  const n = id.slice('rogue_'.length);
  const parts = [];
  const add = (storyTxt, storyName) => parts.push({ storyTxt: normalize(storyTxt), storyName });
  const first = 'obt/roguelike/ro' + n + '/level_rogue' + n + '_entry';
  if (exists(first)) add(first, 'Prologue');
  const archive = detail.archiveComp;
  const books = Object.values(archive.endbook?.endbook ?? {});
  if (books.length) {
    for (const book of books) {
      add(book.avgId, book.title);
      for (const row of Object.values(book.clientEndbookItemDatas)) add(row.textId, book.title + ' - ' + row.endbookName);
    }
  } else {
    for (const [key, row] of Object.entries(detail.endings)) add(first.replace(/entry$/, 'ending_' + key.split('_').at(-1)), row.name);
  }
  // IS2 has a second set of five labelled archive entries pointing to
  // the same files. All ten addresses are distinct progress slots.
  const review = { [id]: { infoUnlockDatas: parts } };
  const list = timoEntries({ review, reviewMeta }, id);
  const groups = [{ id, title: topic.name, rows: list }];
  let month = 0;
  for (const [key, squad] of Object.entries(detail.monthSquad)) {
    const chat = archive.chat.chat[squad.chatId];
    groups.push({ id: id + '_' + key, title: topic.name + ' · M' + (++month) + ' - ' + squad.teamName,
      rows: Object.values(chat.clientChatItemData ?? chat.chatItemList).map(row => ({
        storyTxt: row.chatStoryId, storyName: 'Floor ' + (row.chatFloor ?? row.floor),
      })) });
  }
  return groups;
}

// The chat delay also appears on choices and awards. Apply it once to
// the whole row, independent of the text reveal speed. All five clients
// use values in the same 0–5 second range.
function chatWait(value) {
  if (value === undefined) return {};
  assert.match(value, /^(?:\d+(?:\.\d+)?|\.\d+)$/);
  const textAt = Number(value);
  assert.ok(textAt <= 5, 'Review unusually long chat delay');
  return textAt ? { textAt } : {};
}

/** Popup bodies may continue on the next physical line. A continuation
 * must never swallow a blank line, a delay or the next speaker. The
 * explicit Delay after a popup belongs to the next row or to the outro. */
export function popupLines(raw, names, line) {
  const rows = [];
  let wait = 0;
  for (const input of raw.replace(/\\[ \t]*\r?\n[ \t]*(?=[^\s\[])/gu, ' ').split(/\r?\n/)) {
    const value = input.trim();
    if (!value || /^\[header\b/i.test(value)) continue;
    const delay = /^\[delay\(time=([\d.]+)\)\]$/i.exec(value);
    if (delay) {
      wait += chatWait(delay[1]).textAt ?? 0;
      assert.ok(wait <= 5, 'Review consecutive popup delays');
      continue;
    }
    const popup = /^\[PopupDialog\(dialogHead="\$avatar_(\w+)"[^\]]*\)\][ \t]*(.+)$/i.exec(value);
    assert.ok(popup && Object.hasOwn(names, popup[1]) && names[popup[1]], 'Unexpected popup command or speaker');
    const text = popup[2].replace(/<@tu\.kw>([^<>]+)<\/>/gi, '<b>$1</b>');
    assert.ok(!text.endsWith('\\') && !/<@|<\/>/.test(text), 'Malformed popup text');
    rows.push({ ...line(text, names[popup[1]]), ...(wait && { textAt:wait }) });
    wait = 0;
  }
  assert.ok(rows.length);
  if (wait) rows.at(-1).endCues = [{ kind:'textEnd', at:wait }];
  return rows;
}

export function chatLines(raw, names, line, { options, item, script, key } = {}) {
  const rows = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const value = rawLine.trim();
    if (!value) continue;
    const [, command, fields, text] = /^\[(\w+)(?:\((.*?)\))?\]\s*(.*)$/i.exec(value) ?? [];
    if (!command) { rows.push(line(value)); continue; }
    const attr = Object.fromEntries(Array.from((fields ?? '').matchAll(/(\w+)\s*=\s*(?:"([^"]*)"|([^,\s]+))/g), m => [m[1], m[2] ?? m[3]]));
    const wait = chatWait(attr.delay);
    switch (command.toLowerCase()) {
      case 'title':
        // IS2 uses an internal log key here. A witness statement is prose.
        if (!/^MAIN_LOG_\d+_\d+$/.test(text) && text) rows.push(line(text));
        break;
      case 'div':
        if (text) rows.push(line(text));
        break;
      case 'dialog':
      case 'voicewithin':
      case 'narration':
        if (text) rows.push({ ...line(text, names[attr.head] ?? names[attr.style]), ...wait });
        break;
      case 'obtain': {
        const name = item?.[attr.id];
        assert.ok(name, 'Unknown item ' + attr.id);
        rows.push({ ...line(name), ...wait });
        break;
      }
      case 'optionbranch': {
        assert.ok(options && script, 'Nested or detached companion choices');
        const choices = Object.entries(attr).filter(([k]) => /^option\d+$/.test(k)).map(([, id]) => options[id]);
        assert.ok(choices.length && choices.every(c => c?.optionDesc && normalize(c.optionScript) === key));
        const decision = choices.map((c, i) => ({ value: String(i + 1), label: c.optionDesc }));
        const at = rows.length;
        rows.push({ kind: 'choice', text: decision.map(c => c.value + '. ' + c.label).join('\n'), decision, ...wait });
        for (const [i, choice] of choices.entries()) {
          if (!choice.optionGoToScript) continue;
          const next = normalize(choice.optionGoToScript);
          assert.match(next, /^activities\/act21side\/task\/text_[a-z0-9_]+$/);
          rows.push({ kind: 'choice', text: 'Choice: ' + choice.optionDesc, branch: { decision: at, values: [String(i + 1)] } });
          rows.push(...chatLines(script(next), names, line, { item }));
        }
        break;
      }
      default: throw Error('Unknown archive directive ' + command);
    }
  }
  return rows;
}

export function buildSupplement(root, app, archive) {
  const game = path.resolve(root, 'en/gamedata');
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', env: { ...process.env, GIT_NO_LAZY_FETCH: '1' } }).trim();
  assert.equal(git('rev-parse', 'HEAD'), revision);
  assert.equal(git('status', '--porcelain', '--', 'en/gamedata/story', 'en/gamedata/excel'), '', 'Use the unmodified English archive');
  const table = name => read(path.join(game, 'excel', name + '_table.json'));
  const source = name => read(path.join(repo, 'source/data/story-' + name + '.json'));
  const { entries } = source('library');
  const { chapters } = source('chapters');
  const library = new Map(entries.map(entry => [entry.id, entry]));
  const { backgrounds, revision: artRevision } = read(new URL('./story-art-index.json', import.meta.url));
  const characters = read(new URL('./story-characters.json', import.meta.url)).paths;
  const pictures = new Set(backgrounds);
  // The six archived Luo scripts predate the current AVG tree. The app
  // resolves exactly these two CGs from the NPC archive's fixed revision.
  const miniPictures = new Set([...pictures, 'images/31_luo_i1.png', 'images/31_luo_i2.png']);
  // These expressions are absent from both portrait trees. Preserve each
  // original identifier in the slot and its motions. For this revision
  // the reader maps them to two static portraits from its NPC archive.
  const miniCharacters = [...characters];
  for (const [npc, faces] of [[598,10], [604,7]]) {
    for (let n = 1; n <= faces; n++) {
      const key = 'avg_npc_' + npc + '_1#' + n + '$1';
      if (!characterFile(key)) miniCharacters.push(key + '.png');
    }
  }
  const cue = storyCues(read(path.join(game, 'story/story_variables.json')));
  const meta = table('story_review_meta');
  const operators = table('character');
  const output = new Map();
  const script = key => {
    assert.match(key, /^(?:obt|activities)\/[a-z0-9_/-]+$/);
    return fs.readFileSync(path.join(game, 'story', key + '.txt'), 'utf8').replace(/^\uFEFF/, '').trim();
  };
  const line = (value, speaker) => {
    const text = app.cleanStoryText(value);
    const ink = app.speechText(value);
    return { text, kind: speaker ? 'dialogue' : 'narration', ...(speaker && { speaker }), ...(ink && { stageText: [ink] }) };
  };
  const plain = raw => raw.split(/\r?\n/).map(s => line(s)).filter(row => row.text);
  function episode(key, raw = script(key)) {
    if (!/^\[header\b/i.test(raw)) return plain(raw);
    // Keep the reviewed compiler's timing, choices, scene and portrait
    // pipeline. A new supplement supplies no music, sounds or film URLs.
    const visual = command => {
      const result = cue(command);
      return result && !/music|sound/i.test(result.kind) ? result : undefined;
    };
    const mini = key.startsWith('activities/act13mini/');
    const source = storySource(raw, key, mini ? miniPictures : pictures, mini ? miniCharacters : characters, visual);
    assert.ok(source, 'Empty or video-only script ' + key);
    return app.parseNativeStory(source.text, source.frames, source.cues);
  }
  function put(id, slot, key, lines, label) {
    const [index, code, name, tag] = slot;
    assert.ok(lines.length && lines.every(row => row.text?.trim()), 'No text in ' + key);
    const group = output.get(id) ?? { ...library.get(id), sections: [] };
    assert.equal(group.id, id);
    assert.ok(!group.sections.some(s => s.index === index), 'Duplicate bookmark ' + id + '/' + index);
    group.sections.push({ index, code, title: name || label, tag, path: key, lines });
    output.set(id, group);
  }

  const { equipDict } = table('uniequip');
  for (const { id, category } of entries) {
    if (category !== 'module') continue;
    const mod = equipDict[id];
    assert.equal(mod.uniEquipId, id);
    assert.deepEqual(chapters[id], [[0, '', mod.uniEquipName, '']]);
    // Bracketed text is part of module prose, never an AVG instruction.
    // Lumen's third module ends one italic span with the short close.
    put(id, chapters[id][0], id, plain(mod.uniEquipDesc.replace(/(<i>[^<>\r\n]*)<\/>/gi, '$1</i>')));
  }

  const rogue = table('roguelike_topic');
  const groups = [{ id: 'rogue_0', rows: ['Prologue', 'Dust of Dreams', 'Perplexed Traveler', 'Return to the Wilds']
    .map((storyName, i) => ({ storyName, storyTxt: 'activities/act12d6/level_act12d6_' + (i ? 'ending_' + i : 'entry') })) }];
  for (const id of ['rogue_1','rogue_2','rogue_3','rogue_4','rogue_5']) {
    groups.push(...legacyRogue(id, rogue.topics[id], rogue.details[id], meta,
      key => fs.existsSync(path.join(game, 'story', key + '.txt'))));
  }
  const opNames = Object.fromEntries(Object.entries(operators).map(([id, op]) => [id, op.name]));
  for (const { id, title, rows } of groups) {
    if (title) assert.equal(library.get(id).title, title);
    assert.equal(rows.length, chapters[id].length);
    for (const [i, row] of rows.entries()) {
      const key = normalize(row.storyTxt);
      const slot = chapters[id][i];
      assert.deepEqual(slot.slice(1), [row.storyCode || '', row.storyName, '']);
      const talk = key.startsWith('obt/rogue/month_chat_');
      const lines = talk ? chatLines(script(key), opNames, line) : episode(key);
      if (talk) assert.ok(lines.filter(row => row.speaker).length > 0);
      put(id, slot, key, lines);
    }
  }

  const sandbox = timoSandboxRows('sandbox_1', Object.keys(table('story')).filter(key => /^Obt\/SandboxPerm\/sandbox_1\/[^/]+$/.test(key)));
  assert.deepEqual(sandbox.map(row => row.storyName), chapters.sandbox_1.map(slot => slot[2]));
  for (const [n, row] of sandbox.entries()) put('sandbox_1', chapters.sandbox_1[n], row.storyTxt, episode(row.storyTxt));

  const single = (id, index, key, title) => {
    const slot = chapters[id].find(s => s[0] === index);
    assert.deepEqual(slot, [index, '', '', '']);
    put(id, slot, key, episode(key), title);
  };
  single('main_9', 0, 'obt/main/level_main_9_chapter_recap', 'Recap');
  single('act12side', 20, 'activities/act12side/level_act12side_tr01_end', 'DH-TR-1');
  for (const id of ['main_10','main_11','main_12','main_13']) {
    const blanks = chapters[id].filter(([, code, name]) => !code && !name);
    for (const [i, [index]] of blanks.entries()) {
      single(id, index, 'obt/record/' + id + '/text_' + id + '_note_' + (i + 1), 'Note ' + (i + 1));
    }
  }
  for (const id of ['act29side','act42side']) {
    const books = Object.values(meta.actArchiveData.components[id].challengeBook.stories);
    for (const { storyId } of books) {
      const book = meta.actArchiveResData.challengeBooks[storyId];
      const slots = chapters[id].filter(slot => slot[2] === book.storyName);
      assert.equal(slots.length, 1);
      const key = normalize(book.textId);
      put(id, slots[0], key, plain(script(key)));
    }
  }
  const activity = table('activity');
  const interviews = new Map();
  for (const witness of Object.values(activity.activity.TYPE_ACT29SIDE.act29side.investDataMap)) {
    const key = normalize(witness.storyId);
    assert.equal(interviews.get(key) ?? witness.investNpcName, witness.investNpcName);
    interviews.set(key, witness.investNpcName);
  }
  const conversations = chapters.act29side.filter(([, code, name]) => !code && !name);
  assert.equal(conversations.length, interviews.size);
  for (const [i, slot] of conversations.entries()) {
    const key = 'activities/act29side/chat_' + (i + 1);
    const witness = interviews.get(key);
    assert.ok(witness);
    put('act29side', slot, key, chatLines(script(key), { answer: witness }, line), witness);
  }

  // Follow catalogue labels within each task owner's number sequence.
  // Each branch's destination also has its own bookmark in the catalogue.
  const siracusa = activity.siracusaData;
  const speakers = {};
  for (const card of Object.values(siracusa.charCardMap)) {
    const head = card.avgChar.split('#')[0].replace(/^(?:avg|char)_(?:npc_)?/, 'npc_');
    speakers[head] = card.charCardName;
  }
  const item = Object.fromEntries(Object.entries(siracusa.itemCardInfoMap).map(([id, row]) => [id, row.cardName]));
  const tasks = new Set([...Object.values(siracusa.avgTaskMap).map(o => o.taskAvg),
    ...Object.values(siracusa.optionInfoMap).map(o => o.optionGoToScript)]
    .filter(Boolean).map(normalize).filter(key => !key.endsWith('/text_leave')));
  const used = new Set();
  for (const slot of chapters.act21side) {
    const match = /^([A-Za-z]+) (\d+)$/.exec(slot[2]);
    if (!match || !Object.hasOwn(siracusa.charCardMap, 'char_card_' + match[1])) continue;
    const prefix = 'activities/act21side/task/text_' + normalize(match[1]) + '_';
    const files = [...tasks].filter(key => key.startsWith(prefix)).sort((a, b) => a.localeCompare(b, 'en', { numeric:true }));
    const key = files[Number(match[2]) - 1];
    assert.ok(key && !used.has(key), 'Missing or repeated companion script ' + slot[2]);
    used.add(key);
    put('act21side', slot, key, chatLines(script(key), speakers, line, { item, options:siracusa.optionInfoMap, script, key }));
  }
  assert.deepEqual(used, tasks);

  // The projected index counts a repeated opening and its actual Intro
  // as separate addresses. The original positions must not be compacted.
  for (const id of ['act1lock','act6fun','act5fun','act4fun','act3fun','act17d7','act1vautochess']) {
    const prefix = 'activities/' + id + '/level_' + id + '_';
    for (const slot of chapters[id]) {
      const [index, , name] = slot;
      const ending = /^(?:Ending|Stage) (\d+)(?: \(after\))?$/.exec(name);
      if (name === 'Intro') put(id, slot, prefix + 'entry', episode(prefix + 'entry'));
      else if (ending) {
        const key = prefix + ending[1].padStart(2,'0') + '_end';
        put(id, slot, key, episode(key));
      } else if (id === 'act1lock' && name === 'Part ' + (index - 1)) {
        const key = prefix + 'st0' + (index - 1);
        put(id, slot, key, episode(key));
      } else if (id === 'act17d7' && name === 'Part ' + (index - 1)) {
        const key = 'activities/act17d7/act17d7_01' + (index === 2 ? 'a' : 'b');
        put(id, slot, key, popupLines(script(key), { emperor:'Emperor', mousek:'Rat King' }, line));
      } else throw Error('Unexpected extra ' + id + '/' + index);
    }
  }
  // Source-inferred CC matching. The short crisis_sys intro closes on
  // the CC title card. The separate event script includes system training.
  for (const [id, index, key] of [
    ['act5d1', 0, 'obt/rune/ui_rune_overall_cc'],
    ['act5d1', 1, 'activities/act5d1/ui_act5d1_cc'],
    ['legion', 0, 'obt/legion/system_legion_01'],
  ]) {
    put(id, chapters[id][index], key, episode(key));
  }
  const mini = table('story_review').act13mini.infoUnlockDatas;
  assert.equal(mini.length, miniBlobs.length);
  const events = { ...archived, act13mini: mini.map(({ storyName }, i) => [storyName, 'st0' + (i + 1), miniBlobs[i]]) };
  for (const [id, rows] of Object.entries(events)) {
    const [version, folder] = id === 'act13mini' ? [miniRevision, 'gamedata/en_US/story'] : [archiveRevision, 'en_US/gamedata/story'];
    assert.ok(!output.has(id));
    assert.deepEqual(chapters[id].map(slot => slot[2]), rows.map(row => row[0]));
    for (const [i, [, suffix, blob]] of rows.entries()) {
      const key = 'activities/' + id + '/level_' + id + '_' + suffix;
      if (id === 'act13mini') assert.equal(mini[i].storyTxt, key);
      assert.ok(!fs.existsSync(path.join(game, 'story', key + '.txt')), 'Use the primary source for ' + key);
      const file = path.resolve(archive, version, folder, key + '.txt');
      const raw = fs.readFileSync(file);
      assert.equal(execFileSync('git', ['hash-object', '--stdin'], { input: raw, encoding: 'utf8' }).trim(), blob, key);
      put(id, chapters[id][i], key, episode(key, raw.toString('utf8').replace(/^\uFEFF/, '').trim()));
    }
    output.get(id).archiveRevision = version;
  }
  return { version: 1, package: pack, revision, artRevision, entries: [...output.values()].map(group => ({
    ...group, sections: group.sections.sort((a, b) => a.index - b.index),
  })) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // The path is always the local app checkout in which this command runs.
  const load = name => import(pathToFileURL(path.resolve('lib/story', name + '.ts')));
  const app = { ...await load('nativeStory'), ...await load('storyText') };
  const result = buildSupplement(process.argv[2], app, process.argv[3]);
  fs.writeFileSync(path.join(repo, 'importer/story-catalogue-supplement.json'), JSON.stringify(result) + '\n');
  console.log('Wrote', result.entries.length, 'groups and', result.entries.flatMap(e => e.sections).length, 'additional English parts.');
}
