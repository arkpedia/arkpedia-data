import { OFFICIAL_USER_AGENT } from '../lib/official-endpoints.mjs';

// The public timeline is only an index. Never use its links, text or media as post data.
const ACCOUNTS = {
  en: { handle: 'ArknightsEN', authorId: '1126470462777610241' },
  jp: { handle: 'ArknightsStaff', authorId: '1027065272371372033' },
  kr: { handle: 'ArknightsKorea', authorId: '1172028546203537409' },
};
const WEEK = 7 * 86400_000;
const IMAGE = /^https:\/\/pbs\.twimg\.com\/(?:media|(?:amplify_video_thumb|ext_tw_video_thumb)\/\d+\/img)\/[\w-]+\.(?:jpg|jpeg|png|webp)(?:\?name=orig)?$/;

function postTime(id) {
  // X Snowflake IDs embed the UTC creation millisecond above the low 22 bits.
  return Number(BigInt(id) >> 22n) + 1288834974657;
}

async function request(fetchImpl, url) {
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(10_000), redirect: 'error', headers: { 'user-agent': OFFICIAL_USER_AGENT },
  });
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
  return response;
}

function normalizePost({ code, tweet }, id, { handle, authorId }) {
  const url = `https://x.com/${handle}/status/${id}`;
  if (code !== 200 || tweet?.id !== id || tweet.url !== url ||
      tweet.author?.id !== authorId || tweet.author.screen_name !== handle ||
      tweet.created_timestamp !== Math.floor(postTime(id) / 1000) ||
      typeof tweet.text !== 'string' || !tweet.text.trim()) {
    throw new Error('inconsistent post identity, date or content');
  }
  if (tweet.replying_to || tweet.replying_to_status || tweet.reposted_by) return null;
  const photos = [];
  for (const { url, width, height, altText, alt_text } of tweet.media?.photos ?? []) {
    if (typeof url !== 'string' || !IMAGE.test(url) || !url.startsWith('https://pbs.twimg.com/media/') ||
        ![width, height].every(n => Number.isSafeInteger(n) && n > 0 && n <= 16384) ||
        photos.some(photo => photo.url === url)) continue;
    const alt = altText ?? alt_text;
    photos.push({ url, width, height, alt: typeof alt === 'string' && alt.trim() ? alt.trim() : null });
  }
  const images = [
    ...(tweet.media?.photos ?? []).map(photo => photo.url),
    ...(tweet.media?.videos ?? []).map(video => video.thumbnail_url),
  ].filter(image => typeof image === 'string' && IMAGE.test(image));
  return {
    id, url, text: tweet.text.trim(), publishedAt: new Date(tweet.created_timestamp * 1000).toISOString(),
    images: [...new Set(images)], photos,
  };
}

export async function fetchRegionalSocialPosts(region, {
  fetchImpl = fetch, ids, skipIds = [], now = Date.now(), warn = console.warn,
} = {}) {
  if (!Object.hasOwn(ACCOUNTS, region)) throw new Error('Unknown social region');
  const { handle } = ACCOUNTS[region];
  if (ids === undefined) {
    const html = await (await request(fetchImpl, `https://teapawt.net/${handle}`)).text();
    const links = new RegExp(`href="/${handle}/status/([0-9]{19})(?:#m)?"`, 'g');
    ids = Array.from(html.matchAll(links), match => match[1]);
  }
  const recent = [...new Set(ids)].filter(id => typeof id === 'string' && /^\d{19}$/.test(id) &&
    postTime(id) >= now - WEEK && postTime(id) <= now);
  if (!recent.length) throw new Error(`No recent @${handle} posts found on timeline`);
  const skip = new Set(skipIds);
  const pending = recent.sort().reverse().slice(0, 20).filter(id => !skip.has(id));
  const posts = [];
  let failed = 0;
  let rateLimited = false;
  for (let i = 0; i < pending.length && !rateLimited; i += 3) {
    const batch = await Promise.all(pending.slice(i, i + 3).map(async id => {
      try {
        const response = await request(fetchImpl, `https://api.fxtwitter.com/${handle}/status/${id}`);
        return normalizePost(await response.json(), id, ACCOUNTS[region]);
      } catch (error) {
        failed++;
        if (error.status === 429) rateLimited = true;
        warn(`Skipping @${handle} post ${id}: ${error.message}`);
        return null;
      }
    }));
    posts.push(...batch.filter(Boolean));
  }
  if (rateLimited || (failed && !posts.length)) throw new Error(`Unable to verify @${handle} feed`);
  return posts;
}
