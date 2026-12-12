import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// @ts-expect-error Node scripts are plain JavaScript.
import { assertEventRewards, regionalBoardGroups } from '../build/build-event-rewards.mjs';
// @ts-expect-error The Node importer runs directly as JavaScript.
import { withBoardArt } from '../sync/regional-board.mjs';
import { eventExtras, type TableRewardGroup } from '../../lib/events/tableRewards';

/*
 * JP's and KR's in-game boards built into each event's News groups, on a slice of the real
 * boards and schedules of 2026-10-19 (fixtures/regional-board.json). The application holds
 * what the boards themselves are read into (arkpedia-app scripts/tests/test-regional-board.ts).
 */
const fixture = JSON.parse(fs.readFileSync('scripts/tests/fixtures/regional-board.json', 'utf8'));
const CPT = '[Celebration] Critical Phase Transition';
const SWT = '[Celebration] Sealed With Time';
const DUEL = 'Duel Channel: Ivy Vine';
const events = [{ name: CPT }, { name: DUEL }, { name: '[Side Story] People, A People' }];
const banners = [
  { name: SWT, globalPoolId: 'LIMITED_EN_42_0_1', linked_event: CPT },
  { name: 'Standard Pool #177 (Global)', globalPoolId: 'DOUBLE_EN_41_0_9', linked_event: null },
  { name: 'Kernel #63 (Global)', globalPoolId: 'CLASSIC_DOUBLE_EN_41_0_4', linked_event: null },
];

test("each event's News gets JP's and KR's own items, tagged with the server and named in English", () => {
  const jp = regionalBoardGroups(events, banners, fixture.schedules.jp, fixture.boards.jp, 'jp');
  assert.deepEqual(jp[CPT].map((group: { subject: string; name: string; source: string }) => [group.subject, group.name, group.source]), [
    ['event', CPT, 'https://ark-jp-static-online.yo-star.com/announce/Android/announcement/1427.html'],
    ['banner', SWT, 'https://ark-jp-static-online.yo-star.com/announce/Android/announcement/1431.html'],
  ]);
  assert.ok(jp[CPT].every((group: { server: string; kind: string }) => group.server === 'jp' && group.kind === 'board'));
  const kr = regionalBoardGroups(events, banners, fixture.schedules.kr, fixture.boards.kr, 'kr');
  // Headlines are art only: the News tab is the board's.
  assert.ok(!kr[CPT].some((group: { id: string }) => group.id.startsWith('site:')));
  // Two KR items titled alike on one event pass the duplicate check: they are told apart by id.
  const twice = [...kr[CPT], { ...kr[CPT][0], id: '9999' }];
  assert.doesNotThrow(() => assertEventRewards({ [CPT]: { groups: twice } }));
  assert.throws(() => assertEventRewards({ [CPT]: { groups: [...kr[CPT], kr[CPT][0]] } }), /two "board@kr: 6889"/);
  // The page's shape: the English name, and the board's picture where it may be loaded.
  const extras = eventExtras(kr[CPT] as TableRewardGroup[], () => null).board;
  assert.deepEqual(extras.map(item => [item.server, item.name]), [['kr', CPT], ['kr', SWT]]);
  const huge = regionalBoardGroups([{ name: 'Std' }], [{ name: 'Standard Pool #177 (Global)', linked_event: 'Std' }], fixture.schedules.kr, fixture.boards.kr, 'kr');
  assert.match(huge.Std[0].image, /\?imageMogr2\/format\/webp$/, "an oversize picture is its host's smaller copy");
  const noCopy = { ...fixture.boards.kr, bulletins: fixture.boards.kr.bulletins.map((item: { image?: { small?: unknown } }) => (item.image?.small ? { ...item, image: { ...item.image, small: null } } : item)) };
  const left = regionalBoardGroups([{ name: 'Std' }], [{ name: 'Standard Pool #177 (Global)', linked_event: 'Std' }], fixture.schedules.kr, noCopy, 'kr');
  assert.equal(left.Std[0].image, undefined, 'an oversize picture with no smaller copy is left out');
  assert.equal(eventExtras(left.Std as TableRewardGroup[], () => null).board[0].image, null, 'and the notice still listed');
  assert.throws(() => regionalBoardGroups(events, banners, fixture.schedules.jp, fixture.boards.jp, 'en'), /not a regional board/);
  assert.deepEqual(regionalBoardGroups(events, banners, undefined, undefined, 'jp'), {});
});

test('the Korean crisis window and News card use the linked notice art instead of the stock board image', () => {
  const name = 'Contingency Contract Obliteration';
  const window = {
    startAt: '2026-12-10T07:00:00.000Z', endAt: '2026-12-23T19:00:00.000Z',
    localName: '위기 협약 시즌 #5 [적묵 작전]', boardName: '적묵 작전',
  };
  const noticeSource = 'https://ark-kr-static-online-1300509597.yo-star.com/announce/Android/announcement/1431.html';
  const url = 'https://ark-kr-static-online-1300509597.yo-star.com/announce/images/20261208/cbb234cee1cb341e16af47c486635054.jpg?imageMogr2/cut/812x261x94x1203/format/webp';
  const sha1 = 'd814f9cd088ea4e7b5464cfab59c5a44848642b5';
  const stock = { url: 'https://example.test/images/20240329/stock.jpg', sha1: 'a'.repeat(40), bytes: 272380 };
  const bulletin = {
    id: '1159', kind: 'event', title: '신규 이벤트 안내', heading: "'위기 협약#5 적묵 작전' 이벤트 안내", displayDate: '2026-12-08',
    image: stock, noticeArt: { url, sha1, bytes: 89808, noticeSource },
  };
  const board = { bulletins: [bulletin], notices: [{ title: bulletin.title, date: bulletin.displayDate, url: noticeSource }] };
  const schedule = { events: { [name]: window } };
  assert.deepEqual(withBoardArt({ ...schedule, banners: {} }, board).events[name].art, { url, sha1 });
  const group = regionalBoardGroups([{ name }], [], schedule, board, 'kr')[name][0];
  assert.deepEqual([group.image, group.source], [url, noticeSource]);
  assert.deepEqual(bulletin.image, stock);
});
