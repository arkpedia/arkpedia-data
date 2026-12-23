import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { cafeLinks } from '../sync/official-cafe.mjs';
import { unpublishedSocial } from '../content/client-version-dispatch.mjs';
import { captureSocial, importSocial } from '../sync/sync-global-social-news.mjs';
import { campaignWindow, discoverCampaigns, REGIONS, syncWebEvents } from '../sync/sync-community-web-events.mjs';
import { recordSocialFeeds } from '../sync/social-discovery.mjs';

const now = new Date('2026-12-23T14:00:00Z');
const id = '2135714255211266355';
const sourceUrl = 'https://x.com/ArknightsEN/status/' + id;
const url = 'https://happy-birthday-2026-amiya.arknights.global/';
const post = { id, url: sourceUrl, text: 'Participate now at: ' + url, publishedAt: '2026-12-23T12:00:00Z' };
const periods = [
  'Duration: 12/23, 2026, 05:00 – 01/22, 2027, 12:59 (UTC-7)',
  '이벤트 기간: 2026년 12월 23일 21:00 ~ 2027년 1월 23일 04:59',
  '開催期間：2026年12月23日21:00～2027年1月23日04:59',
];
const bundle = period => `rules:{title:"Event Rules",item_01:"${period}",item_02:"Shipping: 02/01, 2027, 12:00 (UTC-7)"}`;
const image = 'https://webusstatic.yo-star.com/campaign/social-share.png';
const boardItem = (menuId, articleId) => ({ item: { articleId, menuId, writeDateTimestamp: +now - 1000 } });
function network({ board = [], website = false, period = periods[0] } = {}) {
  return async address => {
    if (address === url) return new Response(`<meta property="og:url" content="${url}"><meta property="og:title" content="Wishes in Pages"><meta property="og:image" content="${image}"><script src="/main.js"></script>`);
    if (address === url + 'main.js') return new Response(bundle(period));
    if (address === image) return new Response(null, { headers: { 'content-type': 'image/png' } });
    if (address.includes('cafe-boardlist-api')) return Response.json({ result: { articleList: board } });
    if (address.includes('/api/resource/home')) return Response.json({ code: 0, data: {} });
    if (address.includes('/api/resource/news/list')) return Response.json({ code: 0, data: { rows: website ? [{ id: 777, publishTime: +now, content: url }] : [] } });
    if (address.includes('teapawt.net/ArknightsEN')) return new Response(`href="/ArknightsEN/status/${id}"`);
    if (address.includes('api.fxtwitter.com/ArknightsEN')) return Response.json({ code: 200, tweet: {
      ...post, created_timestamp: Math.floor((Number(BigInt(id) >> 22n) + 1288834974657) / 1000),
      author: { id: '1126470462777610241', screen_name: 'ArknightsEN' },
    } });
    return new Response(null, { status: 404 });
  };
}

test('Wishes in Pages uses the three campaign rules, including the last printed minute', () => {
  for (const [i, region] of REGIONS.entries()) {
    const result = campaignWindow(bundle(periods[i]), region);
    assert.equal(result.opensAt, '2026-12-23T12:00:00.000Z');
    assert.equal(result.expiresAt, '2027-01-22T20:00:00.000Z');
  }
  assert.throws(() => campaignWindow(bundle(periods[0].replace('Duration', 'Reward duration')), REGIONS[0]));
});

test('old seen and quarantine migrate, website outages do not block web events, and later web notices take precedence', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'social-web-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'data/events'), { recursive: true });
  fs.mkdirSync(path.join(root, 'data/is-planner'));
  const write = (name, value) => fs.writeFileSync(path.join(root, 'data', name + '.json'), JSON.stringify(value));
  const read = name => JSON.parse(fs.readFileSync(path.join(root, 'data', name + '.json')));
  write('is-planner/themes', { themes: [] });
  write('mode-details', { modes: {} });
  write('global-social-news', { seen: [id], launches: [] });
  write('quarantine', { version: 1, entries: [
    { key: 'social:' + id, stage: 'global-social-news', action: 'omitted-new', firstSeen: '2026-12-23' },
    { key: 'official-news:global', stage: 'official-news', action: 'kept-previous', firstSeen: '2026-12-23' },
  ] });
  const feeds = { en: [post], jp: [], kr: [] };
  captureSocial(root, feeds, now);
  importSocial(root, feeds.en, { feeds, now });
  assert.deepEqual(read('quarantine').entries.map(row => row.key), ['official-news:global']);
  const refresh = options => syncWebEvents(root, { fetcher: network(options), now: +now });
  const first = await refresh();
  assert.equal(first.length, 1);
  assert.equal(first[0].sourceUrl, sourceUrl);
  assert.equal(first[0].image, image);
  assert.deepEqual(await refresh(), first);
  const updated = await refresh({ website: true, period: periods[0].replace('12:59', '13:59') });
  assert.equal(updated.length, 1);
  assert.equal(updated[0].sourceUrl, 'https://www.arknights.global/news/777');
  assert.equal(updated[0].expiresAt, '2027-01-22T21:00:00.000Z');
  assert.equal((await refresh())[0].sourceUrl, updated[0].sourceUrl);
});

test('a web-only post or new official cafe article triggers once. Other cafe boards do not', async () => {
  const fetcher = network({ board: [boardItem(2, 100), boardItem(3, 101), boardItem(70, 102)] });
  const discover = state => unpublishedSocial(fetcher, () => ({ content: Buffer.from(JSON.stringify(state)).toString('base64') }), 'main', now, { regions: ['en'] });
  assert.deepEqual(await discover({ seen: [id], cafe: [100, 101] }), ['x-' + id]);
  assert.deepEqual(await discover({ seen: [id], webSeen: [id] }), ['cafe-100', 'cafe-101']);
  assert.deepEqual(await discover({ seen: [id], webSeen: [id], cafe: [100, 101] }), []);
});

test('JP notice and KR cafe links resolve through fixed APIs. Other clubs, user posts and foreign sites are excluded', async () => {
  const state = {};
  const links = 'https://cafe.naver.com/arknightskor/1251816 https://cafe.naver.com/f-e/cafes/29703924/articles/123';
  assert.deepEqual(cafeLinks(links + ' https://cafe.naver.com/anotherclub/789 https://cafe.naver.com.evil/arknightskor/1234'), [1251816, 123]);
  recordSocialFeeds(state, {
    jp: [{ ...post, id: '2135714569020751879', text: 'https://arknights.jp/news/5433' }],
    kr: [{ ...post, id: '2135714752685093269', text: '이벤트 페이지: ' + links }],
  }, now);
  const base = network();
  const candidates = await discoverCampaigns({ campaigns: state.campaigns, now: +now, fetcher: async address => {
    if (address === 'https://www.arknights.jp/api/resource/news/detail?id=5433') return Response.json({ code: 0, data: { id: 5433, content: 'https://birthday-jp.arknights.jp/' } });
    if (address === 'https://article.cafe.naver.com/gw/v4/cafes/29703924/articles/1251816') return Response.json({ result: { article: { menu: { id: 3 }, contentHtml: 'https://birthday-kr.arknights.kr/' } } });
    if (address.endsWith('/articles/123')) return Response.json({ result: { article: { menu: { id: 70 }, contentHtml: 'https://other.arknights.kr/' } } });
    return base(address);
  } });
  assert.equal(candidates.get('https://birthday-jp.arknights.jp/').sourceUrl, 'https://www.arknights.jp/news/5433');
  assert.equal(candidates.get('https://birthday-kr.arknights.kr/').sourceUrl, 'https://cafe.naver.com/f-e/cafes/29703924/articles/1251816');
  assert.ok(!candidates.has('https://other.arknights.kr/'));
});
