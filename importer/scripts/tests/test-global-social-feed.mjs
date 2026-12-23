import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchGlobalSocialPosts } from '../sync/global-social-feed.mjs';

// IDs and creation seconds from the seven Global IS7 launch posts, Dec 21–23 2026.
const times = new Map([
  ['2134846327486062835', 1797822002],
  ['2134861417174237420', 1797825600],
  ['2134936932098707795', 1797843604],
  ['2135208718094520639', 1797908403],
  ['2135223809581973674', 1797912001],
  ['2135555998249316852', 1797991201],
  ['2135571115481382923', 1797994805],
]);
const ids = [...times.keys()];
const options = { now: Date.parse('2026-12-23T12:00Z'), warn() {} };
const photo = 'https://pbs.twimg.com/media/HZz_AGCbMAARX2Z.jpg?name=orig';
const thumbnail = 'https://pbs.twimg.com/amplify_video_thumb/2133864286670012416/img/F2gdZyx-J_aZJ6qP.jpg';
function post(id) {
  return {
    id, url: `https://x.com/ArknightsEN/status/${id}`, created_timestamp: times.get(id),
    author: { id: '1126470462777610241', screen_name: 'ArknightsEN' },
    text: 'Official text', media: id === ids[2] ? { videos: [{ thumbnail_url: thumbnail }] } :
      { photos: [photo, photo, 'http://pbs.twimg.com/media/a.jpg', 'https://pbs.twimg.com.evil/media/a.jpg',
        'https://pbs.twimg.com/media/../a.jpg', 'https://pbs.twimg.com/media/a.jpg?redirect=evil'].map(url => ({ url, width: 1920, height: 1080, altText: ' Theme effects ' })) },
  };
}

test('timeline only supplies IDs, verified posts are deduplicated and skipped on repeat', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    assert.match(init.headers['user-agent'], /^ArkpediaBot/);
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
    if (url === 'https://teapawt.net/ArknightsEN') {
      return new Response([...ids, ids[0], '9999999999999999999', '1000000000000000000', '../evil']
        .map(id => `<a href="/ArknightsEN/status/${id}#m">Untrusted text</a>`).join('') +
        '<a href="/Another/status/2135684346824610133#m"></a>');
    }
    assert.match(url, /^https:\/\/api\.fxtwitter\.com\/ArknightsEN\/status\/\d{19}$/);
    const id = url.split('/').pop();
    calls.push(id);
    return Response.json({ code: 200, tweet: post(id) });
  };
  const posts = await fetchGlobalSocialPosts({ ...options, fetchImpl });
  assert.deepEqual(posts.map(p => p.id), [...ids].reverse());
  for (const p of posts) {
    assert.deepEqual(p, { id: p.id, url: post(p.id).url, publishedAt: new Date(times.get(p.id) * 1000).toISOString(),
      text: 'Official text', images: [p.id === ids[2] ? thumbnail : photo],
      photos: p.id === ids[2] ? [] : [{ url: photo, width: 1920, height: 1080, alt: 'Theme effects' }] });
  }
  assert.deepEqual(await fetchGlobalSocialPosts({ ...options, fetchImpl, skipIds: ids }), []);
  assert.deepEqual(calls.sort(), ids);
});

test('rejects mismatched author, URL, timestamp and ID, ignores replies and reposts', async () => {
  const overrides = [{ author: { ...post(ids[0]).author, id: '1' } }, { author: { ...post(ids[0]).author, screen_name: 'Other' } },
    { url: 'https://example.com' }, { created_timestamp: times.get(ids[0]) }, { id: ids[0] },
    { replying_to_status: ids[1] }, { reposted_by: {} }];
  for (const override of overrides) {
    const fetchImpl = async url => {
      const id = url.split('/').pop();
      return Response.json({ code: 200, tweet: { ...post(id), ...(id === ids[1] ? override : {}) } });
    };
    const posts = await fetchGlobalSocialPosts({ ...options, fetchImpl, ids: ids.slice(0, 2) });
    assert.deepEqual(posts.map(p => p.id), [ids[0]]);
  }
});

test('unreadable index, invalid status IDs, broken lookup and throttling fail visibly', async () => {
  await assert.rejects(fetchGlobalSocialPosts({ ...options, fetchImpl: async () => new Response('unavailable') }), /No recent/);
  await assert.rejects(fetchGlobalSocialPosts({ ...options, ids: ['../evil', 213], fetchImpl: assert.fail }), /No recent/);
  await assert.rejects(fetchGlobalSocialPosts({ ...options, ids, fetchImpl: async () => new Response('broken') }), /Unable to verify/);
  let calls = 0;
  await assert.rejects(fetchGlobalSocialPosts({ ...options, ids, fetchImpl: async () => {
    calls++;
    return new Response('', { status: 429 });
  } }), /Unable to verify/);
  assert.equal(calls, 3);
});

test('gallery preserves photo dimensions and omits invalid sizes, thumbnails and invented alt text', async () => {
  const tweet = post(ids[0]);
  tweet.media.photos = [
    { url: thumbnail, width: 1920, height: 1080 },
    { url: photo, width: 1920, height: 2389 },
    { url: 'https://pbs.twimg.com/media/a.jpg', width: '1200', height: 800 },
    { url: 'https://pbs.twimg.com/media/b.jpg', width: 1920, height: -1 },
    { url: 'https://pbs.twimg.com/media/c.jpg', width: 1920, height: 1080, alt_text: 'Mechanisms' },
  ];
  const [record] = await fetchGlobalSocialPosts({
    ...options, ids: [tweet.id], fetchImpl: async () => Response.json({ code: 200, tweet }),
  });
  assert.deepEqual(record.photos, [
    { url: photo, width: 1920, height: 2389, alt: null },
    { url: 'https://pbs.twimg.com/media/c.jpg', width: 1920, height: 1080, alt: 'Mechanisms' },
  ]);
});

test('repeat with 20 verified posts avoids backfilling older links from a crowded timeline', async () => {
  const crowded = Array.from({ length: 21 }, (_, i) => String(BigInt(ids[0]) + BigInt(i)));
  assert.deepEqual(await fetchGlobalSocialPosts({
    ...options, ids: crowded, skipIds: crowded.slice(1), fetchImpl: assert.fail,
  }), []);
});
