import test from 'node:test';
import assert from 'node:assert/strict';
import { regionalNewsSources, isRegionalAnnouncement } from '../sync/regional-social-news.mjs';
import { regionalNotices } from '../sync/sync-regional-schedules.mjs';

const startAt = '2026-12-23T12:30:00.000Z';
const jp = { id: '2135720736790814899', url: 'https://x.com/ArknightsStaff/status/2135720736790814899',
  text: '【イベント】\n#統合戦略「堕落者の黒流樹海」開催中！', publishedAt: new Date(1798030478000).toISOString() };
const mode = { name: 'IS7', modeId: 'rogue_6', global: { startAt } };
const base = { events: [mode], windows: {}, notices: [], posts: [jp] };
const publishTime = Date.parse('2026-12-20T03:00:00Z');

test('a regional launch needs no fake timed window, and a later website article replaces X even with a feed outage', () => {
  assert.equal(isRegionalAnnouncement('jp', jp), true);
  const previous = regionalNewsSources('jp', base);
  assert.deepEqual(previous, { IS7: jp.url });
  const page = { url: 'https://www.arknights.jp/news/5365', title: '常設統合戦略「堕落者の黒流樹海」', publishTime };
  const announced = regionalNewsSources('jp', { ...base, notices: [page], posts: [], previous });
  assert.deepEqual(announced, { IS7: page.url });
  assert.deepEqual(regionalNewsSources('jp', { ...base, previous: announced }), announced);
  assert.deepEqual(base.windows, {});
});

test('regional topic IDs support new themes, never ambiguous matches, wrong authors, web campaigns, prizes or stale posts', () => {
  const events = [{ ...mode, modeId: 'rogue_7', name: 'New theme' }];
  const topics = { rogue_7: { name: '堕落者の黒流樹海' } };
  assert.deepEqual(regionalNewsSources('jp', { ...base, events }), {});
  assert.deepEqual(regionalNewsSources('jp', { ...base, events, topics }), { 'New theme': jp.url });
  assert.deepEqual(regionalNewsSources('jp', { ...base, events: [...events, mode], topics }), {});
  for (const change of [{ text: jp.text + '抽選' }, { text: 'WEBイベント「堕落者の黒流樹海」開催中！' },
    { text: 'イベント「別のイベント」開催！\n\n統合戦略「堕落者の黒流樹海」' },
    { publishedAt: '2025-12-23T12:30:00Z' }, { url: jp.url.replace('Staff', 'Korea') }]) {
    assert.deepEqual(regionalNewsSources('jp', { ...base, posts: [{ ...jp, ...change }] }), {});
  }
});

test('Korean launch announcement beats the guide and web page and only official menu 3 details provide timings', async () => {
  const titles = [
    [3, 1251551, "[통합 전략] '침몰자의 블랙 플로우' 개방 예정 안내"],
    [3, 1251406, "[통합 전략] '침몰자의 블랙 플로우' 이벤트 페이지 안내"],
    [2, 1251788, "[통합 전략] '침몰자의 블랙 플로우' 실천자 목록"],
    [44, 123, 'Ignored board'],
  ];
  const headlines = [], errors = [];
  const notices = await regionalNotices('kr', async url => {
    if (url.includes('apis.naver.com')) return Response.json({ result: { articleList: titles.map(([menuId, articleId, subject]) =>
      ({ item: { menuId, articleId, subject, writeDateTimestamp: publishTime } })) } });
    if (url.endsWith('/1251551')) return new Response('', { status: 503 });
    return Response.json({ result: { article: { id: 1251406, menu: { id: 3 }, contentHtml: 'ok' } } });
  }, Date.parse(startAt), headlines, error => errors.push(error));
  assert.equal(errors.length, 1);
  assert.equal(notices.length, 1);
  assert.equal(headlines.length, 3);
  assert.deepEqual(regionalNewsSources('kr', { ...base, notices: headlines }), { IS7: 'https://cafe.naver.com/f-e/cafes/29703924/articles/1251551' });
  assert.deepEqual(regionalNewsSources('kr', { ...base, notices: headlines.slice(1) }), {});
});

test('Korean rerun articles require an explicit rerun and preserve client timing', () => {
  const title = "재개방 SideStory '불을 쫓는 낙엽' / 재개방 이벤트 헤드헌팅";
  const url = 'https://cafe.naver.com/f-e/cafes/29703924/articles/1250639';
  const windows = { rerun: Object.freeze({ startAt, localName: '불을 쫓는 낙엽 (재개방)', timingSource: 'client' }) };
  const read = title => regionalNewsSources('kr', { ...base, events: [{ name: 'rerun' }], windows, notices: [{ title, url, publishTime }] });
  assert.deepEqual(read(title), { rerun: url });
  assert.deepEqual(read("SideStory '불을 쫓는 낙엽'"), {});
});

test('regional guide posts repeating launch dates do not count as opening notices', () => {
  assert.equal(isRegionalAnnouncement('jp', { text: '【栄光の軌跡】\n現在開催中のイベント「密林の腫瘍」' }), false);
  assert.equal(isRegionalAnnouncement('kr', { text: "[통합 전략 '침몰자의 블랙 플로우']\n[기믹·효과]\n\n12월 23일 개방 예정" }), false);
  const kr = { id: '2000000000000000000', url: 'https://x.com/ArknightsKorea/status/2000000000000000000',
    text: '[통합 전략-침몰자의 블랙 플로우]\n[개방 예정 안내]', publishedAt: jp.publishedAt };
  assert.deepEqual(regionalNewsSources('kr', { ...base, posts: [kr] }), { IS7: kr.url });
});
