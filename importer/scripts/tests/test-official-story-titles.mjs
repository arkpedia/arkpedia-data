import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { officialStoryTitles } from '../sync/sync-official-story-titles.mjs';

test('story labels pair by group and section ID without reading localized indices or guessed paths', () => {
  const en = { act: { id: 'act_1', name: 'English group', infoUnlockDatas: [
    { storyId: 'act1_a', storyCode: 'RS-1', storyName: 'Original' },
    { storyId: 'act1_b', storyCode: 'RS-1', storyName: 'Other half' },
  ] } };
  const jp = { shifted: { id: 'act_1', name: '公式の章', infoUnlockDatas: [
    { storyId: 'act1_b', storyName: 'もう一つの場面' },
    { storyId: 'act1_a', storyName: '公式の場面' },
    { storyId: 'wrong_id', storyName: '同じ章の別の場面' },
  ] } };
  assert.deepEqual(officialStoryTitles(en, jp, 'ja'), { act_1: { title: '公式の章', sections: [
    { code: 'RS-1', original: 'Original', title: '公式の場面' },
    { code: 'RS-1', original: 'Other half', title: 'もう一つの場面' },
  ] } });
  assert.deepEqual(officialStoryTitles(en, { unrelated: { id: 'act_2', name: 'Other group' } }, 'ja'), {});
  assert.throws(() => officialStoryTitles(en, { ...jp, duplicate: jp.shifted }, 'ja'), /duplicate story ID/);
});

test('the story importer reuses the pinned client checkouts from official names', () => {
  assert.match(fs.readFileSync('scripts/content/run-imports.sh', 'utf8'),
    /stage official-story-titles --needs official-names -- node scripts\/sync\/sync-official-story-titles\.mjs/);
});
