import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importNativeSandbox } from '../lib/native-sandbox.mjs';
import { nativeCatalogue } from '../lib/story-reader-catalogue.mjs';
import { chapterSections } from '../lib/timo-chapters.mjs';
import { timoLibrary } from '../lib/timo-library.mjs';

const id = 'sandbox_2';
const prefix = 'Obt/SandboxPerm/sandbox_2/';
const keys = ['entry', 'ending_1', 'ending_2', 'ending_3', 'ending_4', 'xb2smy', 'xb2amy']
  .map(suffix => prefix + 'sandbox_2_' + suffix);
const labels = ['Prologue', 'Ending 1', 'Ending 2', 'Ending 3', 'Ending 4', 'Part 1', 'Part 2'];
const entry = { id, category: 'sandbox', title: 'Relaunch Anchor', url: 'https://arknights.timo.beer/story.html#sandbox&sandbox_2&0' };
const readEpisode = row => {
  const [, code, title, tag] = chapterSections([row])[0];
  return { code, title, tag, path: row.storyTxt, text: title };
};
const metadata = key => ({ id: key, disabled: false, videoResource: false, trigger: { type: 'CUSTOM_OPERATION' } });

function fixture() {
  const sandbox = { basicInfo: {
    sandbox_1: { topicName: 'Earlier chapter' },
    [id]: { topicId: id, topicName: entry.title, topicStartTime: 50 },
  } };
  const library = timoLibrary({
    review: { main_16: { name: 'Abnormal Spectrum', infoUnlockDatas: [{ storyTxt: 'main_16_a', storyName: 'First' }] } },
    sandbox, storyKeys: ['Obt/SandboxPerm/sandbox_1/sandbox_1_1', ...keys, prefix + 'UIAVG/guide'],
  });
  const stories = Object.fromEntries([...keys, prefix + 'UIAVG/intro', prefix + 'training/1',
    prefix + 'battleavg/2', 'Obt/SandboxPerm/sandbox_1/sandbox_1_1'].map(key => [key, metadata(key)]));
  return { library, sandbox, stories, readEpisode, now: 50000, previous: () => undefined, hold: assert.fail };
}

test('seven released English sandbox scripts attach to existing external slots in archive order', () => {
  const input = fixture();
  const before = structuredClone(input.library);
  const chapter = importNativeSandbox(input);
  assert.equal(chapter.id, id);
  assert.deepEqual(chapter.sections.map(section => section.path), keys.map(key => key.toLowerCase()));
  assert.deepEqual(chapter.sections.map(section => section.title), labels);
  assert.deepEqual(input.library.entries.find(item => item.id === id), entry);
  assert.deepEqual(input.library.chapters[id], labels.map((title, i) => [i, '', title, '']));
  assert.deepEqual(input.library.chapters.sandbox_1, [[0, '', 'Arrival', '']]);
  assert.deepEqual(input.library, before);
  const later = structuredClone(before);
  later.chapters[id][5][0] = 8;
  const library = nativeCatalogue(later, before, [id]);
  assert.deepEqual(importNativeSandbox({ ...input, library, previous: () => chapter.sections }), chapter);
  assert.deepEqual(library, before);
  assert.equal(later.chapters[id][5][0], 8);
});

test('future and unknown Global openings never expose a script or withdraw a published chapter', () => {
  for (const start of [51, 0, -1, 0.5, '50', undefined, null, NaN]) {
    const input = fixture();
    const published = importNativeSandbox(input).sections;
    input.sandbox.basicInfo[id].topicStartTime = start;
    input.readEpisode = assert.fail;
    assert.equal(importNativeSandbox(input), undefined);
    assert.throws(() => importNativeSandbox({ ...input, previous: () => published }), /Invalid published English opening date/);
  }
});

function checkIncomplete(change, reason = /sandbox/) {
  const input = fixture();
  const published = importNativeSandbox(input).sections;
  const held = [];
  change(input);
  const before = structuredClone(input.library);
  assert.equal(importNativeSandbox({ ...input, hold: (key, message) => {
    held.push(key);
    assert.match(message, reason);
  } }), undefined);
  assert.deepEqual(held, [id]);
  assert.throws(() => importNativeSandbox({ ...input, previous: () => published }), /Incomplete published English chapter/);
  assert.deepEqual(input.library, before);
}

test('the first incomplete archive waits for a retry and missing published scripts abort', () => {
  checkIncomplete(input => { input.stories = undefined; });
  checkIncomplete(input => { delete input.stories[keys[4]]; });
  checkIncomplete(input => { input.stories[prefix + 'new'] = metadata(prefix + 'new'); });
  checkIncomplete(input => { input.stories = Object.fromEntries(Object.entries(input.stories).sort()); }, /reordered/);
  for (const wrong of [{ id: keys[1] }, { disabled: true }, { videoResource: true }, { trigger: { type: 'BATTLE' } }]) {
    checkIncomplete(input => Object.assign(input.stories[keys[0]], wrong));
  }
  for (const missing of [undefined, { text: ' ' }, { path: keys[1] }, { title: 'Other' }]) {
    checkIncomplete(input => {
      input.readEpisode = row => row.storyName !== 'Part 2' ? readEpisode(row) :
        missing && { ...readEpisode(row), ...missing };
    }, /sandbox_2_xb2amy/);
  }
});

test('unknown catalogue identities and changed bookmark labels or numbers are held for review', () => {
  checkIncomplete(input => { input.sandbox.basicInfo[id].topicId = 'sandbox_1'; });
  checkIncomplete(input => { input.sandbox.basicInfo[id].topicName = 'Unrelated'; });
  checkIncomplete(input => { input.library.entries.push(entry); });
  checkIncomplete(input => { input.library.entries.find(item => item.id === id).url = 'https://example.org/'; });
  checkIncomplete(input => { input.library.chapters[id].pop(); });
  for (const [i, value] of [[0, 0], [1, 'code'], [2, 'Part 2'], [3, 'intro']]) {
    checkIncomplete(input => { input.library.chapters[id][5][i] = value; });
  }
});

test('a previous native slot cannot silently move to another script', () => {
  const input = fixture();
  const old = importNativeSandbox(input).sections;
  [old[5].path, old[6].path] = [old[6].path, old[5].path];
  for (const previous of [old, null, [], old.slice(1)]) {
    assert.throws(() => importNativeSandbox({ ...input, previous: () => previous, readEpisode: assert.fail }),
      /published scripts no longer match/);
  }
});
