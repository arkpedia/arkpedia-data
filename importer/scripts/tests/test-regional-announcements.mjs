/** Reading JP's and KR's own notices before their clients list an event (scripts/sync/regional-announcements.mjs).
 *  The posts, board items and OCR lines are the servers' real ones of November and December 2026. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { PNG } from 'pngjs';
import { addBannerArt, announcedWindows, keepNoticeWindows, missingWindows, noticeCard, readJpNotice, readKrNotice, showsInterval, showsOpening } from '../sync/regional-announcements.mjs';
import { beginStage, readQuarantine } from '../lib/quarantine.mjs';
import { applyReviewedEventNotices } from '../sync/global-event-notices.mjs';
import { addAnnouncedWindows } from '../sync/sync-regional-schedules.mjs';

const BOLIVAR = '[Story Collection] Bolívar Diagnosed', PONY = '[Crossover] Magic and Friendship', CHAOS = 'Deterministic Chaos';
const at = text => Date.parse(text);
const OPEN = '2026-12-17T07:00:00.000Z', CLOSE = '2026-12-23T19:00:00.000Z', SHOP = '2026-12-26T19:00:00.000Z', BANNER_CLOSE = '2026-12-30T19:00:00.000Z';
const events = () => [
  { name: BOLIVAR, activityId: 'act21mini', global: { startAt: '2026-12-17T15:00:00.000Z', endAt: '2026-12-24T11:00:00.000Z', shopEndAt: '2026-12-27T11:00:00.000Z', timingSource: 'https://www.arknights.global/news/1' } },
  { name: PONY, global: { startAt: '2026-12-17T15:00:00.000Z', endAt: '2026-12-27T11:00:00.000Z', timingSource: 'https://www.arknights.global/news/2' } },
];
const banners = () => [{ name: CHAOS, linked_event: BOLIVAR, global_window: { startAt: '2026-12-17T15:00:00.000Z', endAt: '2026-12-31T11:00:00.000Z' } }];
const empty = () => ({ events: {}, banners: {} });

const jpEvent = { url: 'https://www.arknights.jp/news/5335', publishTime: at('2026-12-14T03:00:00Z'), title: 'オムニバスストーリー「密林の腫瘍」', lines: [
  '◆イベント概要', '期間限定イベント、オムニバスストーリー「密林の腫瘍」、12月17日からスタート！', '▼イベント開催期間', '2026年12月17日（木）16:00 ~ 2026年12月24日（木）3:59',
  '▼報酬受取期間', '2026年12月17日（木）16:00 ~ 2026年12月27日（日）3:59', '▼参加条件', '◆イベントスカウト「確定せし混沌」', '▼ピックアップ対象', '▼開催期間',
  '2026年12月17日（木）16:00 ~ 2026年12月31日（木）3:59', '◆コーデシリーズ「音律聯覚」新商品入荷 Part.1', '▼販売期間', '2026年12月17日（木）16:00 ~ 2026年12月31日（木）3:59'] };
const jpPony = { url: 'https://www.arknights.jp/news/5331', publishTime: at('2026-12-11T06:00:00Z'), title: 'アークナイツ × マイリトルポニー コラボ', lines: [
  '◆コラボキャンペーン「魔法と友情」', '▼報酬内容', '2026年12月17日（木）16:00 以降に受取可能：家具「友情の日記」', '▼開催期間', '2026年12月17日（木）16:00 ~ 2026年12月27日（日）3:59',
  '◆友情の騎士パック', '▼販売期間', '2026年12月17日（木）16:00 ~ 2027年1月7日（木）3:59'] };
const art = (file, n) => ({ url: `https://ark-jp-static-online.yo-star.com/announce/images/${file}.png`, sha1: String(n).repeat(40), bytes: 1000 });
const jpBoard = () => ({ notices: [], bulletins: [
  { id: '8381', kind: 'event', title: 'イベント 密林の腫瘍', heading: 'オムニバスストーリー「密林の腫瘍」', displayDate: '2026-12-14', image: art('20261211/a', 1) },
  { id: '1156', kind: 'event', title: 'マイ リトルポニー', heading: 'アークナイツ×マイリトルポニー コラボ', displayDate: '2026-12-11', image: art('20261210/b', 2) },
  { id: '9247', kind: 'event', title: 'スカウト 確定せし混沌', displayDate: '2026-12-15', image: art('20261211/c', 3) }] });

const krEvent = { url: 'https://cafe.naver.com/f-e/cafes/29703924/articles/1251282', publishTime: at('2026-12-14T03:03:00Z'), title: "스토리 모음집 '밀림의 화근' / 이벤트 헤드헌팅 '확정적 혼돈' / 신규 오퍼레이터 / 신상 컬렉션",
  lines: ['안녕하세요 박사님!', "12월 17일(목) 16:00 부터 개방될 예정인 스토리 모음집 '밀림의 화근'과 기타 추가 내용을 보고드리니 이용에 참고 부탁드립니다. 감사합니다!"] };
const krBanner = { url: 'https://cafe.naver.com/f-e/cafes/29703924/articles/1251332', publishTime: at('2026-12-15T07:33:00Z'), title: "신규 이벤트 헤드헌팅 '확정적 혼돈' 안내",
  lines: ["12월 17일(목) 16:00 ~ 12월 31일(목) 03:59 기간 중 진행될 예정인 '이벤트 헤드헌팅 [확정적 혼돈]' 관련 소식을 전해드립니다!"] };
const KR = 'https://ark-kr-static-online-1300509597.yo-star.com/announce/';
const STRIP = `${KR}images/20261214/65dd6aafecc5c171414a4c1cdbe1b04e.jpg`, PAGE = `${KR}Android/announcement/1436.html`;
const krBoard = () => ({ notices: [{ title: '신규 이벤트 안내', date: '2026-12-14', url: PAGE }], bulletins: [
  { id: '8385', kind: 'event', title: '신규 이벤트 안내', heading: "'밀림의 화근' 이벤트 안내", displayDate: '2026-12-14', image: { url: `${KR}images/20240329/stock.jpg`, sha1: 'a'.repeat(40), bytes: 1 } },
  { id: '7622', kind: 'event', title: '이벤트 헤드헌팅', displayDate: '2026-12-15', image: { url: `${KR}images/20261215/01f9.jpg`, sha1: 'b'.repeat(40), bytes: 1 } }] });
const OCR = ['128179 16:00 ~ 128 24% 03:59', 'START 16:00', '128179 16:00 ~ 128 27% 03:59', '128179 16:00 ~ 128 31% 03:59'];

/** A strip with one framed card, as a notice draws it. */
function strip({ card = { x: 94, y: 983, width: 811, height: 261 }, height = 1400 } = {}) {
  const png = new PNG({ width: 1000, height });
  for (let y = 0; y < height; y++) for (let x = 0; x < 1000; x++) {
    const inside = x >= card.x && x < card.x + card.width && y >= card.y && y < card.y + card.height;
    png.data.set(inside ? [30, 90, 60, 255] : [240, 240, 240, 255], (y * 1000 + x) * 4);
  }
  return png;
}
const world = ({ lines = OCR, fail = false } = {}) => {
  const asked = [];
  const fetcher = async url => {
    asked.push(String(url));
    if (fail) throw new Error('offline');
    return new Response(String(url) === PAGE ? `<img src="${STRIP}">` : String(url).includes('format/png') ? PNG.sync.write(strip()) : Buffer.from('the card'));
  };
  return { asked, fetcher, reader: async () => ({ lines: async () => lines.map((text, i) => ({ y: [1273, 1300, 1380, 1390][i] ?? 1395, text })) }) };
};
const NOW = at('2026-12-16T12:00:00Z');
const run = (server, notices, board, { w = world(), ...more } = {}) => announcedWindows({ server, notices, windows: empty(), events: events(), banners: banners(), board, now: NOW, ...w, ...more });

test('a JP post gives its event, its store and its banner their own windows', () => {
  const { event, banners: [banner] } = readJpNotice(jpEvent);
  assert.deepEqual([event.startAt, event.endAt, event.shopEndAt, event.localName], [OPEN, CLOSE, SHOP, '密林の腫瘍']);
  assert.deepEqual([banner.startAt, banner.endAt, banner.localName], [OPEN, BANNER_CLOSE, '確定せし混沌']);
  const pony = readJpNotice(jpPony);
  assert.deepEqual([pony.event.endAt, pony.event.localName, pony.banners.length], [SHOP, '魔法と友情', 0], 'a campaign is dated by its own section, never by its packs');
  assert.equal(readJpNotice({ ...jpEvent, title: 'メンテナンス', lines: ['2026年12月17日（木）16:00 ~ 2026年12月24日（木）3:59'] }).event, null);
});

test('two events that open together are told apart by their close, and each takes its own art', async () => {
  const next = empty();
  await addAnnouncedWindows(next, { server: 'jp', notices: [jpEvent, jpPony], events: events(), banners: banners(), board: jpBoard(), now: NOW, ...world(), review() {} });
  assert.deepEqual([next.events[BOLIVAR].startAt, next.events[BOLIVAR].endAt, next.events[BOLIVAR].shopEndAt, next.events[BOLIVAR].art.sha1[0]], [OPEN, CLOSE, SHOP, '1']);
  assert.deepEqual([next.events[PONY].endAt, next.events[PONY].art.sha1[0]], [SHOP, '2'], "the board names the franchise, so the post's own title joins it");
  assert.deepEqual([next.banners[CHAOS].endAt, next.banners[CHAOS].art.sha1[0]], [BANNER_CLOSE, '3']);
  assert.ok([...Object.values(next.events), ...Object.values(next.banners)].every(window => window.signal === 'notice'));
});

test('a KR event takes its opening from the post and its close and art from the picture', async () => {
  assert.equal(readKrNotice(krEvent).event.localName, '밀림의 화근');
  const board = krBoard(), found = await run('kr', [krEvent, krBanner], board);
  const window = found.events[BOLIVAR];
  assert.deepEqual([window.startAt, window.endAt, window.shopEndAt, window.timingSource], [OPEN, CLOSE, SHOP, PAGE]);
  assert.deepEqual([found.banners[CHAOS].startAt, found.banners[CHAOS].endAt], [OPEN, BANNER_CLOSE]);
  assert.equal(board.bulletins[0].noticeArt.url, `${STRIP}?imageMogr2/cut/811x261x94x983/format/webp`);
  assert.equal(board.bulletins[0].noticeArt.noticeSource, PAGE);
  const next = { events: {}, banners: found.banners };
  addBannerArt(next.banners, 'kr', board, [krBanner]);
  assert.equal(next.banners[CHAOS].art.sha1[0], 'b', "the board's unnamed item is the one of the day its post went up");
});

test('a KR close the picture does not show gives no window, and is reported', async () => {
  const found = await run('kr', [krEvent], krBoard(), { w: world({ lines: ['128179 16:00 ~ 128 25% 03:59'] }) });
  assert.deepEqual(found.events, {});
  const missing = missingWindows({ server: 'kr', windows: found, events: events(), banners: banners(), now: NOW });
  assert.deepEqual(missing.map(problem => problem.key), [`kr:undated:${BOLIVAR}`, `kr:undated:${PONY}`, `kr:undated:${CHAOS}`]);
  assert.deepEqual(missingWindows({ server: 'kr', windows: found, events: events(), banners: banners(), now: at('2026-12-01T00:00:00Z') }), [], 'not before its last week');
});

test('a KR picture that cannot be read keeps the window an earlier run found', async () => {
  const problems = [], old = { startAt: OPEN, endAt: CLOSE, timingSource: krEvent.url, signal: 'notice' };
  const found = await run('kr', [krEvent], krBoard(), { w: world({ fail: true }), onProblem: problem => problems.push(problem.key) });
  assert.deepEqual([found.events, problems], [{}, ['kr:picture:8385']]);
  const next = empty();
  keepNoticeWindows(next, { events: { [BOLIVAR]: old } }, found.settled);
  assert.equal(next.events[BOLIVAR], old);
  const withdrawn = empty();
  keepNoticeWindows(withdrawn, { events: { [BOLIVAR]: old } }, new Set([krEvent.url]));
  assert.deepEqual(withdrawn.events, {}, 'a notice read whole that no longer gives the window drops it');
});

test('OCR confirms an interval only where its digits read as that day better than as any other', () => {
  const kr = (month, day, hour, year = 2026) => new Date(Date.UTC(year, month - 1, day, hour - 9)).toISOString();
  assert.ok(showsInterval('128179 16:00 ~ 128 24% 03:59', OPEN, CLOSE));
  assert.ok(showsInterval('118 30% 16:00 ~ 12 102 03:59', kr(11, 30, 16), kr(12, 10, 4)), 'a 월 lost whole');
  assert.ok(showsInterval('112 52 16:00 ~ 112 1992 03:59', kr(11, 5, 16), kr(11, 19, 4)));
  assert.ok(!showsInterval('128179 16:00 ~ 128 24% 03:59', OPEN, SHOP));
  // Single digits sit inside double ones: 1월 17일 is not 1월 7일, nor 12월 24일 2월 4일.
  const open = kr(1, 2, 16, 2027);
  assert.ok(showsInterval('12 22 16:00 ~ 12 172 03:59', open, kr(1, 17, 4, 2027)));
  for (const line of ['12 22 16:00 ~ 12 172 03:59', '1222 16:00 ~ 12172 03:59', '12 22 16:00 ~ 12 272 03:59']) assert.ok(!showsInterval(line, open, kr(1, 7, 4, 2027)), line);
  assert.ok(showsInterval('12 22 16:00 ~ 12 72 03:59', open, kr(1, 7, 4, 2027)));
  assert.ok(!showsInterval('12 22 16:00 ~ 12 72 03:59', open, kr(1, 17, 4, 2027)));
  assert.ok(showsOpening('12 72 16:00', kr(1, 7, 16, 2027)) && !showsOpening('12 172 16:00', kr(1, 7, 16, 2027)));
});

test('a window that crosses the year closes in the next one, printed or not', () => {
  const jp = readJpNotice({ url: 'https://www.arknights.jp/news/1', publishTime: at('2026-12-28T03:00:00Z'), title: 'サイドストーリー「年越」', lines: ['▼イベント開催期間', '12月30日（水）16:00 ~ 1月13日（水）3:59', '◆イベントスカウト「新年」', '▼開催期間', '2026年12月30日（水）16:00 ~ 2027年1月13日（水）3:59'] });
  assert.deepEqual([jp.event.startAt, jp.event.endAt], ['2026-12-30T07:00:00.000Z', '2027-01-12T19:00:00.000Z']);
  assert.deepEqual([jp.banners[0].startAt, jp.banners[0].endAt], ['2026-12-30T07:00:00.000Z', '2027-01-12T19:00:00.000Z']);
  const kr = readKrNotice({ ...krBanner, publishTime: at('2026-12-29T07:00:00Z'), lines: ['12월 30일(수) 16:00 ~ 1월 13일(수) 03:59 기간 중 진행될 예정인'] }).banners[0];
  assert.deepEqual([kr.startAt, kr.endAt], ['2026-12-30T07:00:00.000Z', '2027-01-12T19:00:00.000Z']);
  const january = readKrNotice({ ...krEvent, publishTime: at('2026-12-30T03:00:00Z'), lines: [krEvent.lines[1].replace('12월 17일(목)', '1월 2일(토)')] }).event;
  assert.equal(january.startAt, '2027-01-02T07:00:00.000Z');
});

test('a notice about a listed event or banner never joins another that shares its dates', async () => {
  const twin = [{ name: 'Another Banner', global_window: banners()[0].global_window }];
  const client = { startAt: OPEN, endAt: BANNER_CLOSE, localName: '確定せし混沌', poolId: 'SINGLE_JP_1' };
  const go = (listed, notices = [jpEvent]) => announcedWindows({ server: 'jp', notices, windows: { events: {}, banners: listed }, events: [], banners: [...banners(), ...twin], board: jpBoard(), now: NOW, ...world() });
  assert.deepEqual((await go({ [CHAOS]: client })).banners, {});
  assert.deepEqual((await go({ [CHAOS]: { ...client, localName: 'クライアント名' } })).banners, {}, 'nor under a name the client does not use');
  // The other banner's own notice still joins it once each listed one is accounted for.
  const other = { ...jpEvent, url: 'https://www.arknights.jp/news/5336', lines: ['◆イベントスカウト「別の名」', '▼開催期間', '2026年12月17日（木）16:00 ~ 2026年12月31日（木）3:59'] };
  assert.deepEqual(Object.keys((await go({ [CHAOS]: client }, [jpEvent, other])).banners), ['Another Banner']);
  // A reviewed row counts as listed before any notice is joined.
  const next = empty();
  await addAnnouncedWindows(next, { server: 'jp', notices: [jpEvent], events: [], banners: [...banners(), ...twin], board: jpBoard(), now: NOW, ...world(),
    review: (server, _events, _records, windows) => { windows[CHAOS] = { ...client }; } });
  assert.deepEqual(Object.keys(next.banners), [CHAOS]);
});

test('a notice replaces a datamined window, which stays until one does', async () => {
  for (const signal of ['module-showcase', 'medal-expiry']) {
    const datamined = { startAt: OPEN, endAt: CLOSE, shopEndAt: SHOP, timingSource: 'https://example.test/jp/table.json', status: 'datamined', activityId: 'act21mini', signal };
    const next = { events: { [BOLIVAR]: datamined }, banners: {} };
    await addAnnouncedWindows(next, { server: 'jp', notices: [], events: events(), banners: banners(), board: jpBoard(), now: NOW, ...world(), review() {} });
    assert.equal(next.events[BOLIVAR].signal, signal);
    await addAnnouncedWindows(next, { server: 'jp', notices: [jpEvent], events: events(), banners: banners(), board: jpBoard(), now: NOW, ...world(), review() {} });
    const { status, timingSource, localName, startAt } = next.events[BOLIVAR];
    assert.deepEqual([status, timingSource, localName, startAt], ['announced', jpEvent.url, '密林の腫瘍', OPEN]);
  }
});

test("a reviewed event row carries its record's game id, which pages match to Global's row", () => {
  const windows = {};
  applyReviewedEventNotices('jp', windows, events());
  assert.equal(windows[BOLIVAR].activityId, 'act21mini');
  assert.equal('activityId' in windows[PONY], false, 'and none where the record has none');
});

test('every problem this reports is one the quarantine takes', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'announcements-'));
  try {
    const stage = beginStage(root, 'regional-schedules', new Date(NOW));
    const onProblem = problem => stage.add({ action: 'kept-previous', ...problem });
    await run('kr', [krEvent], krBoard(), { w: world({ fail: true }), onProblem });
    const found = await run('kr', [krEvent], krBoard(), { w: world({ lines: OCR.slice(0, 1) }), onProblem });
    for (const problem of missingWindows({ server: 'kr', windows: found, events: events(), banners: banners(), now: NOW })) stage.add(problem);
    stage.commit();
    assert.deepEqual(readQuarantine(root).entries.map(entry => entry.key).sort(), [`kr:art:${BOLIVAR}`, 'kr:picture:8385', `kr:store:${BOLIVAR}`, `kr:undated:${CHAOS}`, `kr:undated:${PONY}`].sort());
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a notice two records fit, or of another kind, joins nothing; a client row is never replaced', async () => {
  const twin = [...events(), { ...events()[0], name: '[Story Collection] Another' }];
  assert.deepEqual((await run('jp', [jpEvent], jpBoard(), { events: twin })).events, {});
  const rerun = [{ ...events()[0], name: '[Rerun] Bolívar Diagnosed Rerun' }];
  assert.deepEqual((await run('jp', [jpEvent], jpBoard(), { events: rerun })).events, {});
  const guess = [{ ...events()[0], global: { ...events()[0].global, note: 'Estimated from CN.' } }];
  assert.deepEqual((await run('jp', [jpEvent], jpBoard(), { events: guess })).events, {}, 'an estimated Global window dates nothing');
  const client = { startAt: OPEN, endAt: CLOSE, localName: '密林の腫瘍', activityId: 'act21mini' };
  const found = await run('jp', [jpEvent], jpBoard(), { windows: { events: { [BOLIVAR]: client }, banners: {} } });
  assert.equal(found.events[BOLIVAR], undefined);
});

test("the card is found above the notice's opening, and nothing is cropped where there is none", () => {
  assert.deepEqual(noticeCard(strip(), [{ y: 1273 }]), { x: 94, y: 983, width: 811, height: 261 });
  const left = { x: 67, y: 1332, width: 811, height: 259 };
  assert.deepEqual(noticeCard(strip({ card: left, height: 1800 }), [{ y: 1638 }]), left);
  assert.equal(noticeCard(strip(), [{ y: 700 }]), null);
});

test('a banner takes the newest picture of its own name or rotation day, never an old run of the name', () => {
  const pool = { startAt: '2026-11-16T19:00:00.000Z', endAt: '2026-11-30T19:00:00.000Z', localName: 'スカウト最初の10回以内に★5以上確定！', poolId: 'CLASSIC_DOUBLE_JP_42_0_3' };
  const hunters = { startAt: '2026-11-16T07:00:00.000Z', endAt: '2026-11-29T19:00:00.000Z', localName: '幽境を征く狩人', poolId: 'LINKAGE_JP_42_0_5' };
  // The board linked its Kernel rotation to the collaboration's pool (0512).
  const board = { bulletins: [
    { id: '0512', kind: 'banner', title: '中堅スカウト 11.17更新', displayDate: '2026-11-17', poolId: 'LINKAGE_JP_42_0_5', image: art('20261116/k', 4) },
    { id: '5706', kind: 'banner', title: 'スカウト 幽境を征く狩人', displayDate: '2026-11-16', poolId: 'LINKAGE_JP_42_0_5', image: art('20261111/n', 5) },
    { id: '3435', kind: 'event', title: 'スカウト 幽境を征く狩人', displayDate: '2026-11-15', image: art('20261111/o', 6) }] };
  const windows = { kernel: pool, hunters, old: { ...hunters, startAt: '2023-09-07T02:00:00.000Z', endAt: '2023-09-20T19:00:00.000Z' } };
  addBannerArt(windows, 'jp', board, []);
  assert.deepEqual([windows.kernel.art.sha1[0], windows.hunters.art.sha1[0], windows.old.art], ['4', '5', undefined]);
  const kr = { std: { ...pool, startAt: '2026-12-03T19:00:00.000Z', endAt: '2026-12-17T19:00:00.000Z', poolId: 'DOUBLE_KR_42_0_9' } };
  addBannerArt(kr, 'kr', { bulletins: [{ id: '9242', kind: 'banner', title: '일반 헤드헌팅', displayDate: '2026-12-04', poolId: 'DOUBLE_EN_42_0_9', image: art('20261203/s', 7) }] }, []);
  assert.equal(kr.std.art.sha1[0], '7', "KR's board at times links Global's code for its own pool");
});
