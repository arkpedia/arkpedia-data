import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { cnAnnouncements } from '../build/cn-news.mjs';
import { reconcileCalendars, renameReferences } from '../sync/catalogue-model.mjs';

const post = JSON.parse(readFileSync(new URL('../../../source/data/official-news/cn/5192.json', import.meta.url), 'utf8'));
const announced = cnAnnouncements([post]);
const empty = { activity: { basicInfo: {} }, gacha: { gachaPoolClient: [] } };
const now = Date.parse('2026-12-31T12:00:00Z');
const rows = [
  ['Ermengarde', '埃芒加德', 6], ['Etta', '埃塔', 5], ['Spuria', '空构', 5], ['Crushvise', '猛钳', 4], ['Trace', '语迹', 5],
];
const operators = rows.map(([name, chinese, rarity]) => ({ name, rarity, internalName: 'fixture_' + name, otherLanguages: { 'Simplified Chinese': chinese } }));
const reconcile = options => reconcileCalendars({
  events: [], banners: [], operators: [], cn: empty, en: empty, eventRows: [], bannerRows: [], announced, now, ...options,
});

test('the CN announcement keeps distinct tiers and accepts only explicitly supported featured rates', () => {
  const [notice] = announced.banners;
  assert.deepEqual(notice.rates, { six: 0.5, five: 0.5, four: 0.2, focusedAfter: 150 });
  assert.deepEqual(notice.four, ['猛钳']);
  for (const [before, after] of [['20%', '25%'], ['连续150次', '连续160次']]) {
    const changed = { ...post, lines: post.lines.map(line => line.replace(before, after)) };
    assert.equal(cnAnnouncements([changed]).banners[0].rates, undefined);
  }
  const pending = reconcile({ operators: operators.filter(op => op.rarity !== 4) });
  const [banner] = pending.banners;
  assert.equal(banner.lineupSource, 'pending');
  assert.deepEqual(banner.announcedLineup, { six: ['埃芒加德'], five: ['埃塔', '空构'], rateUpSix: [], four: ['猛钳'] });
  assert.deepEqual(banner.announcedRates, notice.rates);
  assert.match(pending.quarantine[0].reason, /猛钳/);
});

test('client promotion keeps one linked event and all three featured tiers, excluding the welfare operator', () => {
  const initial = reconcile({});
  const [event] = initial.events;
  event.aliases = ['[Side Story] Balor Saca Redux'];
  const [banner] = initial.banners;
  banner.announcedEventName = 'Balor Saca Redux';
  banner.announcedBannerName = 'A Myriad of Beginnings and Ends';
  banner.announcedOperators = rows.map(([name, cnName, rarity]) => ({ name, cnName, rarity, acquisition: name === 'Trace' ? 'event' : 'featured' }));
  const reward = banner.announcedOperators.at(-1);
  const [notice] = announced.banners;
  const activity = { id: 'fixture', hasStage: true, name: notice.event, startTime: notice.start, endTime: notice.end - 1 };
  const cn = {
    source: 'fixture-cn', activity: { basicInfo: { fixture: activity } },
    gacha: { gachaPoolClient: [{ gachaPoolId: 'SINGLE_fixture', gachaRuleType: 'SINGLE', gachaPoolName: notice.name,
      openTime: notice.start, endTime: notice.end - 1, dynMeta: null, limitParam: null, linkageParam: null }] },
  };
  // The incomplete secondary listing must neither erase Crushvise nor add Trace.
  const bannerRows = [{ name: 'A featured banner', type: 'special', cnstart: '2027/01/05', cnend: '2027/01/19', operators: 'Ermengarde, Etta, Spuria, Trace' }];
  const eventRows = [{ name: 'Balor Saca Redux', type: 'Side Story', cnstart: '2027/01/05', cnend: '2027/01/19' }];
  const upgraded = reconcile({ events: [event], banners: [banner], operators, cn, bannerRows, eventRows });
  assert.equal(upgraded.banners.length, 1);
  assert.equal(upgraded.events.length, 1);
  assert.equal(upgraded.events[0].activityId, activity.id);
  assert.deepEqual(upgraded.events[0].aliases, ['[Side Story] 再造霸迩萨']);
  const [result] = renameReferences(upgraded.banners, new Map(upgraded.renames));
  assert.equal(result.linked_event, '[Side Story] Balor Saca Redux');
  assert.equal(result.announcedEventName, undefined);
  assert.equal(result.announcedBannerName, undefined);
  assert.equal(result.cnPoolId, 'SINGLE_fixture');
  assert.equal(result.lineupSource, 'announcement');
  assert.equal(result.announcedLineup, undefined);
  assert.deepEqual(result.announcedOperators, [reward]);
  assert.deepEqual([result.six_stars, result.five_stars, result.four_stars], [['Ermengarde'], ['Etta', 'Spuria'], ['Crushvise']]);
  assert.deepEqual(result.announcedRates, notice.rates);
  const en = { ...empty, source: 'fixture-en', activity: { basicInfo: { fixture: { ...activity, name: 'Balor Saca Redux' } } } };
  const global = reconcile({ events: upgraded.events, banners: [result], operators, cn, en });
  assert.equal(global.banners[0].announcedOperators, undefined);
});
