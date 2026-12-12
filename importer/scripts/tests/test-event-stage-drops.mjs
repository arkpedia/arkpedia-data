import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eventStageDrops, syncEventStageDrops } from '../sync/sync-event-stage-drops.mjs';

const activity = { hasStage: true, startTime: 100, endTime: 200 };
const window = { startTs: 100, endTs: 200 };
const stage = { code: 'AD-1', stageType: 'ACTIVITY', difficulty: 'NORMAL', canBattleReplay: true, zoneId: 'act43sre_zone1' };
const drop = { type: 'MATERIAL', dropType: 'NORMAL', id: 'rock' };
const item = { classifyType: 'MATERIAL', rarity: 'TIER_1', name: '源岩' };
const items = { items: { rock: item, device: { ...item, rarity: 'TIER_3' }, currency: { ...item, classifyType: 'NONE' } } };
const english = { items: { rock: { name: 'Orirock' }, device: { name: 'Integrated Device' } } };
const activities = { basicInfo: { act43sre: activity, act43side: activity } };

test('joins a rerun on its current zone and keeps repeated drops across stages but never first clears or shop currency', () => {
  const s = { ...stage, stageDropInfo: { displayRewards: [drop, drop, { ...drop, id: 'device', dropType: 'COMPLETE' },
    { ...drop, id: 'device', dropType: 'ONCE' }, { ...drop, type: 'ACTIVITY_ITEM' }, { ...drop, id: 'currency' }] } };
  const stages = { act43side_01: s, act43side_02: { ...s, code: 'AD-2' }, inactive: s, late: s,
    noReplay: { ...s, canBattleReplay: false }, challenge: { ...s, difficulty: 'FOUR_STAR' }, story: { ...s, isStoryOnly: true } };
  const stageValidInfo = { act43side_01: window, act43side_02: window, late: { ...window, startTs: 110 },
    noReplay: window, challenge: window, story: window };
  const events = eventStageDrops({ stages, stageValidInfo }, activities, items, english);
  assert.equal(events.size, 1);
  assert.deepEqual(events.get('act43sre'), { stageDrops: [
    { code: 'AD-1', materials: ['Orirock'] }, { code: 'AD-2', materials: ['Orirock'] },
  ], tier3: {} });
  assert.throws(() => eventStageDrops({ stages: {}, stageValidInfo: {} }, activities, items, english), /No repeatable/);
});

test('unannounced CN events can have fewer than three T3 drops, preserving dates and historical records on refresh', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'event-drops-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, data) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), JSON.stringify(data));
  };
  const read = file => JSON.parse(fs.readFileSync(path.join(root, file)));
  const cn = '.cache/upstream/cn-resource/gamedata/excel';
  write(cn + '/stage_table.json', { stages: { act43side_01: { ...stage, zoneId: 'act43side_zone1',
    stageDropInfo: { displayRewards: [drop, { ...drop, id: 'device' }] } } }, stageValidInfo: { act43side_01: window } });
  write(cn + '/activity_table.json', activities);
  write(cn + '/item_table.json', items);
  write('.cache/upstream/en-gamedata/en/gamedata/excel/item_table.json', english);
  const history = { name: 'Old', activityId: 'act43side', global: { dateRange: '2025/01/01–2025/01/10' } };
  const future = { name: '[Event] Future', activityId: 'act43side', global: { dateRange: null } };
  const file = 'data/events/events_2026.json';
  write(file, [history, future]);
  write('data/event_materials.json', {});
  for (let pass = 0; pass < 2; pass++) {
    syncEventStageDrops(root, new Date('2026-12-12'));
    assert.deepEqual(read(file), [history, { ...future, stageDrops: [{ code: 'AD-1', materials: ['Orirock', 'Integrated Device'] }] }]);
    assert.deepEqual(read('data/event_materials.json'), { Future: { 'Integrated Device': 'AD-1' } });
  }
});
