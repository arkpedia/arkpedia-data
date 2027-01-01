import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildSynopses, englishEpisode, localInfo } from '../imports/story-language-synopses.mjs';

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

test('the frozen catalogue keeps the English digest, exact 1,962 addresses and only verified Taiwan omissions', () => {
  assert.equal(data.revision, '40b8daff438a09f3b560b807a8b1c69f16545fda');
  assert.equal(data.package, 'cd758bf6e2f24b61805c019f63c70f64c2940dc2');
  assert.equal(data.version,1);
  assert.equal(Object.keys(data.rows).length,1962);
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
    assert.deepEqual(Object.keys(row.translations), row.translations.tw ? ['jp','kr','cn','tw'] : ['jp','kr','cn']);
    for (const text of Object.values(row.translations)) {
      assert(typeof text === 'string' && text.trim() && !/[<>\uFFFD\0]/u.test(text) && Buffer.byteLength(text) < 1024, key);
    }
  }
  assert.equal(groups.size,469);
  assert.deepEqual(absent.sort(), [
    ...Array.from({ length:7 }, (_, i) => 'act21mini/' + i),
    'story_doberm_set_1/0', 'story_rfalcn_set_2/0', 'story_tanya_set_1/0', 'story_turdus_set_1/0',
  ]);
});

const { ARKPEDIA_EN, STORY_READER_FIXTURE_DIR, STORY_SYNOPSIS_OBJECTS, STORY_REVIEW_TABLES } = process.env;
test('offline review tables and checked Git blobs regenerate every regional summary exactly', {
  skip:!ARKPEDIA_EN || !STORY_READER_FIXTURE_DIR || !STORY_SYNOPSIS_OBJECTS,
}, () => {
  const compiled = buildSynopses(ARKPEDIA_EN, STORY_READER_FIXTURE_DIR, STORY_SYNOPSIS_OBJECTS, STORY_REVIEW_TABLES);
  assert(JSON.stringify(compiled) === JSON.stringify(data), 'Snapshot differs from checked scripts');
});
