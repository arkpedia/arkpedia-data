import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { storyReleaseDates } from '../imports/story-release-dates.mjs';

test('Global premieres exclude reruns, preloads, unknown groups and future monthly squads', () => {
  const startTime = Date.parse('2023-01-02T03:00:00Z') / 1000; // Jan 1 on Global
  const categories = {
    main: ['main_17'], side: ['event', 'missing'], mini: ['vignette'],
    rogue: ['rogue_0', 'rogue_1', 'rogue_1_month_team_1', 'rogue_1_month_team_2', 'rogue_1_month_team_3'],
    record: ['story_test_set_1'], module: ['module'], sandbox: ['sandbox_1'], extra: ['legion'],
  };
  const entries = Object.entries(categories).flatMap(([category, ids]) => ids.map(id => ({ category, id })));
  const dates = storyReleaseDates(entries, {
    stages: { zone: { kind: 'story', label: 'EP 17', release_date: '2022-10-14' }, legion: { release_date: '2022-12-27' } },
    review: { main_17: { startTime: -1 }, event: { startTime, remakeStartTime: startTime + 86400 }, vignette: { startTime: 0 } },
    rogue: { topics: { rogue_1: { startTime } }, details: { rogue_1: { monthSquad: {
      month_team_1: { startTime: 0 }, month_team_2: { startTime: startTime + 86400 }, month_team_3: { startTime: startTime + 86400 * 10 },
    } } } },
    activities: { basicInfo: { act12d6: { startTime: startTime - 86400 } } },
    sandbox: { basicInfo: { sandbox_1: { topicStartTime: startTime } } },
    handbook: { handbookDict: { op: { handbookAvgList: [{ storySetId: 'story_test_set_1', storyGetTime: startTime }] } } },
    equipment: { equipDict: { module: { uniEquipGetTime: startTime, uniEquipShowEnd: startTime + 86400 } } },
  }, Date.parse('2023-01-04T00:00:00Z'));
  assert.deepEqual(dates, {
    '2022-10-14': ['main_17'], '2022-12-27': ['legion'], '2022-12-31': ['rogue_0'],
    '2023-01-01': ['event', 'rogue_1', 'rogue_1_month_team_1', 'story_test_set_1', 'module', 'sandbox_1'],
    '2023-01-02': ['rogue_1_month_team_2'],
  });
});

function checkReleases(file) {
  const dates = JSON.parse(readFileSync(file, 'utf8'));
  const rows = Object.entries(dates).flatMap(([day, ids]) => ids.map(id => [id, day]));
  const releases = new Map(rows);
  assert.equal(releases.size, rows.length);
  assert.ok(releases.size > 1000);
  for (const [id, expected] of Object.entries({
    main_0: '2020-01-16', main_17: '2026-10-14', rogue_0: '2021-02-25', rogue_1: '2022-07-14',
    rogue_6_month_team_1: '2026-12-23', story_bpipe_set_1: '2022-03-17', story_skadi_set_1: '2022-12-27',
    uniequip_002_mgllan: '2022-01-14', uniequip_002_ling: '2022-07-29',
  })) assert.equal(releases.get(id), expected, id);
}

test('supplement dates are unique and early records and modules use their Global event batches', () => {
  checkReleases('story-supplement/story-release-dates.json');
  const manga = JSON.parse(readFileSync('story-supplement/story-manga-dates.json', 'utf8'));
  assert.equal(Object.keys(manga).length, 9);
  assert.equal(manga['manga-elite-operator-departure'], '2026-03-19');
});

test('native release tables keep the verified Global event batches once imported', () => {
  const file = 'data/story-release-dates.json';
  if (existsSync(file)) return checkReleases(file);
  const { ids } = JSON.parse(readFileSync('data/story-reader/index.json', 'utf8'));
  assert.ok(!ids.includes('sandbox_2'), 'the Relaunch Anchor import must also supply Global dates');
});
