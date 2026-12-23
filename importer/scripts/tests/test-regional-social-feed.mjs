import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchRegionalSocialPosts } from '../sync/regional-social-feed.mjs';
import { fetchCampaignNotice, noticeLinks } from '../sync/regional-social-notices.mjs';
import { campaignLinks, REGIONS } from '../sync/sync-community-web-events.mjs';

// Minimal excerpts from the two 2026-12-23 launch posts. JP linked an
// announcement, KR the campaign itself. The host labels differ by region.
const fixtures = [
  { region: 'jp', handle: 'ArknightsStaff', authorId: '1027065272371372033',
    id: '2135714569020751879', created: 1798029007, text: '▼詳細\nhttps://arknights.jp/news/5433',
    campaign: 'https://happy-birthday-amiya-2026.arknights.jp/' },
  { region: 'kr', handle: 'ArknightsKorea', authorId: '1172028546203537409',
    id: '2135714752685093269', created: 1798029051, text: "📘'별빛 다이어리' 이벤트 페이지: https://happy-birthday-2026-amiya.arknights.kr/",
    campaign: 'https://happy-birthday-2026-amiya.arknights.kr/' },
];

for (const { region, handle, authorId, id, created, text, campaign } of fixtures) {
  test(`${region} verifies the official account before discovering a campaign`, async () => {
    const url = `https://x.com/${handle}/status/${id}`;
    const author = { id: authorId, screen_name: handle };
    const options = { now: Date.parse('2026-12-23T14:00:00Z'), warn() {}, fetchImpl: async (request, init) => {
      assert.equal(init.redirect, 'error');
      if (request === `https://teapawt.net/${handle}`) return new Response(`<a href="/${handle}/status/${id}#m">https://fake.arknights.${region}/</a>`);
      assert.equal(request, `https://api.fxtwitter.com/${handle}/status/${id}`);
      return Response.json({ code: 200, tweet: { id, author, url, created_timestamp: created, text } });
    } };
    const [post] = await fetchRegionalSocialPosts(region, options);
    assert.equal(post.url, url);
    assert.equal(post.text, text);
    const server = REGIONS.find(r => r.id === region);
    const links = noticeLinks(post.text, server);
    assert.deepEqual(links, region === 'jp' ? ['https://www.arknights.jp/news/5433'] : []);
    const html = links.length ? await fetchCampaignNotice(links[0], server, { fetchImpl: async (request, init) => {
      assert.equal(request, 'https://www.arknights.jp/api/resource/news/detail?id=5433');
      assert.equal(init.redirect, 'error');
      return Response.json({ code: 0, data: { id: 5433, content: '<a href="https://happy-birthday-amiya-2026.arknights.jp">詳細</a>' } });
    } }) : post.text;
    assert.deepEqual(campaignLinks(html, server), [campaign]);
    author.id = fixtures.find(f => f.region !== region).authorId;
    await assert.rejects(fetchRegionalSocialPosts(region, options), /Unable to verify/);
  });
}

test('notice discovery only accepts the matching official news API and article', async () => {
  const en = 'https://www.arknights.global/news/5436';
  assert.deepEqual(noticeLinks(en + '?utm=test\n' + en, 'en'), [en]);
  for (const value of [en, 'https://arknights.jp.evil/news/5433', 'https://arknights.jp/news/5433/other',
    'https://arknights.jp@evil.example/news/5433', 'http://arknights.jp/news/5433']) {
    assert.deepEqual(noticeLinks(value, 'jp'), []);
    await assert.rejects(fetchCampaignNotice(value, 'jp', { fetchImpl: assert.fail }), /Invalid regional/);
  }
  await assert.rejects(fetchCampaignNotice(en, 'en', { fetchImpl: async request => {
    assert.equal(request, 'https://www.arknights.global/api/resource/news/detail?id=5436');
    return Response.json({ code: 0, data: { id: 5433, content: 'unrelated' } });
  } }), /inconsistent/);
});
