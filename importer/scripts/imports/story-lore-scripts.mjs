/** Only the text of the verified challenge books, Reclamation field
 * conversations and guide prompts. No gameplay action is replayed. */
import assert from 'node:assert/strict';
import { battleLines, transcript } from './story-battle.mjs';

const values = group => Object.values(group ?? {});
const pathKey = path => path.replaceAll('\\', '/').toLowerCase().replace(/\.txt$/, '');
const attr = (line, name) => new RegExp('\\b' + name + '="([^"]*)"', 'i').exec(line)?.[1];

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
      if (cmd === 'name') assert.ok(speaker);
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
  const scripts = source.scripts(paths);
  const variables = JSON.parse(source.read('story/story_variables.json'));
  const characters = source.table('character');
  const identify = head => {
    const key = head?.startsWith('$') ? variables[head.slice(1)] : head;
    return key ? characters[key]?.name : undefined;
  };
  const groups = {}, seen = new Map(), empty = [], unbound = [];
  for (const [key, raw] of scripts) {
    const field = key.includes('/battleavg/');
    const lines = field ? fieldTranscript(raw, clean) : transcript(raw, identify)
      .map(row => row.speaker ? { speaker:row.speaker, text:clean(row.text) } : { text:clean(row.text) });
    const name = key.split('/').at(-1);
    if (!lines.length) { empty.push(name); continue; }
    const { named, title } = titleOf(lines);
    const kind = !field ? 'guide' : !bound.has(key) ? 'other' : named ? 'dialogue' : 'message';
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
  assert.deepEqual(empty.sort(), id === 'sandbox_1' ? [] : [
    'dialog_sandbox2_11_b','dialog_sandbox2_11_c','dialog_sandbox_2_main1_6_op',
    'dialog_sandbox_2_main2_7_op','dialog_sandbox_2_main3_7_op','dialog_sandbox_2_main4_7_op',
  ]);
  assert.deepEqual(unbound, id === 'sandbox_1' ? [] : ['dialog_sandbox2_11_a']);
  return groups;
}
