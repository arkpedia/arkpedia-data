import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { buildWritings, transcript } from '../imports/story-writings.mjs';
import { actionLinks, precedingStage } from '../imports/story-writings-events.mjs';

const input = name => JSON.parse(fs.readFileSync(new URL('../../' + name + '.json', import.meta.url)));
const english = input('story-writings/en').chapters;
const rows = chapters => Object.values(chapters).flatMap(groups => Object.values(groups).flat());
const structure = chapters => Object.fromEntries(Object.entries(chapters).map(([id, groups]) =>
  [id, Object.fromEntries(Object.entries(groups).map(([key, values]) =>
    [key, values.map(row => [row.id, row.after, row.options?.map(option => option.id),
      row.links?.map(link => [link.part, link.path])])]))]));

test('five matching archives preserve exact identities, stage hints and optional outcomes', () => {
  for (const lang of ['en', 'jp', 'kr', 'cn', 'tw']) {
    const { language, chapters } = input('story-writings/' + lang);
    assert.equal(language, lang);
    assert.equal(Object.keys(chapters).length, 8);
    const all = rows(chapters);
    assert.equal(all.length, 757);
    assert.equal(all.filter(row => row.after).length, 292);
    assert.equal(all.flatMap(row => row.options ?? []).length, 156);
    assert(all.every(row => row.text?.trim() && row.options?.every(o => o.text?.trim() && o.title?.trim()) !== false));
    assert.deepEqual(structure(chapters), structure(english));
    assert.doesNotMatch(JSON.stringify(chapters), /https?:|\.mp3|\.(?:ogg|webp|png)|\{@nickname\}/i);
  }
});

test('the SN archive uses its own display order and the source connection to Old Well', () => {
  const { logs, landmarks, encounters, notices } = english.act17side;
  assert.equal(logs.length, 172);
  assert.equal(landmarks.length, 26);
  assert.equal(encounters.length, 153);
  assert.equal(notices.length, 23);
  assert.equal(logs[0].after, undefined);
  assert.equal(logs[1].title, 'Old Well');
  assert.equal(logs[1].after, 'SN-ST-1');
  assert.deepEqual(logs.slice(4, 7).map(row => row.id), ['act17side_log_6', 'act17side_log_8', 'act17side_log_5']);
  const after = precedingStage([
    { nodeId: 'start', focusNodeId: 'next' }, { nodeId: 'next', focusNodeId: 'end' },
    { nodeId: 'unknown', focusNodeId: 'end' }, { nodeId: 'cycle', focusNodeId: 'cycle' },
  ], new Map([['start', 'SN-ST-1']]));
  assert.equal(after('next'), 'SN-ST-1');
  for (const id of ['end', 'cycle', 'unlinked']) assert.equal(after(id), undefined);
});

test('conditions and authored text stay separate from gameplay and generic jump destinations', () => {
  assert.equal(english.act13d5.news.length, 15);
  assert.equal(english.act13d5.news[3].after, 'MN-1');
  assert.equal(english.act13side.news.length, 18);
  assert.equal(english.act13side.diaries.length, 4);
  assert.equal(english.act13side.news[0].after, undefined);
  assert.match(english.act13side.news[0].prestige, /Commerce · C/);
  assert.equal(english.act25side.reports[0].after, 'CW-3');
  assert.equal(english.act25side.reports[2].after, undefined);
  assert.match(english.act25side.reports[2].condition, /5 times/);
  assert.equal(english.act42side.orders.length, 12);
  assert.equal(english.act42side.workshop.length, 5);
  assert.equal(english.act42side.workshop[0].title, 'Broken Lens');
  assert.equal(english.main_14.objectives[0].after, '14-11');
  assert.equal(english.main_14.recordings.at(-1).after, 'EG-6');
  assert.equal(english.main_17.clues.length, 19);
  assert.equal(english.main_17.clues[0].after, '17-4');
  assert.equal(english.main_17.clues[5].after, undefined);
  assert.throws(() => transcript([{ charId: 'a', voiceId: 'b', index: 1 }], {}, 'index'), /a\/b/);
});

test('solo actions retain all 108 native paths, captions and sparse indices even when display order differs', () => {
  const original = input('story-catalogue-supplement').entries.find(e => e.id === 'act21side').sections;
  const links = english.act21side.solos.flatMap(row => row.links ?? []);
  assert.equal(links.length, 108);
  assert(links.every(link => link.caption.trim()));
  assert.deepEqual(links.map(({ part, path }) => [part, path]).sort((a, b) => a[0] - b[0]),
    original.map(({ index, path }) => [index, path]));
  assert.throws(() => actionLinks({ optionInfoMap: {} }, original).complete(), /Detached/);
});

test('the exact local upstream tables rebuild the archive unchanged', { skip: !process.env.ARKPEDIA_EN }, () => {
  for (const data of buildWritings(process.env.ARKPEDIA_EN, process.env.STORY_TEXT_OBJECTS)) {
    assert.deepEqual(JSON.parse(JSON.stringify(data)), input('story-writings/' + data.language));
  }
});
