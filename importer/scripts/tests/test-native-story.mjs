import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importReview, mergeRows, nativeCatalogue } from '../lib/story-reader-catalogue.mjs';
import fs from 'node:fs';
import { chapterSections } from '../lib/timo-chapters.mjs';
import { stageSelection } from '../content/run-stage.mjs';

const part = (name, path = name) => ({ storyTxt: 'activities/test/' + path, storyName: name });
const group = (name, entryType = 'ACTIVITY', startTime = 1) => ({
  name, entryType, startTime, startShowTime: 50, infoUnlockDatas: [part('First'), part('Last')],
});
const readEpisode = row => {
  const [, code, title, tag] = chapterSections([row])[0];
  return { code, title, tag, path: row.storyTxt, text: title };
};
const fresh = () => ({ entries: [], chapters: {} });
const load = (library, review, extra = {}) => importReview({
  library, review, now: 50000, characters: {}, operators: new Map(), readEpisode,
  script: () => undefined, previous: () => undefined, hold: assert.fail, ...extra,
});

test('same-day Global release includes mainline, events, vignettes and obtainable records, without a prior catalogue', () => {
  const library = fresh();
  const review = {
    main_18: group('Arrival', 'MAINLINE', -1),
    main_19: { ...group('Future', 'MAINLINE', -1), startShowTime: 51 },
    act55side: { ...group('One', 'ACTIVITY', 50), startShowTime: 4000000000 },
    act56side: group('Two', 'ACTIVITY', 51),
    act57side: group('Unscheduled', 'ACTIVITY', -1),
    act22mini: group('Small', 'MINI_ACTIVITY'),
    story_oak_set_1: group('Record', 'NONE', 0),
    story_ash_set_1: group('Future record', 'NONE', 0),
    story_elm_set_1: group('Unavailable', 'NONE', 0),
  };
  const ops = {
    characters: { char_1_oak: { name: 'Oak' }, char_2_ash: { name: 'Ash' }, char_3_elm: { name: 'Elm', isNotObtainable: true } },
    operators: new Map(['char_1_oak','char_2_ash','char_3_elm'].map(id =>
      [id, { releaseAt: '1970-01-01T00:00:10Z', isFuture: id === 'char_2_ash' }])),
  };
  const placeholders = fresh();
  placeholders.entries.push({ id: 'story_ash_set_1', title: 'Ash', category: 'record' }, { id: 'main_19', category: 'main' });
  const held = load(placeholders, review, ops);
  assert.ok(!held.has('story_ash_set_1') && !held.has('main_19'));
  const output = load(library, review, ops);
  assert.deepEqual([...output.keys()], ['main_18', 'act55side', 'act22mini', 'story_oak_set_1']);
  assert.deepEqual(library.entries.map(e => e.title), ['Chapter 18: Arrival', 'One', 'Small', 'Oak [1]']);
  for (const { id, url } of library.entries) {
    assert.equal(url, '/story/read?chapter=' + id);
    assert.deepEqual(library.chapters[id], [[0,'','First',''], [1,'','Last','']]);
    assert.equal(output.get(id).sections.length, 2);
  }
  const before = structuredClone(library);
  load(library, review, { ...ops, previous: id => output.get(id)?.sections });
  assert.deepEqual(library, before);
});

test('external section IDs and gaps survive a new part, a renamed title, and the next refresh', () => {
  const old = { id: 'act55side', title: 'Reviewed', category: 'side', url: 'https://arknights.timo.beer/story.html#side&act55side&0' };
  const library = { entries: [old], chapters: { act55side: [[1,'','First',''], [3,'','Last',''], [4,'','Bonus','']] } };
  const review = { act55side: group('Official') };
  const before = load(library, review).get(old.id).sections;
  review.act55side.infoUnlockDatas = [part('Renamed', 'First'), part('Added'), part('Last')];
  const after = load(library, review, { previous: () => before });
  assert.deepEqual(library.entries, [{ ...old, from: 'tables', nativeSections: true }]);
  assert.deepEqual(library.chapters.act55side, [[1,'','Renamed',''], [5,'','Added',''], [3,'','Last',''], [4,'','Bonus','']]);
  const saved = structuredClone(library);
  load(library, review, { previous: id => after.get(id).sections });
  assert.deepEqual(library, saved);
  const a = readEpisode(part('Shared', 'one')), b = readEpisode(part('Shared', 'two'));
  const x = readEpisode(part('Shared', 'inserted'));
  const positions = mergeRows('old', [[0,'','Shared',''],[1,'','Shared','']], [x,a,b], [a,b]);
  assert.deepEqual(positions.map(row => row[0]), [2,0,1]);
  assert.deepEqual(mergeRows('old', positions, [x,a,b], [x,a,b]), positions);
});

test('an incomplete newcomer waits, a missing published script aborts before writing, and a retry recovers', () => {
  const library = fresh();
  const review = { act55side: group('One'), act56side: group('Two') };
  review.act55side.infoUnlockDatas.pop();
  const holds = [];
  const partial = { readEpisode: row => row.storyName === 'Last' ? undefined : readEpisode(row), hold: id => holds.push(id) };
  assert.deepEqual([...load(library, review, partial).keys()], ['act55side']);
  assert.deepEqual(holds, ['act56side']);
  const full = load(library, review);
  const previous = id => full.get(id).sections;
  assert.equal(full.size, 2);
  assert.throws(() => load(library, review, { ...partial, previous }), /Incomplete published/);
  review.act56side.infoUnlockDatas.pop();
  assert.throws(() => load(library, review, { previous }), /scripts missing/);
  assert.throws(() => load(fresh(), { '../unsafe': group('Bad') }), /Unsafe story ID/);
});

test('manual map refresh still includes independent manga, and reader selection obtains pinned EN', () => {
  assert.ok(stageSelection(process.cwd(), 'story-map').has('story-manga'));
  assert.ok(stageSelection(process.cwd(), 'story-map').has('story-board'));
  const manga = stageSelection(process.cwd(), 'story-manga');
  assert.ok(manga.has('story-map') && !manga.has('story-board'));
  const selected = stageSelection(process.cwd(), 'story-reader');
  assert.ok(selected.has('upstream-en') && selected.has('pin-upstream'));
});

test('a later external catalogue keeps its own links and numbers while native bookmarks survive', () => {
  const external = { entries: [{ id: 'act55side', category: 'side', url: 'https://arknights.timo.beer/' }],
    chapters: { act55side: [[1,'','First',''], [3,'','Last','']] } };
  const saved = nativeCatalogue(external, null, []);
  const review = { act55side: group('One'), act56side: group('Two') };
  const published = load(saved, review);
  external.chapters.act55side[0][0] = 0;
  external.entries.push({ id: 'new-module', category: 'module' });
  const untouched = structuredClone(external);
  const next = nativeCatalogue(external, saved, published.keys());
  review.act55side.infoUnlockDatas.splice(1, 0, part('Added'));
  load(next, review, { previous: id => published.get(id)?.sections });
  assert.deepEqual(next.chapters.act55side.map(row => row[0]), [1, 4, 3]);
  assert.deepEqual(next.entries.map(e => e.id), ['act55side','act56side','new-module']);
  assert.equal(next.entries[1].url, '/story/read?chapter=act56side');
  assert.deepEqual(external, untouched);
  assert.throws(() => nativeCatalogue(external, fresh(), published.keys()), /Missing native/);
});

test('the external reader catalogue never receives native links or section overrides', () => {
  const { entries } = JSON.parse(fs.readFileSync('data/story-library.json', 'utf8'));
  assert.ok(entries.every(e => !e.nativeSections && e.url.startsWith('https://')));
});
