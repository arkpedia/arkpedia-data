import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { cnFreeRollGroups, applyCnFreeRolls } from '../build/cn-packs.mjs';
import { buildEventRewards } from '../build/build-event-rewards.mjs';

const DATA_ROOT = path.resolve(import.meta.dirname, '../../../source/data');

test('cnFreeRollGroups parses CN daily free headhunting pulls and Global supersedes CN', () => {
  const post = JSON.parse(fs.readFileSync(path.join(DATA_ROOT, 'official-news/cn/0787.json'), 'utf8'));
  const events = [
    { name: "[Side Story – Celebration] Vremya, v Put'!", activityId: 'act55side', cn: { dateRange: '2026/11/01–2026/11/22' } },
  ];
  const cnStub = {
    activity: {
      basicInfo: {
        act55side: { id: 'act55side', name: '时间啊，向前！', startTime: Date.parse('2026-11-01T04:00:00Z') / 1000 },
      },
    },
  };
  const freeRolls = cnFreeRollGroups(events, [post], cnStub);
  const group = freeRolls["[Side Story – Celebration] Vremya, v Put'!"]?.[0];
  assert.ok(group);
  assert.equal(group.kind, 'free-rolls');
  assert.equal(group.region, 'CN');
  assert.equal(group.days, 14);
  assert.deepEqual(group.items, [{ name: 'Daily free headhunting roll', count: 14, kind: 'free-roll', id: 'free-roll' }]);

  // Applying to CN-only rewards adds the group
  const rewards = { "[Side Story – Celebration] Vremya, v Put'!": { activity: 'act55side', region: 'CN', groups: [] } };
  applyCnFreeRolls(rewards, freeRolls);
  assert.equal(rewards["[Side Story – Celebration] Vremya, v Put'!"].groups.filter(g => g.kind === 'free-rolls').length, 1);

  // When a Global free-rolls group already exists, CN free-rolls is not added and any stale CN one is removed
  rewards["[Side Story – Celebration] Vremya, v Put'!"].groups.push({
    kind: 'free-rolls',
    title: 'DAILY FREE ROLL',
    source: 'https://www.arknights.global/news/9999',
    days: 14,
    items: [{ name: 'Daily free headhunting roll', count: 14, kind: 'free-roll', id: 'free-roll' }],
  });
  applyCnFreeRolls(rewards, freeRolls);
  const remaining = rewards["[Side Story – Celebration] Vremya, v Put'!"].groups.filter(g => g.kind === 'free-rolls');
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].title, 'DAILY FREE ROLL');
});

test('PRAY_ONLY (Wishing Wall) groups record days from activity_table start/end window', () => {
  const start = Date.parse('2026-11-01T04:00:00Z') / 1000;
  const end = Date.parse('2026-11-15T03:59:59Z') / 1000;
  const events = [
    { name: "[Side Story – Celebration] Vremya, v Put'!", activityId: 'act55side', cn: { dateRange: '2026/11/01–2026/11/22' } },
  ];
  const emptyEn = {
    activity: { basicInfo: {}, activity: {}, missionData: [], zoneToActivity: {}, dynActs: {} },
    stages: { stages: {} },
    items: { items: {} },
    building: { customData: { furnitures: {}, themes: {} } },
    characters: {},
    skins: { charSkins: {} },
  };
  const cnTables = {
    ...emptyEn,
    activity: {
      basicInfo: {
        act55side: { id: 'act55side', type: 'TYPE_ACT55SIDE', name: '时间啊，向前！', startTime: start, endTime: end + 7 * 86400 },
        act55pray: { id: 'act55pray', type: 'PRAY_ONLY', name: '塞梦珂城许愿墙', startTime: start, endTime: end },
      },
      activity: {},
      missionData: [],
      zoneToActivity: {},
      dynActs: { act55pray: { rule1: 'Rule 1', rule2: 'Rule 2' } },
    },
  };
  const rewards = buildEventRewards(events, emptyEn, [], cnTables);
  const pray = rewards["[Side Story – Celebration] Vremya, v Put'!"]?.groups.find(g => g.kind === 'pray');
  assert.ok(pray);
  assert.equal(pray.days, 14);
  assert.equal(pray.title, '塞梦珂城许愿墙');
});
