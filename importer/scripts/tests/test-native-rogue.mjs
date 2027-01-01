import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { putNative } from '../lib/story-reader-catalogue.mjs';
import { importNativeRogue } from '../lib/native-rogue.mjs';

const fresh = () => ({ entries: [{ id: 'rogue_5', category: 'rogue' }, { id: 'sandbox', category: 'sandbox' }], chapters: {} });
const table = {
  topics: { rogue_6: { name: 'The Black Flow of the Drowning Seekers', startTime: 1 } },
  details: { rogue_6: {
    monthSquad: {
      month_team_1: { teamName: 'Fearless', chatId: 'chat1', startTime: 0 },
      month_team_2: { startTime: 10 },
    },
    archiveComp: {
      endbook: { endbook: { first: {
        title: 'Reboot', avgId: 'Obt/Roguelike/RO6/level_rogue6_ending_1',
        clientEndbookItemDatas: [{ endbookName: 'A Glowing Sapling', textId: 'Obt/Rogue/rogue_6/Endbook/endbook_rogue_6_1_1' }],
      } } },
      chat: { chat: { chat1: { chatItemList: [1,3,5].map((floor, i) => ({ floor, chatStoryId: 'Obt/Rogue/rogue_6/MonthRecord/month_record_rogue_6_1_' + (i + 1) })) } } },
    },
  } },
};
const read = row => ({ path: row.storyTxt, title: row.storyName, code: '', tag: '' });

test('IS7 keeps paired script paths and native indices, with one group per released monthly squad', () => {
  const library = fresh();
  const output = importNativeRogue(library, table, read, 2000);
  assert.deepEqual(library.entries.map(e => e.id), ['rogue_5', 'rogue_6', 'rogue_6_month_team_1', 'sandbox']);
  assert.equal(library.entries[2].title, table.topics.rogue_6.name + ' · M1 - Fearless');
  assert.deepEqual(output.get('rogue_6').sections.map(s => s.path), [
    'obt/roguelike/ro6/level_rogue6_entry', 'obt/roguelike/ro6/level_rogue6_ending_1', 'obt/rogue/rogue_6/endbook/endbook_rogue_6_1_1',
  ]);
  assert.deepEqual(library.chapters.rogue_6, [[0,'','Prologue',''],[1,'','Reboot',''],[2,'','Reboot - A Glowing Sapling','']]);
  assert.deepEqual(library.chapters.rogue_6_month_team_1.map(row => row[2]), ['Floor 1','Floor 3','Floor 5']);
  const previous = structuredClone(library);
  importNativeRogue(library, table, read, 2000);
  assert.deepEqual(library, previous);
  const refresh = fresh();
  refresh.entries.splice(1, 0, { id: 'rogue_6', category: 'rogue' });
  for (const entry of previous.entries.filter(e => e.from === 'tables')) putNative(refresh, entry, previous.chapters[entry.id]);
  assert.deepEqual(refresh, previous);
});

test('incomplete updates fail before the reader writes out a partial story', () => {
  assert.throws(() => importNativeRogue(fresh(), table, row => row.storyName === 'Prologue' ? undefined : read(row), 2000), /Missing English/);
  const library = fresh();
  importNativeRogue(library, table, read, 2000);
  const partial = structuredClone(table);
  partial.details.rogue_6.archiveComp.chat.chat.chat1.chatItemList.pop();
  assert.throws(() => importNativeRogue(library, partial, read, 2000), /Missing IS sections/);
});

test('the shipped story groups point to all available native episodes in English archive order', () => {
  const json = file => JSON.parse(fs.readFileSync('data/' + file + '.json', 'utf8'));
  const { entries } = json('story-reader-library');
  const { chapters } = json('story-reader-chapters');
  const { ids } = json('story-reader/index');
  for (const id of ['rogue_6', 'rogue_6_month_team_1']) {
    assert.equal(ids.filter(key => key === id).length, 1);
    assert.deepEqual(entries.filter(e => e.id === id).map(e => e.url), ['/story/read?chapter=' + id]);
    const { sections } = json('story-reader/' + id);
    assert.deepEqual(chapters[id], sections.map((s, i) => [i, s.code, s.title, s.tag]));
    assert.ok(sections.every(s => s.text.trim()));
  }
  assert.deepEqual([0,1,5,9,12].map(i => chapters.rogue_6[i][2]), ['Prologue','Reboot','Reshape','Reconcile','Reconcile - The Greatest Manor']);
  assert.deepEqual(chapters.rogue_6_month_team_1.map(row => row[2]), ['Floor 1','Floor 3','Floor 5']);
});

test('the IS7 opening keeps the agent in dialogue and both silent appearances on the existing sound timeline', () => {
  const [opening] = JSON.parse(fs.readFileSync('data/story-reader/rogue_6.json', 'utf8')).sections;
  const text = opening.text.split('\n');
  const row = text.findIndex(line => line.endsWith('...Hm?'));
  assert.ok(row > 0);
  // Older snapshots attach these cues directly to the next spoken line.
  // The importer now retains each wait in the source text for the app's
  // dialogue clock. Neither format inserts a new spoken line.
  const waits = [1,1.5,1.5,2.5,2.5].map(time => '[Delay(time=' + time + ')]');
  const timed = text[row - 1].startsWith('[Delay(');
  const agent = row - 1 - (timed ? waits.length : 0);
  assert.ok(text[agent].startsWith('[name="Maylander Agent"]'));
  if (timed) assert.deepEqual(text.slice(agent + 1, row), waits);
  assert.equal(opening.frames[agent].m, 'avg_npc_2046_1$1.png');
  assert.ok(opening.frames[row].m.startsWith('avg_npc_1663_1/'));
  const cues = text.slice(agent + 1, row + 1).flatMap((_, i) => opening.cues[agent + 1 + i] ?? []);
  const appearances = cues.filter(cue => cue.kind === 'tableau' || cue.key === 'd_gen_soldiersrun');
  assert.deepEqual(appearances.map(cue => [cue.kind, cue.at]), [
    ['tableau',1], ['sound',4], ['tableau',4], ['sound',6.5],
  ]);
  assert.deepEqual(cues.filter(cue => cue.kind === 'tableau'), [
    { kind:'tableau', at:1, duration:1.5, m:'avg_4229_aphris_1/avg_4229_aphris_1#9$1.png' },
    { kind:'tableau', at:4, duration:2.5, l:'avg_npc_1271_1$1.png', r:'avg_npc_1272_1$1.png' },
  ]);
  assert.deepEqual(cues.filter(cue => cue.key === 'd_gen_soldiersrun').map(cue => cue.at), [4, 6.5]);
});

test('a later Global season and monthly groups appear only upon release', () => {
  const library = fresh();
  const expanded = structuredClone(table);
  expanded.topics.rogue_7 = { name: 'Next', startTime: 3 };
  expanded.details.rogue_7 = JSON.parse(JSON.stringify(table.details.rogue_6).replaceAll('rogue_6','rogue_7').replaceAll('rogue6','rogue7').replaceAll('RO6','RO7'));
  assert.ok(!importNativeRogue(library, expanded, read, 2000).has('rogue_7'));
  const output = importNativeRogue(library, expanded, read, 3000);
  assert.ok(output.has('rogue_7_month_team_1'));
  assert.equal(output.get('rogue_7').sections[0].path, 'obt/roguelike/ro7/level_rogue7_entry');
  assert.equal(output.has('rogue_7_month_team_2'), false);
});
