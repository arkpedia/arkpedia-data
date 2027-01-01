/** Only the text of the verified challenge books, Reclamation field
 * conversations and guide prompts. No gameplay action is replayed. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { battleLines, levelScripts, transcript } from './story-battle.mjs';

const values = group => Object.values(group ?? {});
const pathKey = path => path.replaceAll('\\', '/').toLowerCase().replace(/\.txt$/, '');
const attr = (line, name) => new RegExp('\\b' + name + '="([^"]*)"', 'i').exec(line)?.[1];

export function strategyLinks(source) {
  const stages = source.table('roguelike_topic').details.rogue_1.stages;
  const stories = source.table('story');
  const story = key => {
    const record = values(stories).find(row => pathKey(row.id) === key);
    assert.ok(record && !record.disabled && record.trigger.type === 'CUSTOM_OPERATION');
    assert.ok(source.index.has('story/' + key + '.txt'));
    return key;
  };
  const bosses = ['ro1_b_6','ro1_b_7','ro1_b_8','ro1_b_9'].map(id => {
    const level = pathKey(stages[id].levelId);
    const json = JSON.parse(source.read('levels/' + level + '.json'));
    const keys = levelScripts(json, key => source.index.has('story/' + key + '.txt'));
    assert.equal(keys.length, 1);
    return { id, level, key:story(keys[0]) };
  });
  return { bosses, guide:story('obt/roguelike/ro4/tutorial_rogue4_d-tr') };
}

// Match each exact avatar key to an adjacent named Character turn in the
// same edition of the four IS2 endings.
export function strategyTranscripts(source, topics, themes, links) {
  const variables = JSON.parse(source.read('story/story_variables.json'));
  assert.deepEqual([variables.avatar_cshost, variables.avatar_cswrtr, variables.avatar_csphtm],
    ['npc_291','npc_292','npc_293']);
  const labels = new Map();
  const endings = [1,2,3,4].map(index => 'obt/roguelike/ro1/level_rogue1_ending_' + index);
  for (const text of source.scripts(endings).values()) {
    const lines = battleLines(text);
    for (const [index, line] of lines.entries()) {
      const key = /^\[character\(name="avg_(npc_29[123])(?:_|#|")/i.exec(line)?.[1];
      const name = /^\[name="([^"]+)"/i.exec(lines[index+1])?.[1];
      if (!key || !name) continue;
      if (labels.has(key)) assert.equal(labels.get(key), name, 'Ambiguous IS2 speaker ' + key);
      labels.set(key, name);
    }
  }
  assert.equal(labels.size, 3);
  const scripts = source.scripts([...links.bosses.map(link => link.key), links.guide]);
  for (const { id, key, level } of links.bosses) {
    assert.equal(pathKey(topics.rogue_1.stages[id].levelId), level);
    const boss = themes.rogue_1.groups.boss.find(row => row.id === id);
    boss.lines = transcript(scripts.get(key), head => labels.get(variables[head.slice(1)]));
    assert.ok(boss.lines.length && boss.lines.every(line => line.speaker));
  }
  const nymph = source.table('character').char_4146_nymph.name;
  const guide = transcript(scripts.get(links.guide), head => {
    assert.equal(variables[head.slice(1)], 'char_4146_nymph');
    return nymph;
  });
  assert.equal(guide.length, 12);
  themes.rogue_4.groups.guide = [{ id:links.guide.split('/').at(-1),
    title:topics.rogue_4.nodeTypeData.DUEL.name, lines:guide }];
}

export function challengeBooks(source, topic, clean) {
  const { actArchiveData, actArchiveResData } = source.table('story_review_meta');
  const ids = values(actArchiveData.components.rogue_3.challengeBook.stories).sort((a,b) => a.sortId - b.sortId);
  const chapters = ids.map(({ storyId }, index) => {
    const book = actArchiveResData.challengeBooks[storyId];
    const challenge = values(topic.challenges).filter(row => row.challengeStoryId === storyId);
    assert.equal(challenge.length, 1);
    assert.equal(challenge[0].sortId, ids[index].sortId);
    assert.equal(book.storyId, storyId);
    const key = pathKey(book.textId);
    assert.match(key, /^obt\/rogue\/rogue_3\/challenge\/[\w-]+$/);
    return { id:storyId, key, title:clean(book.titleName), text:clean(book.storyName) };
  });
  assert.equal(new Set(chapters.map(chapter => chapter.key)).size, 13);
  const texts = source.scripts(chapters.map(chapter => chapter.key));
  return chapters.map(({ key, ...chapter }) => {
    const detail = clean(texts.get(key));
    assert.ok(chapter.title && chapter.text && detail && !/^\[(?:header|name|dialog)\b/im.test(detail));
    return { ...chapter, detail };
  });
}

// Find the source of a binding independently of the script's filename.
// Only compare paths. The game can revisit NPCs or play an optional prompt
// from more than one level, so none of this is a story timeline.
export function levelBindings(source) {
  const paths = new Set();
  function bind(path) {
    const key = pathKey(path);
    if (!/^obt\/sandboxperm\/sandbox_[12]\/(?:battleavg|traininglevel)\//.test(key)) return;
    assert.ok(source.index.has('story/' + key + '.txt'), 'Unresolved level script ' + key);
    paths.add(key);
  }
  for (const file of source.index.keys()) {
    if (!/^levels\/obt\/sandbox\/sandbox_[12]\/[^/]+\.json$/.test(file)) continue;
    const level = JSON.parse(source.read(file));
    for (const token of values(level.predefines?.tokenInsts)) {
      for (const field of values(token.overrideSkillBlackboard)) {
        if (field.key === 'dialogue_config_signal_key' && field.valueStr) bind(field.valueStr);
      }
    }
    for (const wave of values(level.waves)) for (const fragment of values(wave.fragments)) {
      for (const action of values(fragment.actions)) {
        if (['DIALOG', 'STORY'].includes(action.actionType) && action.key) bind(action.key);
      }
    }
  }
  const skill = source.table('skill').sktok_xb2dor_1;
  for (const level of values(skill.levels)) for (const field of values(level.blackboard)) {
    if (field.key === 'dialogue_config_signal_key' && field.valueStr) bind(field.valueStr);
  }
  return paths;
}

export function fieldBindings(theme, levels) {
  const paths = new Set(levels);
  const actors = new Set(values(theme.npcData).flatMap(npc => values(npc.dialogIds)));
  for (const row of values(theme.dialogData)) {
    assert.ok(actors.has(row.dialogId), 'Unassigned NPC conversation ' + row.dialogId);
    paths.add(pathKey(row.avgId));
  }
  for (const row of values(theme.avgPostTaskData)) {
    assert.ok(Object.hasOwn(theme.taskData, row.taskId), 'Unknown task ' + row.taskId);
    paths.add(pathKey(row.avgId));
  }
  return paths;
}

// Field decisions use numbered option/value pairs. A later predicate
// selects a particular response, including nested replies. Unlike a combat
// transcript these paths can be mutually exclusive. Keep each branch, and
// mark item/quest gates without simulating inventory or unlocking anything.
export function fieldTranscript(raw, clean) {
  const lines = [];
  let active = lines;
  const pending = new Map();
  for (const line of battleLines(raw)) {
    if (!line || line.startsWith('//')) continue;
    const tag = /^\[(\w+)[^\]]*\]\s*(.*)$/.exec(line);
    const cmd = tag?.[1].toLowerCase() ?? 'plain';
    if (cmd === 'header' || cmd === 'executeactionarray') continue;
    if (cmd === 'decision') {
      const choices = [];
      for (const [, , text, key] of line.matchAll(/\boption(\d+)="([^"]+)",\s*value\1="([^"]+)"/gi)) {
        assert.ok(!pending.has(key) && clean(text), 'Ambiguous reply ' + key);
        const choice = { label:clean(text), lines:[] };
        pending.set(key, choice);
        choices.push(choice);
      }
      assert.ok(active && choices.length && choices.length === line.match(/\boption\d+=/gi)?.length &&
        choices.length === line.match(/\bvalue\d+=/gi)?.length, 'Invalid field options');
      active.push({ choices });
      active = undefined;
    } else if (cmd === 'predicate') {
      const key = attr(line, 'references');
      const option = pending.get(key);
      assert.ok(option, 'Unmatched reply ' + key);
      pending.delete(key);
      if (attr(line, 'visibleCondition') || attr(line, 'selectableCondition')) option.conditional = true;
      active = option.lines;
    } else if (cmd === 'end') {
      active = undefined;
    } else {
      const text = clean(tag?.[2] ?? line);
      if (!text) continue;
      assert.ok(active && ['plain','name','isavatarright','dialog'].includes(cmd), 'Unmapped field text ' + cmd);
      const speaker = cmd === 'name' ? clean(attr(line, 'name')) : undefined;
      // An explicit empty name in Fire Within the Sand is narration.
      if (cmd === 'name') assert.notEqual(attr(line, 'name'), undefined);
      active.push(speaker ? { speaker, text } : { text });
    }
  }
  assert.equal(pending.size, 0, 'An option lost its response');
  return lines;
}

function titleOf(lines) {
  const cast = new Set();
  let first;
  function collect(rows) {
    for (const row of rows) {
      if (row.speaker) cast.add(row.speaker);
      if (!first && row.text) first = row.text;
      for (const option of row.choices ?? []) collect(option.lines);
    }
  }
  collect(lines);
  const title = [...cast].slice(0, 2).join(' · ') || first;
  assert.ok(title);
  return { named:!!cast.size, title:title.length > 96 ? [...title].slice(0, 95).join('') + '…' : title };
}

export function reclamationScripts(source, id, theme, levels, clean) {
  const bound = fieldBindings(theme, levels);
  const paths = [...source.index.keys()].filter(file => file.startsWith('story/') && file.endsWith('.txt'))
    .map(file => file.slice(6,-4)).filter(key => !key.endsWith('_dummy') &&
      (key.startsWith('obt/guide/sandbox_perm/' + id + '/') ||
       key.startsWith('obt/sandboxperm/' + id + '/') &&
       (/\/(?:battleavg|traininglevel|uiavg)\//.test(key) || key.endsWith('/sandbox_1_challenge_mode_guide'))));
  // Use natural archive sorting (1, 2, 10) for filenames only. This
  // display order carries no implication about progression or triggers.
  paths.sort(new Intl.Collator('en', { numeric:true }).compare);
  return scriptRows(source, id, source.scripts(paths), bound, clean);
}

function scriptRows(source, id, scripts, bound, clean, units = {}) {
  const variables = JSON.parse(source.read('story/story_variables.json'));
  const characters = source.table('character');
  const identify = head => {
    const key = head?.startsWith('$') ? variables[head.slice(1)] : head;
    return key ? characters[key]?.name ?? units[key]?.name : undefined;
  };
  const groups = {}, seen = new Map(), empty = [], unbound = [];
  for (const [key, raw] of scripts) {
    const field = key.includes('/battleavg/');
    const lines = field ? fieldTranscript(raw, clean) : transcript(raw, identify)
      .map(row => row.speaker ? { speaker:row.speaker, text:clean(row.text) } : { text:clean(row.text) });
    const name = key.split('/').at(-1);
    if (!lines.length) { empty.push(name); continue; }
    const { named, title } = titleOf(lines);
    if (name === 'dialog_sandbox_0_default') {
      // Every fallback interaction in RA1 points to this one placeholder.
      assert.equal(lines.length, 1);
      continue;
    }
    const kind = !field ? 'guide' : bound && !bound.has(key) ? 'other' : named ? 'dialogue' : 'message';
    if (kind === 'other') unbound.push(name);
    const signature = JSON.stringify([kind, lines]);
    const duplicate = seen.get(signature);
    if (duplicate) {
      (duplicate.aliases ??= []).push(name);
      continue;
    }
    const row = { id:name, title, lines };
    seen.set(signature, row);
    (groups[kind] ??= []).push(row);
  }
  assert.deepEqual(empty.sort(), id !== 'sandbox_2' ? [] : [
    'dialog_sandbox2_11_b','dialog_sandbox2_11_c','dialog_sandbox_2_main1_6_op',
    'dialog_sandbox_2_main2_7_op','dialog_sandbox_2_main3_7_op','dialog_sandbox_2_main4_7_op',
  ]);
  assert.deepEqual(unbound, id !== 'sandbox_2' ? [] : ['dialog_sandbox2_11_a']);
  return groups;
}

const original = {
  en_US:'04bfca5f017d591650fb08b02e739238f975fbeb3fc06e2a72df6944725ece58',
  ja_JP:'88fb10f7e0ca99517a0823c7dd3ad96ef9fe0c5294e7e36c0172c305dd9f6b7c',
  ko_KR:'ed65c19087baae8958b876cb270c717e1d4c33a9b937d77286ff065ad7df3cde',
  zh_CN:'251623d7fec1e496ebe3f1c11ade2b9bb0e77409aae9070b400faa5e676247da',
  zh_TW:'27ad217a1a987ecc67b59a536f9c0c739e770a8890741b04a09458d529efec4b',
};

export function originalScripts(source, home, language, theme, clean) {
  const root = path.join(home, language, 'gamedata/story/activities/act1sandbox');
  const scripts = new Map();
  const digest = createHash('sha256');
  for (const [directory, count] of [['battleavg',73],['training',8],['guide',9]]) {
    const files = fs.readdirSync(path.join(root, directory)).filter(file => file.endsWith('.txt')).sort();
    assert.equal(files.length, count);
    for (const name of files) {
      const key = directory + '/' + name;
      const bytes = fs.readFileSync(path.join(root, key));
      digest.update(key + '\0').update(bytes).update('\0');
      scripts.set('act1sandbox/' + key.slice(0,-4), bytes.toString('utf8'));
    }
  }
  assert.equal(digest.digest('hex'), original[language], 'Wrong Fire Within the Sand scripts for ' + language);
  return scriptRows(source, 'act1sandbox', scripts, undefined, clean, theme.unitData);
}

// The Timo chapter menu determines which source group belongs between two
// numbered scenes. Keep the game's dialogData order within each RA2 group.
// For example cook_tuye occurs before cook_3_react and main1_3_op precedes
// main1_3_ed. Sorting those by their names would break the conversations.
export function desertRoutes(theme, groups) {
  const menu = [
    ['main1','mainline1a',1,7], ['main2','mainline2a',3,5], ['main3','mainline3a',5,5],
    ['miner','sideline_miner',7,2], ['xbele','sideline_xbele',7,3],
    ['clking','sideline_clking',7,2], ['cook','sideline_cook',7,9],
  ];
  const pool = new Set(groups.dialogue.map(row => row.id));
  return menu.map(([name, line, after, count]) => {
    const parts = values(theme.dialogData).filter(row => row.dialogId.startsWith('dialog_sandbox_1_' + name + '_'))
      .map(row => pathKey(row.avgId).split('/').at(-1));
    assert.equal(parts.length, count);
    assert.ok(parts.every(key => pool.delete(key)));
    const title = theme.questLineData[line].questLineTitle;
    const id = parts[0].slice('dialog_sandbox_1_'.length).replaceAll('_','-');
    return { id, title, after, parts };
  });
}

// The retired activity has no dialogData. Keep its market interactions
// separate and expose the named event groups in source-ID order only.
// "appear" and "click" are separate scripts, as are the A/B variants.
export function originalRoutes(groups) {
  const natural = new Intl.Collator('en', { numeric:true });
  const lists = [['main',0,27],['mantic',4,7],['trademan',4,4]];
  return lists.map(([name,after,count]) => {
    const prefix = 'dialog_sandbox_0_' + name + '_';
    const parts = groups.dialogue.map(row => row.id).filter(id => id.startsWith(prefix) && !id.includes('_market_'))
      .sort(natural.compare);
    assert.equal(parts.length, count);
    assert.equal(parts[0], prefix + '1_click');
    const first = groups.dialogue.find(row => row.id === parts[0]);
    const title = name === 'main' ? 'Main quest' : first.lines[0].speaker;
    assert.ok(title);
    return { id:name + '-1-click', title, after, parts };
  });
}
