import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { cleanLore, reclamation, strategies } from '../imports/story-lore.mjs';
import { fieldBindings, fieldTranscript } from '../imports/story-lore-scripts.mjs';

const read = language => JSON.parse(fs.readFileSync(new URL('../../story-lore/' + language + '.json', import.meta.url)));
const english = read('en');
const entries = groups => Object.entries(groups).flatMap(([kind, rows]) => rows.map(row => ({ ...row, kind })));

test('literal game terms, line breaks and prose survive the markup pass', () => {
  assert.equal(cleanLore('<@ro2.get>Open</> <Roadblocks>\\n<color=#aa0247>Stop</color>.'), 'Open <Roadblocks>\nStop.');
  assert.equal(cleanLore('  '), undefined);
});

test('similar suffixes and NEXT flags are never evidence of an event association or ending', () => {
  const scene = { id:'scene_x_enter', title:'The room', description:'First scene' };
  const choice = { id:'choice_x_1', title:'Look', nextSceneId:'scene_x_1' };
  const outcome = { id:'scene_x_1', title:'The room', description:'Second scene' };
  const input = { choiceScenes:{ scene_x_enter:scene, scene_x_1:outcome }, choices:{ choice_x_1:choice } };
  assert.equal(strategies(input).scene[0].choices, undefined);
  assert.equal(strategies(input).choice[0].next, outcome.id);
  assert.throws(() => strategies({ ...input, choiceScenes:{ scene_x_enter:scene } }), /Missing outcome/);
  const ra = reclamation({ eventSceneData:{ s:{ eventSceneId:'scene_x_enter', title:'Gate', choiceIds:['choice_x_1'] } },
    eventChoiceData:{ c:{ choiceId:'choice_x_1', type:'NEXT', title:'Enter' } } }, {}, 'sandbox_1');
  assert.deepEqual(ra.scene[0].choices, ['choice_x_1']);
  assert.equal(ra.choice[0].next, undefined);
  assert.throws(() => reclamation({ eventSceneDatas:{ s:{
    choiceSceneId:'scene_x_enter', title:'Gate', choices:['choice_x_1'],
  } } }, {}, 'sandbox_0'), /Missing choice/);
});

test('historical IS and RA originals remain distinct from identical Simplified Chinese fallbacks', () => {
  assert.equal(english.themes.rogue_0.source, '1be695b5f0b768dc2db6702fa6d0c9d8438ed601');
  assert.equal(english.themes.act1sandbox.source, '0d714c5426d7f3d947607122eab688fa72d5f4eb');
  assert.equal(english.themes.rogue_0.groups.scene[0].title, 'Camp');
  assert.equal(english.themes.act1sandbox.groups.scene[0].title, 'Difference Between Trees');
  assert.equal(read('cn').themes.rogue_0.source, english.revision);
  const tw = read('tw');
  for (const id of ['rogue_0','rogue_6','act1sandbox']) assert.equal(tw.themes[id], undefined);
  assert.equal(Object.keys(english.themes.sandbox_2.groups)[0], 'item');
  assert.equal(english.themes.sandbox_2.groups.item.length, 381);
});

test('empty boss and blank scene and choice are excluded, unique records and authored links are retained', () => {
  const groups = english.themes.rogue_4.groups;
  assert.ok(!groups.scene.some(row => row.id === 'scene_ro4_end3_enter'));
  assert.ok(!groups.choice.some(row => row.id === 'choice_ro4_end3_1'));
  assert.ok(!groups.boss.some(row => row.id === 'ro4_b_9'));
  let related = 0, assigned = 0, events = 0;
  for (const [id, { groups }] of Object.entries(english.themes)) for (const scene of groups.scene ?? []) {
    if (id.startsWith('rogue_')) {
      if (scene.choices) events++;
      related += scene.choices?.length ?? 0;
    } else assigned += scene.choices?.length ?? 0;
  }
  assert.deepEqual([related, assigned, events], [149,523,65]);
  const phantom = english.themes.rogue_1.groups;
  const scene = phantom.scene.find(row => row.id === 'scene_ent3_enter');
  assert.ok(scene.choices.includes('choice_ent3_1'));
  assert.equal(phantom.choice.find(row => row.id === 'choice_ent3_1').next, 'scene_ent3_1');
});

test('field replies attach to explicit references, with conditional and nested replies kept distinct', () => {
  const raw = [
    '[name="???"]Hello.',
    '[decision(option1="Ask", value1="1.1", option2="Leave", value2="1.2")]',
    '[predicate(references="1.1", visibleCondition="c0")]',
    '[decision(option1="Why?", value1="v11_0")]',
    '[predicate(references="v11_0", selectableCondition="c1")]',
    '[dialog]A rustle.',
    '[end]',
    '[predicate(references="1.2")]',
    '[isAvatarRight="TRUE"]Later.',
    '[end]',
  ].join('\n');
  const rows = fieldTranscript(raw, cleanLore);
  assert.deepEqual(rows[0], { speaker:'???', text:'Hello.' });
  const [ask, leave] = rows[1].choices;
  assert.ok(ask.conditional && ask.lines[0].choices[0].conditional);
  assert.deepEqual(ask.lines[0].choices[0].lines, [{ text:'A rustle.' }]);
  assert.deepEqual(leave, { label:'Leave', lines:[{ text:'Later.' }] });
  assert.throws(() => fieldTranscript(raw.replace('references="1.2"', 'references="1.3"'), cleanLore), /Unmatched reply/);
  assert.throws(() => fieldTranscript(raw.split('[predicate')[0], cleanLore), /lost its response/);
  assert.throws(() => fieldTranscript('[unknown]A visible line', cleanLore), /Unmapped/);
  assert.throws(() => fieldBindings({ dialogData:[{ dialogId:'test' }] }, []), /Unassigned NPC/);
});

test('the 13 IS4 challenge books follow the archive sort IDs, not lexicographic filenames', () => {
  const rows = english.themes.rogue_3.groups.challenge;
  assert.deepEqual(rows.map(row => row.id), Array.from({ length:13 }, (_,index) =>
    'rogue_3_challenge_story_' + String(index + 1).padStart(2,'0')));
  assert.equal(rows[0].text, 'Failed Expedition Record');
  assert.match(rows[0].detail, /Rhine Lab Scientific Investigation Section/);
  assert.equal(rows.at(-1).text, 'Vision of Endings');
});

for (const [language, themes, count, targets] of [
  ['en',10,11150,2909], ['jp',10,11148,2909], ['kr',10,11150,2909],
  ['cn',10,11216,2928], ['tw',7,9284,2525],
]) test(language + ' has independently sourced text and complete in-theme references', () => {
  const data = read(language);
  assert.equal(data.version, 1);
  assert.equal(data.language, language);
  assert.equal(data.revision, '40b8daff438a09f3b560b807a8b1c69f16545fda');
  assert.equal(Object.keys(data.themes).length, themes);
  let total = 0, next = 0;
  for (const [id, theme] of Object.entries(data.themes)) {
    const rows = entries(theme.groups);
    const lookup = new Map(rows.map(row => [row.kind + '/' + row.id, row]));
    assert.equal(lookup.size, rows.length);
    for (const row of rows) for (const alias of row.aliases ?? []) {
      assert.ok(!lookup.has(row.kind + '/' + alias));
      lookup.set(row.kind + '/' + alias, row);
    }
    for (const row of entries(english.themes[id].groups)) {
      const current = lookup.get(row.kind + '/' + row.id);
      assert.ok(current);
      assert.equal(current.next, row.next);
      assert.deepEqual(current.choices, row.choices);
    }
    for (const row of rows) {
      total++;
      assert.ok(row.title.trim());
      assert.doesNotMatch([row.title, row.text, row.detail].join(' '), /<@|<\/>|<color|<\/color>|\\n/i);
      if (row.lines) assert.doesNotMatch(JSON.stringify(row.lines), /<@|<\/>|<color|<\/color>|\{nickname\}|\[name=/i);
      if (row.choices) for (const choice of row.choices) assert.ok(lookup.has('choice/' + choice));
      if (row.next) {
        assert.equal(row.kind, 'choice');
        assert.ok(lookup.has('scene/' + row.next));
        next++;
      }
    }
  }
  assert.deepEqual([total, next], [count,targets]);
  const first = data.themes.sandbox_1.groups;
  const second = data.themes.sandbox_2.groups;
  assert.equal(data.themes.sandbox_2.metadata, ['cn','tw'].includes(language) ? undefined :
    '57c5d4b7459e0ea015fe3a106a3a89fdbda7d98b');
  assert.deepEqual(['scene','choice','route','quest','stage','item'].map(k => second[k].length), [36,108,8,37,29,381]);
  assert.deepEqual(second.other.map(row => row.id), ['dialog_sandbox2_11_a']);
  assert.equal(second.other[0].lines.length, 2);
  const scripts = [...entries(first), ...entries(second)].filter(row => row.lines);
  const keys = scripts.flatMap(row => [row.id, ...(row.aliases ?? [])]);
  assert.equal(keys.length, 180 + 53);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(scripts.length, language === 'jp' ? 227 : 229);
  assert.equal(new Set(scripts.map(row => JSON.stringify(row.lines))).size, scripts.length);
  const counts = [0,0,0,0];
  function countLines(lines, weight) {
    for (const line of lines) {
      if (line.speaker) counts[0] += weight;
      if (line.text && !line.speaker) counts[1] += weight;
      if (line.choices) counts[2] += weight;
      for (const option of line.choices ?? []) {
        counts[3] += weight;
        countLines(option.lines, weight);
      }
    }
  }
  for (const row of scripts) if (row.kind !== 'guide') countLines(row.lines, 1 + (row.aliases?.length ?? 0));
  assert.deepEqual(counts, [1066,148,206,313]);
});
