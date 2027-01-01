import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';
import { archiveFiles, proseParts, textFields } from '../imports/story-catalogue-languages.mjs';

const root = new URL('../../', import.meta.url);
const bytes = fs.readFileSync(new URL('story-catalogue-supplement.json', root));
const english = JSON.parse(bytes.toString('utf8'));
const digest = createHash('sha256').update(bytes).digest('hex');
const absent = new Set(['uniequip_002_aphris', 'uniequip_003_blaze2', 'uniequip_002_mcnist', 'uniequip_003_reed2']);

for (const [language, reflowCount] of [['jp',210], ['kr',53], ['cn',18], ['tw',20]]) {
  test(language + ' contains only complete text overlays for the pinned English rows', () => {
    const data = JSON.parse(fs.readFileSync(new URL('story-catalogue-languages/' + language + '.json', root)));
    assert.equal(data.language, language);
    assert.equal(data.revision, english.revision);
    assert.equal(data.package, english.package);
    assert.equal(data.english, digest);
    const seen = new Set();
    let reflow = 0, decisions = 0, archived = 0;
    for (const group of english.entries) {
      for (const section of group.sections) {
        const key = group.id + '/' + section.index;
        const entry = data.episodes[key];
        const mini = group.id === 'act13mini';
        if (language === 'tw' && absent.has(group.id)) {
          assert.equal(entry, undefined);
          continue;
        }
        assert.equal(entry.path, section.path);
        const localized = language === 'cn' ? 'c9e02612fd2129653135c27b6e4409440caf14cf' :
          language === 'tw' ? (mini ? '4fca9d4bb1fe0e7594e3004b9bb7326a19939ffc' : english.revision) : group.archiveRevision;
        assert.equal(entry.archiveRevision, group.archiveRevision && localized);
        if (entry.archiveRevision) {
          if (mini) {
            assert.equal(group.archiveRevision, 'e51a17c62db332f19f1b031095c3cd6d2472d5c4');
            assert.equal(entry.path, 'activities/act13mini/level_act13mini_st0' + (section.index + 1));
            assert.equal(entry.rows.length, [286,342,412,295,268,301][section.index]);
          } else {
            assert.match(entry.path, /^activities\/(?:act1sandbox|act17d1)\/level_/);
            assert.equal(group.archiveRevision, '0d714c5426d7f3d947607122eab688fa72d5f4eb');
          }
          assert.equal(entry.reflowed, undefined);
          archived += entry.rows.length;
        }
        assert.equal(entry.rows.length, section.lines.length);
        if (entry.reflowed) {
          assert.equal(group.category, 'module');
          assert.ok(entry.rows.every(row => row.kind === 'narration' && !row.decision && !row.branch));
          reflow++;
        }
        for (const [i, row] of entry.rows.entries()) {
          const original = section.lines[i];
          assert.ok(row.text.trim() && !row.text.startsWith('//'));
          assert.deepEqual(JSON.parse(JSON.stringify(textFields(row))), row);
          assert.equal(row.kind, original.kind);
          assert.equal(!!row.speaker, !!original.speaker);
          assert.deepEqual(row.branch, original.branch);
          assert.equal(row.join, original.join);
          assert.deepEqual(row.decision?.map(answer => answer.value), original.decision?.map(answer => answer.value));
          if (row.decision) decisions++;
        }
        seen.add(key);
      }
    }
    assert.deepEqual([seen.size, Object.keys(data.episodes).length, reflow, decisions],
      [language === 'tw' ? 942 : 946, seen.size, reflowCount, 226]);
    assert.equal(archived, 2180);
    for (const part of [2,3]) {
      const rows = data.episodes['act17d7/' + part].rows;
      assert.ok(rows.every(row => row.text.length > 1 && !/\\$|<@|<\/>/.test(row.text)));
      assert.ok(rows.every(row => !row.textAt && !row.endCues));
      if (part === 2) for (const row of rows.slice(-2)) assert.ok(row.stageText[0].ink[0].bold);
    }
  });
}

test('only the four verified editions can consume historical archives', () => {
  for (const language of ['en','constructor']) assert.equal(archiveFiles('absent', language).size, 0);
  for (const language of ['jp','kr','cn','tw']) assert.throws(() => archiveFiles('absent', language), /ENOENT/);
  const data = language => JSON.parse(fs.readFileSync(new URL('story-catalogue-languages/' + language + '.json', root))).episodes;
  const cn = data('cn'), tw = data('tw');
  for (const key of ['act17d1/0','act1sandbox/0','act1sandbox/2','act1sandbox/3','act1sandbox/4',
    ...[0,1,2,3,4,5].map(index => 'act13mini/' + index)]) {
    assert.notDeepEqual(tw[key].rows.map(row => row.text), cn[key].rows.map(row => row.text));
  }
});

test('prose keeps paragraph order, intact graphemes and all content, leaving impossible alignment for review', () => {
  const source = [...Array(2)].map(() => ({ kind:'narration', text:'Prose' }));
  const more = '甲。\n\n乙。\n丙。';
  assert.equal(proseParts(more, source, 'cn').join('\n'), more);
  assert.deepEqual(proseParts('第一句。第二句。', source, 'cn'), ['第一句。', '第二句。']);
  assert.deepEqual(proseParts('🏳️‍🌈 é', source, 'jp'), ['🏳️‍🌈 é']);
  assert.throws(() => proseParts('A. B.', [{ ...source[0], decision:[] }, source[1]], 'kr'));
  assert.throws(() => proseParts('A. B.', [{ ...source[0], frame:{} }, source[1]], 'kr'));
});
