import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { archiveInfo, buildSynopses, englishEpisode, localInfo } from '../imports/story-language-synopses.mjs';

const data = JSON.parse(readFileSync(new URL('../../story-language-synopses.json', import.meta.url)));
const { chapters } = JSON.parse(readFileSync(new URL('../../../source/data/story-reader-chapters.json', import.meta.url)));

test('sparse English indices bind to a unique review script, not an adjacent title', () => {
  const section = { index:5, code:'T-1', title:'One', tag:'before', summary:'A', path:'obt/test' };
  const slots = [[3,'T-1','One','after'],[5,'T-1','One','before']];
  const record = { storyId:'g_beg', storyGroup:'g', storySort:7, storyCode:'T-1', avgTag:'Before Operation',
    storyName:'One', storyInfo:'info/obt/test', storyTxt:'obt/test' };
  const review = (...rows) => ({ id:'g', infoUnlockDatas:rows });
  const check = (item, rows) => englishEpisode('g', item, slots, rows);
  const matched = check(section, review(record));
  assert.equal(matched.key, 'g/5');
  assert.equal(localInfo(matched, review({ ...record, storyName:'別', storyTxt:'ObT/Test' })), 'info/obt/test');
  assert.throws(() => check({ ...section, index:3 }, review(record)), /index/);
  assert.throws(() => check(section, review(record, record)), /English/);
  assert.throws(() => check(section, review({ ...record, avgTag:'After Operation' })), /English/);
  assert.throws(() => localInfo(matched, review(record,record)), /identity/);
  for (const patch of [{ storyId:'another' },{ storyGroup:'another' },{ storySort:8 },{ storyCode:'T-2' },
    { storyTxt:'obt/test2' },{ storyInfo:'info/obt/test2' }]) {
    assert.throws(() => localInfo(matched, review({ ...record, ...patch })), /identity/);
  }
});

test('archive IDs, exact paths and alias titles are checked independently of the archive brief', () => {
  const row = { key:'rogue_1/1', id:'rogue_1', storyId:'avg_rogue_1_2', ending:1,
    title:'A', alternate:'B', path:'obt/roguelike/ro1/level_rogue1_ending_1' };
  const topics = { rogue_1:{ endings:{ ro_ending_1:{ id:'ro_ending_1', name:'A' } } } };
  const record = { id:row.storyId, desc:'B', contentPath:row.path, rawBrief:'Other text' };
  const check = patch => archiveInfo(row, { [row.storyId]:{ ...record, ...patch } }, topics, true);
  assert.equal(check({}), 'info/' + row.path);
  for (const wrong of [{ id:'other' },{ contentPath:'obt/other' },{ desc:'A' }]) assert.throws(() => check(wrong));
});

test('the frozen catalogue keeps the English digest, 1,976 distinct addresses and verified Taiwan omissions', () => {
  assert.equal(data.revision, '40b8daff438a09f3b560b807a8b1c69f16545fda');
  assert.equal(data.package, 'cd758bf6e2f24b61805c019f63c70f64c2940dc2');
  assert.equal(data.version,1);
  assert.equal(Object.keys(data.rows).length,1976);
  assert.equal(Object.values(data.rows).filter(row => row.translations.en).length,14);
  const stories = new Set(), groups = new Set(), absent = [];
  for (const [key,row] of Object.entries(data.rows)) {
    const [id, index] = key.split('/');
    assert.equal(chapters[id].filter(([n]) => n === Number(index)).length,1,key);
    groups.add(id);
    assert(!stories.has(row.storyId),key);
    stories.add(row.storyId);
    assert.match(row.english,/^[a-f0-9]{64}$/);
    assert.match(row.path,/^(activities|obt)(\/[a-z0-9_-]+)+$/);
    assert.deepEqual(Object.keys(row).sort(),['english','path','storyId','translations']);
    if (!row.translations.tw) absent.push(key);
    assert.deepEqual(Object.keys(row.translations), [
      ...(row.translations.en ? ['en'] : []), 'jp','kr','cn', ...(row.translations.tw ? ['tw'] : []),
    ]);
    for (const text of Object.values(row.translations)) {
      assert(typeof text === 'string' && text.trim() && !/[<>\uFFFD\0]/u.test(text) && Buffer.byteLength(text) < 1024, key);
    }
  }
  assert.equal(groups.size,472);
  for (const index of [6,7,8,9]) assert(!data.rows['rogue_1/' + index], 'An alias must use its canonical summary');
  assert.deepEqual(absent.sort(), [
    ...Array.from({ length:7 }, (_, i) => 'act21mini/' + i),
    'rogue_6/1','rogue_6/5','rogue_6/9',
    'story_doberm_set_1/0', 'story_rfalcn_set_2/0', 'story_tanya_set_1/0', 'story_turdus_set_1/0',
  ]);
});

const { ARKPEDIA_EN, STORY_READER_FIXTURE_DIR, STORY_SYNOPSIS_OBJECTS, STORY_REVIEW_TABLES, STORY_TEXT_OBJECTS } = process.env;
test('offline review tables and checked Git blobs regenerate every regional summary exactly', {
  skip:!ARKPEDIA_EN || !STORY_READER_FIXTURE_DIR || !STORY_SYNOPSIS_OBJECTS,
}, () => {
  const compiled = buildSynopses(ARKPEDIA_EN, STORY_READER_FIXTURE_DIR, STORY_SYNOPSIS_OBJECTS, STORY_REVIEW_TABLES, STORY_TEXT_OBJECTS);
  assert(JSON.stringify(compiled) === JSON.stringify(data), 'Snapshot differs from checked scripts');
});
