import os from 'node:os';
import path from 'node:path';
// @ts-expect-error Node import scripts are plain JavaScript.
import { globalTimingProjections, projectGlobalTiming } from '../sync/project-global-timing.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
// @ts-expect-error Plain Node ingestion.
import { boardOpening, englishNoticeSkinWindows, eventActivity, regionalCrisisEvent, noticeOpening, noticeSkinWindows, buildRegionalSchedule, dataminedGlobal, keepShowcaseWindow, moduleShowcaseWindow, rerunMedalWindow } from '../sync/sync-regional-schedules.mjs';

/*
 * What the regional ingestion reads out of each client's own notices and in-game board
 * (scripts/sync/sync-regional-schedules.mjs). The application reads the schedules this
 * writes and holds that side (arkpedia-app scripts/tests/test-regional-schedules.ts and
 * test-outfit-windows.ts).
 */
const time = { startAt: '2026-10-14T07:00:00.000Z', endAt: '2026-10-27T19:00:00.000Z', timingSource: 'https://www.arknights.jp/news/4805', status: 'announced' };

test('a named regional announcement corrects maintenance preloading without shifting a closing date', () => {
  const client = { ...time, startAt: '2026-10-14T02:00:00.000Z', localName: '約諾' };
  const notices = [{ title: '約諾', publishTime: Date.parse('2026-10-09T00:00Z'), url: time.timingSource, lines: ['2026年10月14日（水）16:00 ~ 2026年10月28日（水）3:59'] }];
  assert.equal(noticeOpening(client, notices, 'jp').startAt, time.startAt);
  assert.equal(noticeOpening(client, notices, 'jp').endAt, time.endAt);
  assert.equal(noticeOpening(client, [{ ...notices[0], title: '別のイベント', lines: ['2026年10月14日（水）16:00'] }], 'jp').startAt, client.startAt);
  assert.equal(noticeOpening(client, [{ ...notices[0], lines: [...notices[0].lines, '2026年10月14日（水）17:00'] }], 'jp').startAt, client.startAt);
  const korean = { ...client, localName: '서약' };
  assert.equal(noticeOpening(korean, [{ ...notices[0], title: '한정 헤드헌팅 서약', lines: ['10월 14일(수) 16:00 부터 개방'] }], 'kr').startAt, time.startAt);
});

test('a JP Contingency Contract event uses its season and matching first-party notice', () => {
  const event = { name: 'Contingency Contract Obliteration', crisisSeasonId: 'crisis_v2_season_5_1' };
  const seasons = { crisis_v2_season_5_1: { name: '作戦コード「澄墨」', startTs: 1796886000, endTs: 1798052399 } };
  const source = 'https://example.test/jp/crisis_v2_table.json';
  const notice = {
    title: '危機契約#5 作戦コード「澄墨」',
    url: 'https://www.arknights.jp/news/5298',
    publishTime: Date.parse('2026-12-08T00:00Z'),
    lines: ['▼イベント開催期間', '2026年12月10日（木）16:00 ~ 2026年12月24日（木）3:59'],
  };
  const window = { startAt: '2026-12-10T07:00:00.000Z', endAt: '2026-12-23T19:00:00.000Z' };
  assert.deepEqual(regionalCrisisEvent(event, seasons, [notice], 'jp', source), {
    ...window, localName: notice.title, status: 'announced', timingSource: notice.url,
  });
  assert.deepEqual(regionalCrisisEvent(event, seasons, [{ ...notice, title: 'Equipment update' }], 'jp', source), {
    ...window, localName: '作戦コード「澄墨」', timingSource: source,
  });
  assert.equal(regionalCrisisEvent({ ...event, crisisSeasonId: 'other' }, seasons, [notice], 'jp', source), null);
});

test('the KR crisis notice keeps its season heading and shorter in-game board match name', () => {
  const event = { name: 'Contingency Contract Obliteration', crisisSeasonId: 'crisis_v2_season_5_1' };
  const seasons = { crisis_v2_season_5_1: { name: '적묵 작전', startTs: 1796886000, endTs: 1798052399 } };
  const notice = {
    title: "위기 협약 시즌 #5 [적묵 작전] / '연합작전' 이벤트 헤드헌팅",
    url: 'https://cafe.naver.com/f-e/cafes/29703924/articles/1251079',
    publishTime: Date.parse('2026-12-08T00:00Z'),
    lines: ['이벤트 기간: 12월 10일 16:00 ~ 12월 24일 03:59'],
  };
  assert.deepEqual(regionalCrisisEvent(event, seasons, [notice], 'kr', 'https://example.test/kr/crisis_v2_table.json'), {
    startAt: '2026-12-10T07:00:00.000Z', endAt: '2026-12-23T19:00:00.000Z',
    localName: '위기 협약 시즌 #5 [적묵 작전]', boardName: '적묵 작전', status: 'announced', timingSource: notice.url,
  });
});

test('the in-game board confirms a JP/KR banner by pool id on its opening day, and never moves a date', () => {
  // DOUBLE_JP_41_0_9 opens 2026-10-08T19:00Z, 04:00 on the 9th in Japan and Korea.
  const client = { startAt: '2026-10-08T19:00:00.000Z', endAt: '2026-10-22T19:00:00.000Z', timingSource: 'gacha_table.json', poolId: 'DOUBLE_JP_41_0_9', localName: '常設', status: 'datamined' };
  const item = { id: '2095', kind: 'banner', title: '常設スカウト 10.9更新', displayDate: '2026-10-09', poolId: 'DOUBLE_JP_41_0_9', firstSeen: '2026-10-18' };
  const page = { id: '1426', group: 'ACTIVITY', title: '常設スカウト 10.9更新', date: '2026-10-09', url: 'https://ark-jp-static-online.yo-star.com/announce/Android/announcement/1426.html', firstSeen: '2026-10-18' };
  const confirmed = boardOpening(client, { bulletins: [item], notices: [page] }, 'jp');
  assert.deepEqual(confirmed, { ...client, status: 'announced', timingSource: page.url });
  assert.equal(boardOpening(client, { bulletins: [item], notices: [] }, 'jp').timingSource, 'ingame-board:jp/2095', 'the board item when no page matches');
  assert.equal(boardOpening(client, { bulletins: [{ ...item, displayDate: '2026-10-10' }] }, 'jp'), client, 'a board date on another day is left for review');
  assert.equal(boardOpening(client, { bulletins: [item, { ...item, id: '9', displayDate: '2026-10-08' }] }, 'jp'), client, 'two board dates are ambiguous');
  assert.equal(boardOpening(client, { bulletins: [{ ...item, poolId: 'DOUBLE_JP_41_0_8' }] }, 'jp'), client, 'another pool');
  assert.equal(boardOpening(client, { bulletins: [{ ...item, kind: 'event' }] }, 'jp'), client, 'only banner items');
  assert.equal(boardOpening(client, null, 'jp'), client);
  const announced = { ...client, startAt: '2026-10-09T07:00:00.000Z', timingSource: 'https://www.arknights.jp/news/1', status: 'announced' };
  assert.equal(boardOpening(announced, { bulletins: [item] }, 'jp'), announced, "a notice's exact time stands");
  const korean = { ...client, poolId: 'DOUBLE_KR_41_0_9' };
  assert.equal(boardOpening(korean, { bulletins: [{ ...item, poolId: 'DOUBLE_KR_41_0_9' }] }, 'kr').status, 'announced');
  for (const result of [confirmed, boardOpening(korean, { bulletins: [{ ...item, poolId: 'DOUBLE_KR_41_0_9' }] }, 'kr')]) {
    assert.equal(result.startAt, client.startAt);
    assert.equal(result.endAt, client.endAt);
  }
});

test('shop extraction uses the sale paragraph and OP inventory, not an earlier login or stage deadline', () => {
  const skins = [{ skinId: 'paid', model: 'A', name: 'Sale', howToObtain: 'Outfit Store ( 24 Originite Prime )' }, { skinId: 'free', model: 'B', name: 'Login', howToObtain: 'Login Event' }];
  const tables = { skin: { charSkins: { paid: { isBuySkin: true, displaySkin: { skinName: '販売服', getTime: Date.parse(time.startAt) / 1000 } }, free: { isBuySkin: true, displaySkin: { skinName: '無料服' } } } } };
  const notices = [{ title: 'Notice', url: time.timingSource, publishTime: Date.parse('2026-10-09T00:00Z'), lines: ['ログイン報酬「無料服」', '2026年10月14日（水）16:00 ~ 2026年10月28日（水）3:59', '「販売服」 A専用コーデ', '▼販売期間', '2026年10月14日（水）16:00 ~ 2026年11月11日（水）3:59'] }];
  const [shop] = noticeSkinWindows(notices, tables, skins, 'jp');
  assert.deepEqual(shop.skinIds, ['A / Sale']);
  assert.equal(shop.endAt, '2026-11-10T19:00:00.000Z');
});

test("a rerun never takes its original's run of the shared activity, which the client table still holds", () => {
  // act42side as the client has it: the 2025 run, which "[Rerun] ... Rerun" folds onto by name.
  const english = { act42side: { name: "The Masses' Travels", endTime: Date.parse('2025-11-04T10:59:59Z') / 1000 } };
  const original = { name: "[Side Story – Celebration] The Masses' Travels", global: { dateRange: '2025/10/14–2025/11/04', note: null } };
  const rerun = { name: "[Rerun] The Masses' Travels Rerun", activityId: 'act42sre', global: { dateRange: '2026/11/05–2026/11/15', note: 'ESTIMATED Global date, not officially confirmed' } };
  assert.equal(eventActivity(original, english), 'act42side');
  assert.equal(eventActivity(rerun, english), null, 'a year before its own Global close');
  assert.equal(eventActivity({ ...rerun, global: { dateRange: null, note: null } }, english), null, 'a rerun without a Global date');
  assert.equal(eventActivity({ ...rerun, global: { dateRange: '2025/10/14–2025/11/04', note: null } }, english), 'act42side', 'the run it has');
});

test('ingestion rejects truncated regional inputs instead of manufacturing schedules', () => {
  assert.throws(() => buildRegionalSchedule({ server: 'jp', tables: {}, english: {}, events: [], banners: [], skins: [], stages: [], contents: {}, base: 'https://example.test' }), /Incomplete jp/);
});

test('English official openings also outrank maintenance preloading at the same close', () => {
  const client = { ...time, startAt: '2026-10-14T12:00:00.000Z', endAt: '2026-10-28T11:00:00.000Z', localName: 'Critical Phase Transition' };
  const notices = [{ title: 'Main Theme Episode 17: Critical Phase Transition', publishTime: Date.parse('2026-10-09T00:00Z'), url: 'https://www.arknights.global/news/4814', lines: ['OPEN TIME: October 14, 2026, 08:00 (UTC-7)'] }];
  assert.equal(noticeOpening(client, notices, 'en').startAt, '2026-10-14T15:00:00.000Z');
  assert.equal(noticeOpening(client, notices, 'en').endAt, client.endAt);
});

test("Global's official post lists its Outfit Store sales, read as windows by outfit", () => {
  // News post 4814 (Critical Phase Transition, 2026-10-14), shortened to two outfits a section.
  const post = { title: 'MAIN THEME EPISODE 17: CRITICAL PHASE TRANSITION', url: 'https://www.arknights.global/news/4814', lines: [
    '10 ITERATION PROVIDENT SERIES & BLOODLINE OF COMBAT COLLECTION NEW ARRIVALS AT THE OUTFIT STORE',
    'DURATION: October 14, 2026, 08:00 - November 11, 2026, 03:59 (UTC-7)',
    'DETAILS: The following new Outfits will be available at the Outfit Store, including:',
    'Iteration Provident Series - The Spirit Farer for Nowell',
    'Iteration Provident Series - Stranded in Utopia for Haruka',
    '11 RE-EDITION OUTFITS AT THE OUTFIT STORE',
    'DURATION: October 14, 2026, 08:00 - November 11, 2026, 03:59 (UTC-7)',
    'DETAILS: The following Re-edition Outfits will be available at the Outfit Store, including:',
    'Test Collection - Glory of the Devout for Archetto',
    '12 LIMITED-TIME PACKS AVAILABLE',
    'Iteration Provident Series - Red Countess for Skadi the Corrupting Heart',
  ] };
  const store = 'Outfit Store ( 18 Originite Prime )';
  const skins = [
    { model: 'Nowell', name: 'The Spirit-Farer', series: 'Iteration Provident', howToObtain: store },
    { model: 'Haruka', name: 'Stranded In Utopia', series: 'Iteration Provident', howToObtain: store },
    { model: 'Archetto', name: 'Glory to the Devout', series: 'Test Collection', howToObtain: store },
    { model: 'Archetto', name: 'Publicity Strategy', series: 'Shining Steps', howToObtain: store },
    { model: 'Skadi the Corrupting Heart', name: 'Red Countess', series: 'Iteration Provident', howToObtain: store },
  ];
  const windows = englishNoticeSkinWindows([post], skins);
  assert.deepEqual(windows.map((w: { label: string; newRelease: boolean; startAt: string; endAt: string; skinIds: string[] }) => [w.label, w.newRelease, w.startAt, w.endAt, w.skinIds]), [
    ['New outfits', true, '2026-10-14T15:00:00.000Z', '2026-11-11T11:00:00.000Z', ['Haruka / Stranded In Utopia', 'Nowell / The Spirit-Farer']],
    ['Returning outfits', false, '2026-10-14T15:00:00.000Z', '2026-11-11T11:00:00.000Z', ['Archetto / Glory to the Devout']],
  ], 'a reworded name matches by operator and series; an unknown outfit and a later section\'s line are left out');
});


test('Masses rerun: a singular arrival and yearless dates use the shop section, not stage close', () => {
  const post = JSON.parse(fs.readFileSync('scripts/tests/fixtures/official-news/5045.json', 'utf8'));
  const skin = { skinId: 'char_4194_rmixer@boc#12', model: 'Sankta Miksaparato', name: 'Caelum Aeternum', series: 'Bloodline of Combat', howToObtain: 'Outfit Store ( 18 Originite Prime )' };
  const problems: unknown[] = [];
  const [shop] = englishNoticeSkinWindows([post], [skin], { onProblem: (problem: unknown) => problems.push(problem) });
  assert.deepEqual(problems, []);
  assert.deepEqual(shop.skinIds, ['Sankta Miksaparato / Caelum Aeternum']);
  assert.equal(shop.startAt, '2026-11-05T15:00:00.000Z');
  assert.equal(shop.endAt, '2026-11-19T11:00:00.000Z');
  assert.equal(shop.newRelease, true);
  assert.equal(shop.estimated, false);
  assert.equal(shop.source, post.url);
  const preloaded = { startAt: '2026-11-05T12:00:00.000Z', endAt: '2026-11-15T11:00:00.000Z', localName: "The Masses' Travels - Rerun" };
  const event = noticeOpening(preloaded, [post], 'en');
  assert.equal(event.startAt, shop.startAt);
  assert.equal(event.endAt, preloaded.endAt, 'the stage and shop have different deadlines');
  assert.equal(event.timingSource, shop.source, 'both resolve from the same first-party notice');
});

test('an unreadable shop or unresolved inventory is reported instead of publishing a partial batch', () => {
  const post = JSON.parse(fs.readFileSync('scripts/tests/fixtures/official-news/5045.json', 'utf8'));
  for (const broken of [post, { ...post, lines: post.lines.map((line: string) => line.replace('NEW ARRIVAL AT', 'SALE AT')) }]) {
    const problems: { reason: string }[] = [];
    assert.deepEqual(englishNoticeSkinWindows([broken], [], { onProblem: (problem: { reason: string }) => problems.push(problem) }), []);
    assert.equal(problems.length, 1);
    assert.match(problems[0].reason, /Unresolved outfit|Unrecognised outfit-shop heading/);
  }
});


test('EN stages and farming project the same authoritative regional clocks', () => {
  const corrected = { contents: { act42sre: [1793890800, 1794740400] }, farming: [{ stage: 'MT-8', startAt: '2026-11-05T15:00:00.000Z', endAt: '2026-11-15T11:00:00.000Z' }] };
  const previous = { act42sre: [1, 2], cnFuture: [3, 4] };
  const result = globalTimingProjections(previous, { version: 1, drops: [] }, corrected);
  assert.deepEqual(result.contentWindows.act42sre, corrected.contents.act42sre);
  assert.deepEqual(result.contentWindows.cnFuture, [3, 4]);
  assert.deepEqual(result.eventFarming, { version: 1, drops: corrected.farming });
  assert.deepEqual(previous.act42sre, [1, 2], 'projection does not mutate its input');
});


test('the full refresh publishes Global timing after all current inputs', () => {
  const refresh = fs.readFileSync('scripts/sync/refresh-stage-data.sh', 'utf8');
  const imports = fs.readFileSync('scripts/content/run-imports.sh', 'utf8');
  assert.match(refresh, /^stage global-timing --needs content-windows,event-farming,regional-schedules --/m);
  assert.doesNotMatch(imports, /^stage (?:event-farming|content-windows|global-timing) --/m);
});

test('a failed Global reconciliation retains both compatibility records', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkpedia-global-timing-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'data'));
  fs.mkdirSync(path.join(root, '.cache/prepared-inputs/global-timing'), { recursive: true });
  const write = (name: string, value: unknown) => fs.writeFileSync(path.join(root, name), JSON.stringify(value));
  const read = (name: string) => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
  write('data/content-windows.json', { current: [1, 2] });
  write('data/event-farming.json', { source: { stageSha256: 'old' }, drops: ['old'] });
  write('.cache/prepared-inputs/global-timing/ready.json', false);
  write('.cache/prepared-inputs/global-timing/content-windows.json', { current: [3, 4], forecast: [5, 6] });
  write('.cache/prepared-inputs/global-timing/event-farming.json', { source: { stageSha256: 'new' }, drops: ['raw'] });
  write('data/regional-schedules.json', { servers: { en: { contents: { current: [7, 8] }, farming: ['corrected'] } } });
  assert.throws(() => projectGlobalTiming(root), /retain published Global timing/);
  assert.deepEqual(read('data/content-windows.json'), { current: [1, 2] });
  assert.deepEqual(read('data/event-farming.json'), { source: { stageSha256: 'old' }, drops: ['old'] });
  write('.cache/prepared-inputs/global-timing/ready.json', true);
  projectGlobalTiming(root);
  assert.deepEqual(read('data/content-windows.json'), { current: [7, 8], forecast: [5, 6] });
  assert.deepEqual(read('data/event-farming.json'), { source: { stageSha256: 'new' }, drops: ['corrected'] });
});

test('My Little Pony collab outfits stay on sale after sign-in ends, across New Year', () => {
  const article = JSON.parse(fs.readFileSync('data/official-news/global/5332.json', 'utf8'));
  const skins = JSON.parse(fs.readFileSync('data/skins.json', 'utf8'));
  const sales = englishNoticeSkinWindows([article], skins);
  assert.equal(sales.length, 1);
  assert.equal(sales[0].startAt, '2026-12-17T15:00:00.000Z');
  assert.equal(sales[0].endAt, '2027-01-07T11:00:00.000Z');
  assert.equal(sales[0].newRelease, true);
  assert.deepEqual(sales[0].skinIds, ['Blemishine / Kindness and Strength', 'Lin / Knowledge and Magic', 'Narantuya / Honesty and Sincerity']);
});

test('Amiya birthday shop keeps the Caster debut separate from Guard and Medic reruns on every server', () => {
  const read = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'));
  const post = read('data/official-news/global/5436.json');
  const skins = read('data/skins.json');
  const arrivals = ['Amiya / Rippling Moonlight', 'Ascalon / Upon Pavilions of Jade', 'Logos / Under Wings of Shadow'];
  const returns = ['Amiya (Guard) / In A Myriad of Universes', 'Amiya (Medic) / Solo Around The World', 'Rosmontis / An Airy Dream', 'Zuo Le / Quiet Move'];
  const sales = englishNoticeSkinWindows([post], skins, { onProblem: ({ reason }: { reason: string }) => assert.fail(reason) });
  const { servers } = read('data/regional-schedules.json');
  const startAt = '2026-12-23T12:30:00.000Z';
  for (const server of ['en', 'jp', 'kr']) {
    const shops = servers[server].skinWindows.filter((w: { startAt: string }) => w.startAt === startAt);
    assert.equal(shops.length, 2);
    if (server === 'en') assert.deepEqual(shops, sales);
    for (const shop of shops) {
      assert.equal(shop.endAt, server === 'en' ? '2027-01-20T11:00:00.000Z' : '2027-01-19T19:00:00.000Z');
      assert.equal(shop.estimated, false);
      assert.deepEqual(shop.skinIds, shop.newRelease ? arrivals : returns);
    }
  }
  const withoutCaster = skins.filter((skin: { skinId: string }) => skin.skinId !== 'char_002_amiya@sale#21');
  assert.deepEqual(englishNoticeSkinWindows([post], withoutCaster), [sales[1]], 'an incomplete debut lineup cannot borrow another form or suppress reruns');
});

test('separate collab sale headings distinguish new and returning outfits in the same window', () => {
  const article = JSON.parse(fs.readFileSync('data/official-news/global/2750.json', 'utf8'));
  const skins = JSON.parse(fs.readFileSync('data/skins.json', 'utf8'));
  const sales = englishNoticeSkinWindows([article], skins);
  assert.equal(sales.length, 2);
  assert.equal(sales[0].newRelease, true);
  assert.equal(sales[1].newRelease, false);
  assert.equal(sales[0].skinIds.length, 3);
  assert.equal(sales[1].skinIds.length, 3);
});

// The Masses' Travels medals as the EN client shipped them on 2026-10-14 (medal_table.json), three
// weeks before the rerun was announced: a TEMP window closing the second before the rerun opened
// (2026-11-05 15:00 UTC) and a PERM window from its shop close (2026-11-19 11:00 UTC).
const massesMedals = { medalList: [
  { medalId: 'medal_activity_42side_01', expireTimes: [{ start: 1762858800, end: 1793890799, type: 'TEMP' }, { start: 1795086000, end: -1, type: 'PERM' }] },
  { medalId: 'medal_hidden_42side_01', expireTimes: [{ start: -1, end: 1762858800, type: 'INIT' }, { start: 1762858800, end: 1793890799, type: 'TEMP' }, { start: 1795086000, end: -1, type: 'PERM' }] },
  { medalId: 'medal_activity_24side_01', expireTimes: [{ start: 1695898800, end: 1796050799, type: 'TEMP' }, { start: 1797246000, end: -1, type: 'PERM' }] },
] };
const medalSource = 'https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/0123456789abcdef0123456789abcdef01234567/en/gamedata/excel/medal_table.json';
const massesRerun = { name: "[Rerun] The Masses' Travels Rerun", activityId: 'act42sre', global: { dateRange: null, note: 'Global release unannounced' } };

test("a scheduled rerun's window is read from its original's medals, as the client ran it", () => {
  // The rerun as the client then listed it: act42sre 2026-11-05 15:00 to 2026-11-15 10:59:59 UTC,
  // shop to 2026-11-19 10:59:59.
  assert.deepEqual(rerunMedalWindow(massesRerun, massesMedals, medalSource), {
    startAt: '2026-11-05T15:00:00.000Z', endAt: '2026-11-15T11:00:00.000Z', shopEndAt: '2026-11-19T11:00:00.000Z',
    timingSource: medalSource, status: 'datamined', activityId: 'act42sre', signal: 'medal-expiry',
  });
  assert.equal(rerunMedalWindow({ ...massesRerun, activityId: 'act24sre' }, massesMedals, medalSource)?.startAt, '2026-11-30T15:00:00.000Z');
});

test('the medals date a rerun only by its own activity id, and only with both ends of the window', () => {
  assert.equal(rerunMedalWindow({ ...massesRerun, activityId: 'act42side' }, massesMedals, medalSource), null, 'an original');
  assert.equal(rerunMedalWindow({ ...massesRerun, activityId: undefined }, massesMedals, medalSource), null, 'no id: never by name');
  assert.equal(rerunMedalWindow({ ...massesRerun, activityId: 'act4sre' }, massesMedals, medalSource), null, 'act4 is not act42');
  assert.equal(rerunMedalWindow(massesRerun, undefined, medalSource), null, 'no medal table');
  const noShop = { medalList: massesMedals.medalList.map(medal => ({ ...medal, expireTimes: medal.expireTimes.filter(row => row.type !== 'PERM') })) };
  assert.equal(rerunMedalWindow(massesRerun, noShop, medalSource), null, 'no shop close, no end');
});

test("a medal window dates the Global record only while nothing else does, and leaves it when the medals drop it", () => {
  const time = rerunMedalWindow(massesRerun, massesMedals, medalSource);
  const filled = dataminedGlobal(massesRerun.global, time);
  assert.deepEqual(filled, { dateRange: '2026/11/05–2026/11/15', note: null, startAt: time.startAt, endAt: time.endAt, shopEndAt: time.shopEndAt, timingSource: medalSource });
  assert.equal(dataminedGlobal(filled, time), null, 'the same window again: no rewrite');
  assert.equal(dataminedGlobal(filled, { ...time, timingSource: medalSource.replace('0123', '4567') }), null, 'a new pin alone: no rewrite');
  const announced = { dateRange: '2026/11/05–2026/11/15', startAt: time.startAt, endAt: time.endAt, timingSource: 'https://www.arknights.global/news/5100', note: null };
  assert.equal(dataminedGlobal(announced, time), null, 'never over an announcement');
  assert.equal(dataminedGlobal(announced, undefined), null, 'nor clears one');
  assert.equal(dataminedGlobal(massesRerun.global, { ...time, status: 'announced' }), null, 'an announced window that kept the medal fields');
  assert.deepEqual(dataminedGlobal(filled, undefined), { dateRange: null, note: 'Global release unannounced' }, 'medals no longer carry it');
  // The calendars' own guess for this rerun on 2026-10-14 (data/events): replaced, and kept.
  const guessed = { dateRange: '2026/11/05–2026/11/15', note: 'ESTIMATED Global date, not officially confirmed' };
  const upgraded = dataminedGlobal(guessed, time);
  assert.equal(upgraded.startAt, time.startAt);
  assert.equal(upgraded.note, null);
  assert.deepEqual(upgraded.priorEstimate, guessed);
  assert.deepEqual(dataminedGlobal(upgraded, undefined), guessed, 'the guess comes back when the medals drop the window');
  assert.equal(dataminedGlobal({ dateRange: '2026/11/05–2026/11/15', note: null }, time), null, 'a date with no estimate note is not a guess');
  const client = { ...filled, timingSource: medalSource.replace('medal_table', 'activity_table') };
  assert.equal(dataminedGlobal(client, undefined), null, "the client's own activity window is the event-windows stage's");
});

test("a regional build dates an unlisted rerun from the medals, and the rerun's own activity outranks them", () => {
  const activity = { basicInfo: Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`act${900 + i}x`, { name: `Filler ${i}`, startTime: 1700000000, endTime: 1700086399 }])) };
  const tables = {
    activity, medal: massesMedals,
    gacha: { gachaPoolClient: Array.from({ length: 100 }, (_, i) => ({ gachaPoolId: `POOL_${i}`, openTime: 1700000000, endTime: 1700086399 })) },
    zone: { weeklyAdditionInfo: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`weekly_${i}`, { daysOfWeek: [1] }])), zoneValidInfo: {} },
    stage: { stages: Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`s_${i}`, { stageType: 'MAIN' }])) },
    campaign: {}, climb_tower: {}, crisis_v2: {}, checkin: {}, skin: {}, sandbox_perm: {},
  };
  const listedActivity = { ...activity, basicInfo: { ...activity.basicInfo, act42sre: { name: "The Masses' Travels - Rerun", startTime: 1793890800, endTime: 1794743999 } } };
  const build = (server, withRow = false) => buildRegionalSchedule({
    server, tables: withRow ? { ...tables, activity: listedActivity } : tables,
    english: { activity: withRow ? listedActivity : activity, item: { items: {} } }, events: [massesRerun], banners: [], skins: [], stages: [], contents: {}, base: 'https://example.test/excel',
  });
  assert.equal(build('en').events[massesRerun.name].signal, 'medal-expiry');
  assert.equal(build('jp').events[massesRerun.name].status, 'datamined', 'every server reads its own medals');
  const listed = build('en', true).events[massesRerun.name];
  assert.equal(listed.signal, undefined);
  assert.equal(listed.timingSource, 'https://example.test/excel/activity_table.json');
});

// The tables of 2026-12-17: the newest modules EN and JP show, the batch before them, and China's
// own run of the same modules, whose showcase ended as Till the Lands Become an Orange opened there.
const showcase = {
  en: { equipDict: { uniequip_002_aphris: { uniEquipGetTime: 1797508800, uniEquipShowEnd: 1799679600 }, uniequip_003_blaze2: { uniEquipGetTime: 1797508800, uniEquipShowEnd: 1799679600 }, uniequip_002_old: { uniEquipGetTime: 1794841200, uniEquipShowEnd: 1797508800 }, uniequip_001_amiya: { uniEquipShowEnd: -1 } } },
  jp: { equipDict: { uniequip_002_aphris: { uniEquipGetTime: 1797472800, uniEquipShowEnd: 1799650800 }, uniequip_003_blaze2: { uniEquipGetTime: 1797472800, uniEquipShowEnd: 1799650800 } } },
};
const china = {
  uniequip: { equipDict: { uniequip_002_aphris: { uniEquipShowEnd: 1785538800 }, uniequip_003_blaze2: { uniEquipShowEnd: 1785538800 }, uniequip_002_old: { uniEquipShowEnd: 1783656000 } } },
  activity: { basicInfo: {
    act53side: { startTime: 1785538800, endTime: 1787342399, rewardEndTime: 1787947199 },
    act60sign: { startTime: 1785538800, endTime: 1787342399, rewardEndTime: 1787342399 },
    act21mini: { startTime: 1783656000, endTime: 1784231999, rewardEndTime: 1784491199 },
  } },
};
const uniequipSource = medalSource.replace('medal_table', 'uniequip_table');
const orange = { name: '[Side Story – Carnival] Till the Lands Become an Orange', activityId: 'act53side', cn: { dateRange: '2026/08/01–2026/08/22' },
  global: { dateRange: '2027/01/17–2027/02/06', note: 'as the 2026 Summer Carnival event (estimated Global date, not officially confirmed)' } };
const ask = (over = {}) => moduleShowcaseWindow({ server: 'en', modules: showcase.en, china, source: uniequipSource, activities: { act21mini: { startTime: 1797508800 } }, ...over });

test("the next major event is dated from the newest modules' showcase and named by China's run of them", () => {
  assert.deepEqual(ask(), { activityId: 'act53side', window: {
    startAt: '2027-01-11T15:00:00.000Z', endAt: '2027-02-01T11:00:00.000Z', shopEndAt: '2027-02-08T11:00:00.000Z',
    timingSource: uniequipSource, status: 'datamined', activityId: 'act53side', signal: 'module-showcase' } });
  const { window: jp } = ask({ server: 'jp', modules: showcase.jp })!;
  assert.deepEqual([jp.startAt, jp.endAt, jp.shopEndAt], ['2027-01-11T07:00:00.000Z', '2027-01-31T19:00:00.000Z', '2027-02-07T19:00:00.000Z'], "JP's own clock, not Global's shifted");
});

test('the showcase dates nothing it cannot pin to one coming event', () => {
  assert.equal(ask({ china: null }), null, 'no China tables');
  assert.equal(ask({ modules: undefined }), null, 'no module table');
  const modules = (extra: object) => ({ ...china, uniequip: { equipDict: { ...china.uniequip.equipDict, ...extra } } });
  assert.equal(ask({ china: modules({ uniequip_003_blaze2: { uniEquipShowEnd: 1783656000 } }) }), null, 'the batch is two batches in China');
  assert.equal(ask({ china: modules({ uniequip_003_blaze2: undefined }) }), null, 'China lacks one of the modules');
  const opened = (extra: object) => ({ ...china, activity: { basicInfo: { ...china.activity.basicInfo, ...extra } } });
  assert.equal(ask({ china: opened({ act99mini: { ...china.activity.basicInfo.act53side } }) }), null, 'two events opened together');
  assert.equal(ask({ china: opened({ act53side: { ...china.activity.basicInfo.act53side, startTime: 1785539400 } }) }), null, 'no event opened at that second: a sign-in is not one');
  assert.equal(ask({ activities: {} }), null, 'China ran Bolívar Diagnosed first and this server has not: it may be next instead');
  assert.equal(ask({ activities: { act21mini: { startTime: 1799679600 } } }), null, 'nor one this server lists as still to come');
  assert.ok(ask({ activities: {}, china: opened({ act21mini: { ...china.activity.basicInfo.act21mini, startTime: 1753900000 } }) }), 'an event Global never ran stops nothing a year on');
  assert.equal(ask({ modules: { equipDict: { uniequip_002_aphris: { uniEquipGetTime: 1799679600, uniEquipShowEnd: 1799679600 } } } }), null, 'modules never shown as new');
});

test('a showcase window replaces an estimate on the Global record and gives it back', () => {
  const { window } = ask()!;
  const filled = dataminedGlobal(orange.global, window);
  assert.equal(filled.dateRange, '2027/01/11–2027/02/01');
  assert.equal(filled.startAt, window.startAt);
  assert.deepEqual(filled.priorEstimate, orange.global);
  assert.equal(dataminedGlobal(filled, { ...window, timingSource: uniequipSource.replace('0123', '4567') }), null, 'a new pin alone: no rewrite');
  assert.deepEqual(dataminedGlobal(filled, undefined), orange.global, 'the estimate comes back');
  const announced = { dateRange: '2027/01/12–2027/02/02', startAt: '2027-01-12T15:00:00.000Z', endAt: '2027-02-02T11:00:00.000Z', timingSource: 'https://www.arknights.global/news/1', note: null };
  assert.equal(dataminedGlobal(announced, window), null, 'never over an announcement');
});

test("a regional build dates the next event from the showcase, and the event's own activity outranks it", () => {
  const filler = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`act${900 + i}x`, { name: `Filler ${i}`, startTime: 1700000000, endTime: 1700086399 }]));
  const ran = { act21mini: { name: 'Bolívar Diagnosed', startTime: 1797472800, endTime: 1798109999 } };
  const build = (server: 'en' | 'jp', { listed = {}, events = [orange] as object[], modules = showcase[server] as object } = {}) => {
    const activity = { basicInfo: { ...filler, ...ran, ...listed } };
    return buildRegionalSchedule({ server, english: { activity, item: { items: {} } }, china, events, banners: [], skins: [], stages: [], contents: {}, base: 'https://example.test/excel',
      tables: { activity, medal: massesMedals, uniequip: modules,
        gacha: { gachaPoolClient: Array.from({ length: 100 }, (_, i) => ({ gachaPoolId: `POOL_${i}`, openTime: 1700000000, endTime: 1700086399 })) },
        zone: { weeklyAdditionInfo: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`weekly_${i}`, { daysOfWeek: [1] }])), zoneValidInfo: {} },
        stage: { stages: Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`s_${i}`, { stageType: 'MAIN' }])) },
        campaign: {}, climb_tower: {}, crisis_v2: {}, checkin: {}, skin: {}, sandbox_perm: {} } }).events;
  };
  assert.equal(build('en')[orange.name].signal, 'module-showcase');
  assert.equal(build('en')[orange.name].timingSource, 'https://example.test/excel/uniequip_table.json');
  assert.equal(build('jp')[orange.name].startAt, '2027-01-11T07:00:00.000Z', 'every server reads its own modules');
  assert.equal(build('en', { listed: { act53side: { name: 'Till the Lands Become an Orange', startTime: 1799679600, endTime: 1801479599 } } })[orange.name].signal, undefined);
  assert.deepEqual(build('en', { events: [{ ...orange, activityId: undefined }] }), {}, 'no id: never by name');
  assert.deepEqual(build('en', { events: [orange, { ...orange, name: 'Copy' }] }), {}, 'two records share the id');
});

test("a run without China's tables keeps the date an earlier one named", () => {
  const { window } = ask()!;
  const next = { events: {} as Record<string, object> };
  keepShowcaseWindow(next, { events: { [orange.name]: window, other: { ...window, signal: 'medal-expiry' } } });
  assert.deepEqual(next.events, { [orange.name]: window });
  const listed = { events: { [orange.name]: { startAt: 'the client row' } } };
  keepShowcaseWindow(listed, { events: { [orange.name]: window } });
  assert.deepEqual(listed.events[orange.name], { startAt: 'the client row' });
});
