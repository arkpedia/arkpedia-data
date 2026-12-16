import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { eventNoticeWindow, reconcileGlobalEventNotices, applyAnnouncedENWindows, applyReviewedEventNotices } from '../sync/global-event-notices.mjs';
import { applyStoryStoreLabels } from '../sync/sync-event-stores.mjs';
import { englishNoticeSkinWindows } from '../sync/sync-regional-schedules.mjs';
import { reconcileCalendars } from '../sync/catalogue-model.mjs';
import { regionalBoardGroups } from '../build/build-event-rewards.mjs';
import { getBannerForEvent, isJointOperation } from '../../lib/gacha/headhuntingBanners.ts';
import { globalBannerNotices, reconcileGlobalClientBanners } from '../sync/global-client-banners.mjs';
import { unpublishedNews, dispatchPlan } from '../content/client-version-dispatch.mjs';

const post = JSON.parse(fs.readFileSync(new URL('./fixtures/official-news/5092.json', import.meta.url), 'utf8'));
const now = Date.parse('2026-11-12T09:00:00Z');
const event = () => ({ name: '[Side Story – Crossover] Thunder in the Azure Dream', activityId: 'act50side',
  global: { dateRange: '2026/11/16–2026/11/30', note: 'ESTIMATED Global date, not officially confirmed' } });
const banner = () => ({ name: 'Hunters of the Umbral Wilds', pull_type: 'limited', global_date: '2026/11/16–2026/11/30', global_date_estimated: true });

test('official crossover notice separates stage, banner and shop deadlines before any client pool exists', () => {
  const events = [event()], banners = [banner()];
  assert.equal(reconcileGlobalEventNotices({events, banners, posts: [post], now}).length, 2);
  assert.deepEqual(events[0].global, { dateRange: '2026/11/16–2026/11/30', note: null, startAt: '2026-11-16T15:00:00.000Z',
    endAt: '2026-11-30T11:00:00.000Z', shopEndAt: '2026-12-07T11:00:00.000Z', timingSource: post.url });
  assert.equal(banners[0].global_date_estimated, false);
  assert.equal(banners[0].global_window.endAt, '2026-11-30T11:00:00.000Z');
  assert.equal(banners[0].globalScheduleStatus, 'announced');
  assert.equal(banners[0].globalPoolId, undefined);
  assert.deepEqual(reconcileGlobalEventNotices({events, banners, posts: [post], now}), []);
  const enEvents = {}, enBanners = {};
  applyAnnouncedENWindows(enEvents, enBanners, events, banners);
  assert.equal(enEvents[events[0].name].status, 'announced');
  assert.equal(enBanners[banners[0].name].endAt, events[0].global.endAt);
});

test('official limited-time event confirms the stages and keeps the reward track separate', () => {
  const football = {
    id: 5162,
    title: 'POSITIONAL FOOTBALL CHAMPIONSHIP LIMITED-TIME EVENT OPEN',
    url: 'https://www.arknights.global/news/5162',
    publishTime: Date.parse('2026-11-20T03:00:00Z'),
    lines: [
      '01 POSITIONAL FOOTBALL CHAMPIONSHIP LIMITED-TIME EVENT OPEN',
      'DURATION: November 23, 2026, 08:00 – December 7, 2026, 03:59 (UTC-7)',
      '[Championship Trophies]',
      'DURATION: November 23, 2026, 08:00 – December 10, 2026, 03:59 (UTC-7)',
      'REWARDS: Module Materials, Elite Materials, Battle Records, LMD, etc.',
      '02 LIMITED SIGN-IN EVENT OPEN',
      'DURATION: November 23, 2026, 08:00 – December 3, 2026, 03:59 (UTC-7)',
    ],
  };
  const entry = { name: 'Positional Football Championship', activityId: 'act1football',
    global: { dateRange: '2026/11/23–2026/12/07', note: 'ESTIMATED Global date, not officially confirmed' } };
  const input = { events: [entry], banners: [], posts: [football], now: Date.parse('2026-11-21T00:00:00Z') };
  assert.deepEqual(reconcileGlobalEventNotices(input), [entry.name]);
  assert.deepEqual(entry.global, {
    dateRange: '2026/11/23–2026/12/07', note: null, startAt: '2026-11-23T15:00:00.000Z',
    endAt: '2026-12-07T11:00:00.000Z', timingSource: football.url, shopEndAt: '2026-12-10T11:00:00.000Z',
  });
  assert.deepEqual(reconcileGlobalEventNotices(input), []);
  assert.equal(eventNoticeWindow({ ...football, lines: football.lines.slice(-2) }), null);
  assert.equal(eventNoticeWindow({ ...football, title: 'ANOTHER LIMITED-TIME EVENT OPEN' }), null);
});

test('rerun stage heading is distinct from its encompassing duration and named store', () => {
  const rerun = JSON.parse(fs.readFileSync(new URL('./fixtures/official-news/5045.json', import.meta.url), 'utf8'));
  assert.equal(eventNoticeWindow(rerun).endAt, '2026-11-15T11:00:00.000Z');
  assert.equal(eventNoticeWindow(rerun).shopEndAt, '2026-11-19T11:00:00.000Z');
});

test('ambiguous names, unrelated runs and malformed stage times never confirm estimates', () => {
  const events = [event(), event()], issues = [];
  reconcileGlobalEventNotices({events, banners: [], posts: [post], now, onProblem: (_, reason) => issues.push(reason)});
  assert.match(events[0].global.note, /ESTIMATED/);
  assert.match(issues[0], /Ambiguous/);
  const broken = structuredClone(post);
  const index = broken.lines.findIndex(line => line.startsWith('Phase 1'));
  broken.lines[index + 1] = 'DURATION: unreadable';
  assert.equal(eventNoticeWindow(broken), null);
  const old = event(); old.global.dateRange = '2025/11/16–2025/11/30';
  reconcileGlobalEventNotices({events: [old], banners: [], posts: [post], now});
  assert.match(old.global.note, /ESTIMATED/);
  const unofficial = {...post, url: 'https://example.com/news/5092'};
  assert.deepEqual(reconcileGlobalEventNotices({events: [event()], banners: [banner()], posts: [unofficial], now}), []);
});

test('new official news starts an import without a game patch, with busy and retry guards', () => {
  const base = {live: {}, mirrors: {}, published: {regions: {}}, news: [5092], busy: false, last: null, now: new Date(now)};
  assert.equal(dispatchPlan(base).dispatch, true);
  assert.equal(dispatchPlan({...base, news: []}).dispatch, false);
  assert.equal(dispatchPlan({...base, busy: true}).dispatch, false);
  const last = {at: new Date(now - 2 * 3600000).toISOString(), versions: {}, news: [5092]};
  assert.equal(dispatchPlan({...base, last}).dispatch, false);
  assert.equal(dispatchPlan({...base, last, news: [5093]}).dispatch, true);
  assert.equal(dispatchPlan({...base, last: {...last, at: new Date(now - 1800000).toISOString()}, news: [5093]}).dispatch, false);
});

test('news discovery compares first-party recent event IDs and fails closed without a baseline', async () => {
  const rows = [{id: 5092, type: 'event', publishTime: now - 1000}, {id: 5091, type: 'event', publishTime: now - 1000},
    {id: 1, type: 'event', publishTime: now - 30 * 86400000}, {id: 3, type: 'notice', publishTime: now - 1000}];
  const fetcher = async () => ({ok: true, json: async () => ({code: 0, data: {rows}})});
  assert.deepEqual(await unpublishedNews(fetcher, () => [{name: '5091.json'}], 'main', new Date(now)), [5092]);
  await assert.rejects(unpublishedNews(fetcher, () => [], 'main', new Date(now)), /baseline unavailable/);
  await assert.rejects(unpublishedNews(async () => ({ok: false, status: 503}), () => [], 'main', new Date(now)), /503/);
});

const jo5299 = {
  id: 5299,
  title: 'CONTINGENCY CONTRACT: SEASON #5 BATTLEPLAN OBLITERATION OPEN',
  publishTime: 1796698253706,
  url: 'https://www.arknights.global/news/5299',
  lines: [
    '01 CONTINGENCY CONTRACT: SEASON #5 BATTLEPLAN OBLITERATION OPEN',
    'DURATION: December 10, 2026, 08:00 – December 24, 2026, 03:59 (UTC-7)',
    '02 TARGETED OPERATOR HEADHUNTING OPEN: JOINT OPERATION',
    'DURATION: December 10, 2026, 08:00 – December 24, 2026, 03:59 (UTC-7)',
    'DETAILS: During the event, the Targeted Operator Headhunting, [Joint Operation], opens, and ONLY the following Operators will appear in the 6★ and 5★ Operator List of this Standard Headhunting:',
    '★★★★★★: Lemuen / Vulpisfoglia / Nasti / Nymph',
    '★★★★★: Vetochki / Ripresa / Harmonie / Firewhistle / Kichisei / Fang the Fire-Sharpened',
    'NOTE: This is a [Standard Headhunting].',
  ],
};

const joOperators = [
  ...['Lemuen', 'Vulpisfoglia', 'Nasti', 'Nymph', 'Ulpianus', 'Mantra', 'Narantuya', 'Reed the Flame Shadow'].map((name, i) => ({
    internalName: `char_6_${i}`, name, rarity: 6,
  })),
  ...['Vetochki', 'Ripresa', 'Harmonie', 'Firewhistle', 'Kichisei', 'Fang the Fire-Sharpened', 'Grain Buds', 'Cairn', 'Figurino', 'Cantabile', 'Tippi'].map((name, i) => ({
    internalName: `char_5_${i}`, name, rarity: 5,
  })),
];

test('official Joint Operation notice confirms JO #22 timing, lineup, and regional window idempotently', () => {
  const joNow = Date.parse('2026-12-10T15:50:00Z');
  const jo21 = {
    name: 'Joint Operation #21', pull_type: 'joint', global_date: '2026/08/20–2026/09/03',
    globalPoolId: 'NORM_EN_41_0_3', six_stars: ['Mantra', 'Ulpianus', 'Narantuya', 'Reed the Flame Shadow'],
    five_stars: ['Grain Buds', 'Cairn', 'Harmonie', 'Figurino', 'Cantabile', 'Tippi'],
  };
  const jo22 = {
    name: '[jo] Joint Operation 22', category: 'special', year: 2026, global_date: null,
    banner_image: '/headhunting-banner-images/Joint Operation 22.webp',
    cnPoolId: 'NORM_74_0_5', cn_date: '2026/06/26–2026/07/10', pull_type: 'joint',
    six_stars: ['Nasti', 'Lemuen', 'Vulpisfoglia', 'Nymph'],
    five_stars: ['Ripresa', 'Firewhistle', 'Vetochki', 'Harmonie', 'Kichisei', 'Fang the Fire-Sharpened'],
    four_stars: [], rate_up_six_stars: [], lineupSource: 'wiki',
    global_date_estimated: true, globalLineupPending: true,
  };
  const banners = [jo21, jo22];
  assert.deepEqual(reconcileGlobalEventNotices({ events: [], banners, posts: [jo5299], operators: joOperators, now: joNow }), ['[jo] Joint Operation 22']);
  assert.equal(jo22.global_date, '2026/12/10–2026/12/24');
  assert.equal(jo22.global_date_estimated, false);
  assert.equal(jo22.globalLineupPending, undefined);
  assert.equal(jo22.globalScheduleStatus, 'announced');
  assert.equal(jo22.lineupSource, 'announcement');
  assert.deepEqual(jo22.global_window, {
    startAt: '2026-12-10T15:00:00.000Z',
    endAt: '2026-12-24T11:00:00.000Z',
    timingSource: 'https://www.arknights.global/news/5299',
  });
  assert.deepEqual(jo22.six_stars, ['Nasti', 'Lemuen', 'Vulpisfoglia', 'Nymph']);
  assert.deepEqual(jo22.five_stars, ['Ripresa', 'Firewhistle', 'Vetochki', 'Harmonie', 'Kichisei', 'Fang the Fire-Sharpened']);
  assert.deepEqual(reconcileGlobalEventNotices({ events: [], banners, posts: [jo5299], operators: joOperators, now: joNow }), []);

  const enEvents = {}, enBanners = {};
  applyAnnouncedENWindows(enEvents, enBanners, [], banners);
  assert.deepEqual(enBanners['[jo] Joint Operation 22'], {
    startAt: '2026-12-10T15:00:00.000Z',
    endAt: '2026-12-24T11:00:00.000Z',
    timingSource: 'https://www.arknights.global/news/5299',
    status: 'announced',
  });
});

test('Joint Operation notice advances by edition when Global swaps operators or lacks a CN forecast', () => {
  const joNow = Date.parse('2026-12-10T15:50:00Z');
  const jo21 = { name: 'Joint Operation #21', pull_type: 'joint', globalPoolId: 'NORM_EN_41_0_3', global_date: '2026/08/20–2026/09/03' };
  const jo22Swapped = {
    name: '[jo] Joint Operation 22', category: 'special', pull_type: 'joint', global_date: null,
    cnPoolId: 'NORM_74_0_5', six_stars: ['Ulpianus', 'Lemuen', 'Vulpisfoglia', 'Nymph'],
    five_stars: ['Ripresa', 'Firewhistle', 'Vetochki', 'Harmonie', 'Kichisei', 'Fang the Fire-Sharpened'],
    global_date_estimated: true, globalLineupPending: true,
  };
  assert.deepEqual(reconcileGlobalEventNotices({ events: [], banners: [jo21, jo22Swapped], posts: [jo5299], operators: joOperators, now: joNow }), ['[jo] Joint Operation 22']);
  assert.deepEqual(jo22Swapped.six_stars, ['Lemuen', 'Vulpisfoglia', 'Nasti', 'Nymph']);
  assert.equal(jo22Swapped.lineupSource, 'announcement');

  const withoutForecast = [structuredClone(jo21)];
  assert.deepEqual(reconcileGlobalEventNotices({ events: [], banners: withoutForecast, posts: [jo5299], operators: joOperators, now: joNow }), ['Joint Operation #22']);
  assert.equal(withoutForecast[1].name, 'Joint Operation #22');
  assert.equal(withoutForecast[1].banner_image, '/headhunting-banner-images/Joint Operation 22.webp');
  assert.equal(withoutForecast[1].globalScheduleStatus, 'announced');
});

test('Joint Operation parser handles D URATION typo and rejects bad lineups safely', () => {
  const typoPost = {
    id: 4434,
    url: 'https://www.arknights.global/news/4434',
    publishTime: Date.parse('2026-12-08T02:50:00Z'),
    lines: [
      '02 TARGETED OPERATOR HEADHUNTING OPEN: JOINT OPERATION',
      'D URATION: December 10, 2026, 08:00 – December 24, 2026, 03:59 (UTC-7)',
      '★★★★★★: Lemuen / Vulpisfoglia / Nasti / Nymph',
      '★★★★★: Vetochki / Ripresa / Harmonie / Firewhistle / Kichisei / Fang the Fire-Sharpened',
    ],
  };
  const parsed = globalBannerNotices([typoPost]);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].kind, 'JOINT');
  assert.equal(parsed[0].startAt, '2026-12-10T15:00:00.000Z');

  const badPost = structuredClone(jo5299);
  badPost.lines[5] = '★★★★★★: Lemuen / Vulpisfoglia / Unknown Operator';
  const forecast = {
    name: '[jo] Joint Operation 22', pull_type: 'joint', global_date: null,
    global_date_estimated: true, globalLineupPending: true,
    six_stars: ['Nasti', 'Lemuen', 'Vulpisfoglia', 'Nymph'],
  };
  const issues = [];
  const changes = reconcileGlobalEventNotices({
    events: [],
    banners: [{ name: 'Joint Operation #21', pull_type: 'joint', globalPoolId: 'NORM_EN_41_0_3' }, forecast],
    posts: [badPost],
    operators: joOperators,
    now: Date.parse('2026-12-10T15:50:00Z'),
    onProblem: (_, reason) => issues.push(reason),
  });
  assert.deepEqual(changes, []);
  assert.deepEqual(issues, ['Unreadable Joint Operation lineup']);
  assert.equal(forecast.globalLineupPending, true);
  assert.equal(forecast.globalScheduleStatus, undefined);
});

test('reconcileGlobalClientBanners links EN Joint Operation pools with and without official notices', () => {
  const joNow = Date.parse('2026-12-10T16:00:00Z');
  const jo21 = { name: 'Joint Operation #21', pull_type: 'joint', globalPoolId: 'NORM_EN_41_0_3', global_date: '2026/08/20–2026/09/03' };
  const gachaTable = {
    gachaPoolClient: [
      { gachaPoolId: 'NORM_EN_41_0_3', gachaRuleType: 'NORMAL', gachaPoolName: 'Joint Operation', openTime: Date.parse('2026-08-20T15:00:00Z') / 1000, endTime: Date.parse('2026-09-03T10:59:59Z') / 1000 },
      { gachaPoolId: 'NORM_EN_42_0_8', gachaRuleType: 'NORMAL', gachaPoolName: 'Joint Operation', openTime: Date.parse('2026-12-10T15:00:00Z') / 1000, endTime: Date.parse('2026-12-24T10:59:59Z') / 1000 },
    ],
  };

  // Case A: already confirmed by official EN notice before client pool shipped
  const announced = {
    name: '[jo] Joint Operation 22', category: 'special', pull_type: 'joint',
    global_date: '2026/12/10–2026/12/24', global_date_estimated: false, globalScheduleStatus: 'announced',
    global_window: { startAt: '2026-12-10T15:00:00.000Z', endAt: '2026-12-24T11:00:00.000Z', timingSource: 'https://www.arknights.global/news/5299' },
    six_stars: ['Nasti', 'Lemuen', 'Vulpisfoglia', 'Nymph'],
    five_stars: ['Ripresa', 'Firewhistle', 'Vetochki', 'Harmonie', 'Kichisei', 'Fang the Fire-Sharpened'],
    lineupSource: 'announcement', banner_image: '/headhunting-banner-images/Joint Operation 22.webp',
  };
  const resAnnounced = reconcileGlobalClientBanners({ banners: [structuredClone(jo21), announced], gachaTable, operators: joOperators, clientSource: 'https://example.com/gacha_table.json', posts: [jo5299], now: joNow });
  assert.equal(resAnnounced.changed, true);
  assert.equal(announced.globalPoolId, 'NORM_EN_42_0_8');
  assert.equal(announced.globalScheduleStatus, 'announced');
  assert.equal(announced.global_window.timingSource, 'https://www.arknights.global/news/5299');
  assert.equal(announced.lineupSource, 'announcement');
  assert.equal(announced.banner_image, '/headhunting-banner-images/Joint Operation 22.webp');

  // Case B: EN client pool ships without an official notice -> links via predecessor chain, withholds CN operators
  const forecast = {
    name: '[jo] Joint Operation 22', category: 'special', pull_type: 'joint', cnPoolId: 'NORM_74_0_5',
    global_date: null, global_date_estimated: true, globalLineupPending: true,
    six_stars: ['Nasti', 'Lemuen', 'Vulpisfoglia', 'Nymph'], five_stars: ['Ripresa', 'Firewhistle', 'Vetochki', 'Harmonie', 'Kichisei', 'Fang the Fire-Sharpened'],
    banner_image: '/headhunting-banner-images/Joint Operation 22.webp', lineupSource: 'wiki',
  };
  const resClientOnly = reconcileGlobalClientBanners({ banners: [structuredClone(jo21), forecast], gachaTable, operators: joOperators, clientSource: 'https://example.com/gacha_table.json', posts: [], now: joNow });
  assert.equal(resClientOnly.changed, true);
  assert.equal(forecast.globalPoolId, 'NORM_EN_42_0_8');
  assert.equal(forecast.global_date, '2026/12/10–2026/12/24');
  assert.equal(forecast.globalScheduleStatus, 'datamined');
  assert.equal(forecast.globalLineupPending, true);
  assert.equal(forecast.lineupSource, 'pending');
  assert.deepEqual(forecast.six_stars, []);
  assert.equal(forecast.banner_image, null);
  assert.equal(resClientOnly.quarantine[0].action, 'published-partial');
});

test('Contingency Contract announcement 5299 confirms both event window and Joint Operation #22', () => {
  const ccbNow = Date.parse('2026-12-10T16:00:00Z');
  const ccbEvent = {
    name: 'Contingency Contract Obliteration',
    global: { dateRange: '2026/12/10–2026/12/24', note: 'ESTIMATED Global date, not officially confirmed' },
  };
  const jo21 = { name: 'Joint Operation #21', pull_type: 'joint', globalPoolId: 'NORM_EN_41_0_3', global_date: '2026/08/20–2026/09/03' };
  const jo22 = {
    name: '[jo] Joint Operation 22', category: 'special', pull_type: 'joint',
    global_date: null, global_date_estimated: true, globalLineupPending: true,
    six_stars: ['Nasti', 'Lemuen', 'Vulpisfoglia', 'Nymph'],
    five_stars: ['Ripresa', 'Firewhistle', 'Vetochki', 'Harmonie', 'Kichisei', 'Fang the Fire-Sharpened'],
  };
  const changes = reconcileGlobalEventNotices({
    events: [ccbEvent],
    banners: [jo21, jo22],
    posts: [jo5299],
    operators: joOperators,
    now: ccbNow,
  });
  assert.deepEqual(changes, ['Contingency Contract Obliteration', '[jo] Joint Operation 22']);
  assert.deepEqual(ccbEvent.global, {
    dateRange: '2026/12/10–2026/12/24',
    note: null,
    startAt: '2026-12-10T15:00:00.000Z',
    endAt: '2026-12-24T11:00:00.000Z',
    timingSource: 'https://www.arknights.global/news/5299',
  });
  assert.equal(jo22.globalScheduleStatus, 'announced');
  assert.deepEqual(reconcileGlobalEventNotices({
    events: [ccbEvent],
    banners: [jo21, jo22],
    posts: [jo5299],
    operators: joOperators,
    now: ccbNow,
  }), []);
});

test('My Little Pony confirms the named sign-in campaign independently of its outfit sale and other servers', () => {
  const notice = JSON.parse(fs.readFileSync(new URL('../../data/official-news/global/5332.json', import.meta.url), 'utf8'));
  const name = '[Crossover] Magic and Friendship';
  const campaign = { name, global: { dateRange: '2026/12/17–2027/01/07', note: 'ESTIMATED Global date' } };
  const reconcile = article => reconcileGlobalEventNotices({ events: [campaign], banners: [], posts: [article], now: notice.publishTime });
  assert.deepEqual(reconcile({ ...notice, url: 'https://www.arknights.global/news/9999' }), []);
  assert.deepEqual(reconcile(notice), [name]);
  assert.deepEqual(reconcile(notice), []);
  assert.deepEqual(campaign.global, {
    dateRange: '2026/12/17–2026/12/27', note: null, startAt: '2026-12-17T15:00:00.000Z',
    endAt: '2026-12-27T11:00:00.000Z', timingSource: notice.url,
  });
  const en = {}, jp = {}, kr = {};
  applyAnnouncedENWindows(en, {}, [campaign], []);
  for (const [server, windows] of Object.entries({ en, jp, kr })) applyReviewedEventNotices(server, windows, [campaign]);
  assert.equal(en[name].status, 'announced');
  assert.equal(en[name].timingSource, notice.url);
  assert.equal(en[name].art.url, notice.art[0].url);
  assert.equal(jp[name].status, 'announced');
  assert.equal(jp[name].localName, '魔法と友情');
  assert.equal(jp[name].startAt, '2026-12-17T07:00:00.000Z');
  assert.equal(jp[name].endAt, '2026-12-26T19:00:00.000Z');
  assert.equal(jp[name].timingSource, 'https://www.arknights.jp/news/5331');
  assert.notEqual(jp[name].art.url, en[name].art.url);
  assert.equal(kr[name].status, 'announced');
  assert.equal(kr[name].localName, '우정은 마법');
  assert.equal(kr[name].startAt, '2026-12-17T07:00:00.000Z');
  assert.equal(kr[name].endAt, '2026-12-26T19:00:00.000Z');
  assert.equal(kr[name].timingSource, 'https://ark-kr-static-online-1300509597.yo-star.com/announce/Android/announcement/1435.html');
  assert.notEqual(kr[name].art.url, jp[name].art.url);

  // The KR in-game board names the franchise, while section 01 names the sign-in.
  const board = JSON.parse(fs.readFileSync(new URL('../../data/official-bulletins.json', import.meta.url), 'utf8')).regions.kr;
  const groups = regionalBoardGroups([campaign], [], { events: kr }, board, 'kr')[name];
  assert.deepEqual(groups.map(group => group.id), ['5707']);
  assert.equal(groups[0].source, kr[name].timingSource);
  assert.equal(groups[0].image, kr[name].art.url);

  const shops = JSON.parse(fs.readFileSync(new URL('../../config/regional-shop-windows.json', import.meta.url), 'utf8')).entries;
  const outfits = shops.filter(row => row.server === 'kr' && row.event === name);
  assert.equal(outfits.length, 1);
  assert.equal(outfits[0].source, kr[name].timingSource);
  assert.equal(outfits[0].startAt, kr[name].startAt);
  assert.equal(outfits[0].endAt, '2027-01-06T19:00:00.000Z');
  assert.deepEqual(outfits[0].skinIds, [
    'Blemishine / Kindness and Strength', 'Lin / Knowledge and Magic', 'Narantuya / Honesty and Sincerity',
  ]);
});

test('JP and KR confirm Bolívar Diagnosed and its banner on their own clocks, with the store closing after the stages', () => {
  const event = { name: '[Story Collection] Bolívar Diagnosed' }, banner = { name: 'Deterministic Chaos' };
  for (const [server, host] of [['jp', 'https://ark-jp-static-online.yo-star.com/'], ['kr', 'https://ark-kr-static-online-1300509597.yo-star.com/']]) {
    const events = {}, banners = {};
    applyReviewedEventNotices(server, events, [event], banners, [banner]);
    const window = events[event.name], pool = banners[banner.name];
    assert.deepEqual([window.startAt, window.endAt, window.shopEndAt], ['2026-12-17T07:00:00.000Z', '2026-12-23T19:00:00.000Z', '2026-12-26T19:00:00.000Z']);
    assert.deepEqual([pool.startAt, pool.endAt], ['2026-12-17T07:00:00.000Z', '2026-12-30T19:00:00.000Z']);
    assert.ok(window.status === 'announced' && pool.status === 'announced');
    assert.ok(window.art.url.startsWith(host) && pool.art.url.startsWith(host) && window.art.sha1 !== pool.art.sha1);
  }
  const en = {}, pools = {};
  applyReviewedEventNotices('en', en, [event], pools, [banner]);
  assert.deepEqual([en, pools], [{}, {}], 'Global keeps its own announcement');
});

test('the CCB announcement does not move Joint Operation operators onto the event', () => {
  const eventName = 'Contingency Contract Obliteration';
  const dates = '2026/12/10–2026/12/24';
  const joint = { name: '[jo] Joint Operation 22', pull_type: 'joint', linked_event: eventName, global_date: dates };
  assert.equal(isJointOperation(joint.name), true);
  assert.equal(getBannerForEvent(eventName, dates, [joint]), null);
  const featured = { ...joint, name: 'Featured banner', pull_type: 'featured' };
  assert.equal(getBannerForEvent(eventName, dates, [joint, featured]), featured);
});

const story = JSON.parse(fs.readFileSync(new URL('../../data/official-news/global/5338.json', import.meta.url), 'utf8'));
const storyEvent = () => ({ name: '[Story Collection] Bolívar Diagnosed', activityId: 'act21mini',
  global: { dateRange: '2026/12/24–2026/12/31', note: 'ESTIMATED Global date, not officially confirmed' } });
const featured = () => ({ name: 'Deterministic Chaos', cnPoolId: 'SINGLE_75_0_1', cn_date: '2026/07/10–2026/07/24',
  global_date: '2026/12/24–2027/01/07', global_date_estimated: true, pull_type: 'featured',
  six_stars: ['Aphrissa'], five_stars: ['Pedro', 'Wulfenite'], lineupSource: 'wiki', rate_up_six_stars: [], four_stars: [] });
const cast = ['Aphrissa', 'Pedro', 'Cairn', 'Wulfenite'].map((name, index) => ({ name, rarity: index ? 5 : 6 }));

test('Bolívar Diagnosed separates the inline stage deadline from the shop, banner and outfit deadlines', () => {
  const entry = storyEvent(), pool = featured();
  const args = { posts: [story], events: [entry], banners: [pool], operators: cast, now: story.publishTime };
  assert.deepEqual(reconcileGlobalEventNotices(args), [entry.name, pool.name]);
  assert.deepEqual(entry.global, { dateRange: '2026/12/17–2026/12/24', note: null, startAt: '2026-12-17T15:00:00.000Z',
    endAt: '2026-12-24T11:00:00.000Z', shopEndAt: '2026-12-27T11:00:00.000Z', timingSource: story.url });
  assert.deepEqual(pool.global_window, { startAt: entry.global.startAt, endAt: '2026-12-31T11:00:00.000Z', timingSource: story.url });
  assert.equal(pool.global_date_estimated, false);
  assert.deepEqual(pool.five_stars, ['Pedro', 'Cairn']);
  assert.equal(pool.lineupSource, 'announcement');
  assert.deepEqual(reconcileGlobalEventNotices(args), []);
  const en = {}, banners = {};
  applyAnnouncedENWindows(en, banners, [entry], [pool]);
  assert.equal(en[entry.name].activityId, 'act21mini');
  assert.equal(banners[pool.name].status, 'announced');
  const skins = JSON.parse(fs.readFileSync(new URL('../../data/skins.json', import.meta.url), 'utf8'));
  const sales = englishNoticeSkinWindows([story], skins);
  assert.deepEqual(sales.map(sale => sale.skinIds.length), [4, 11]);
  assert.ok(sales.every(sale => !sale.estimated && sale.startAt === entry.global.startAt && sale.endAt === pool.global_window.endAt));
  const stores = { [entry.name]: { region: 'CN', stores: [{ name: '全息修复仪', currency: '猎犬食糜', items: [{ quantity: 3 }] }] } };
  applyStoryStoreLabels([entry], stores, [story]);
  assert.deepEqual(stores[entry.name], { region: 'CN', stores: [{ name: 'Holographic Restorer', currency: 'Undigested Chyme', items: [{ quantity: 3 }] }] });
  stores[entry.name].stores[0].currency = 'Keep';
  entry.global.shopEndAt = entry.global.endAt;
  applyStoryStoreLabels([entry], stores, [story]);
  assert.equal(stores[entry.name].stores[0].currency, 'Keep');
});

test('an unreadable inline stage time cannot confirm the shop close and unknown rate-ups cannot replace a lineup', () => {
  const bad = structuredClone(story);
  bad.lines[1] = 'EVENT STAGES DURATION: unreadable';
  assert.equal(eventNoticeWindow(bad), null);
  bad.lines[1] = 'EVENT STAGES DURATION:';
  assert.equal(eventNoticeWindow(bad), null);
  const pool = featured(), issues = [];
  reconcileGlobalEventNotices({ events: [], banners: [pool], posts: [story], now: story.publishTime,
    operators: cast.filter(op => op.name !== 'Cairn'), onProblem: (_, reason) => issues.push(reason) });
  assert.deepEqual(pool.five_stars, ['Pedro', 'Wulfenite']);
  assert.equal(pool.lineupSource, 'wiki');
  assert.deepEqual(issues, ['Unresolved featured lineup']);
});

test('the EN featured lineup survives the next CN forecast import', () => {
  const pool = featured();
  reconcileGlobalEventNotices({ events: [], banners: [pool], posts: [story], now: story.publishTime, operators: cast });
  const empty = { activity: { basicInfo: {} }, gacha: { gachaPoolClient: [] } };
  const client = { gachaPoolId: pool.cnPoolId, gachaPoolName: '确定混沌', gachaRuleType: 'SINGLE',
    openTime: Date.parse('2026-07-10T04:00:00Z') / 1000, endTime: Date.parse('2026-07-23T20:00:00Z') / 1000 };
  const row = { type: 'special', name: pool.name, cnstart: '2026/07/10', cnend: '2026/07/24', operators: 'Aphrissa, Pedro, Wulfenite' };
  const result = reconcileCalendars({ events: [], banners: [pool], operators: cast, cn: { ...empty, gacha: { gachaPoolClient: [client] } },
    en: empty, eventRows: [], bannerRows: [row], announced: { events: [], banners: [] }, now: story.publishTime });
  assert.equal(result.banners.length, 1);
  assert.deepEqual(result.banners[0].five_stars, ['Pedro', 'Cairn']);
  assert.equal(result.banners[0].lineupSource, 'announcement');
});

test('a same-day sign-in campaign does not inherit another event’s featured banner', () => {
  const owner = storyEvent().name, other = '[Crossover] Magic and Friendship';
  const linked = { ...featured(), linked_event: owner, global_date: '2026/12/17–2026/12/31', global_date_estimated: false };
  const unlinked = { ...linked, name: 'Another banner', linked_event: null };
  const dates = '2026/12/17–2026/12/27';
  assert.equal(getBannerForEvent(owner, '2026/12/17–2026/12/24', [linked]), linked);
  assert.equal(getBannerForEvent(other, dates, [linked]), null);
  assert.equal(getBannerForEvent(other, dates, [unlinked]), unlinked);
  assert.equal(getBannerForEvent(other, dates, [linked, unlinked]), null);
});
