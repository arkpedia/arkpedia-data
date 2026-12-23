import { cafeLinks } from './official-cafe.mjs';
import { noticeLinks } from './regional-social-notices.mjs';
import { fetchRegionalSocialPosts } from './regional-social-feed.mjs';
import { isRegionalAnnouncement } from './regional-social-news.mjs';
import { DAY, isAnnouncement } from './global-social-news.mjs';

// This module is also used in the dispatcher's sparse checkout. Store only
// campaign entry links and article IDs. A URL is never a confirmed campaign.
const domains = { en: 'arknights.global', jp: 'arknights.jp', kr: 'arknights.kr' };
export const SOCIAL_REGIONS = Object.keys(domains);

export function campaignEntry(value, region) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const domain = domains[region];
    if (!domain || !url.hostname.endsWith('.' + domain)) return null;
    const label = url.hostname.slice(0, -domain.length - 1);
    if (!/^[a-z0-9-]+$/.test(label) || /^(www|user|account|support|login|store|wiki|mail|api)$/.test(label)) return null;
    if (!['/', '/index.html'].includes(url.pathname)) return null;
    return url.origin + '/';
  } catch { return null; }
}

export function campaignEvidence(region, post) {
  const urls = [...new Set([...post.text.matchAll(/https:\/\/[^\s"'<>\\]+/g)]
    .map(([link]) => campaignEntry(link, region)).filter(Boolean))];
  const notices = noticeLinks(post.text, region);
  // A collection or skin post can link an unrelated cafe menu. Only campaign
  // leads need detail lookup here. The official board lists are checked separately.
  const cafe = region === 'kr' && /이벤트|페이지|웹사이트/.test(post.text) ? cafeLinks(post.text) : [];
  if (!urls.length && !notices.length && !cafe.length) return null;
  return { region, id: post.id, sourceUrl: post.url, publishedAt: post.publishedAt, urls, notices, cafe };
}

export function shouldDispatch(region, post, state) {
  if (campaignEvidence(region, post) && (region !== 'en' || !state.webSeen?.includes(post.id))) return true;
  if (region === 'en') return !state.seen.includes(post.id) && isAnnouncement(post);
  return isRegionalAnnouncement(region, post);
}

export async function socialFeeds(state, { fetchImpl, now, warn = console.warn, regions = SOCIAL_REGIONS }) {
  // Older Global snapshots already marked web campaigns seen as unsupported.
  // Keep that launch history and give campaign discovery its own first pass.
  const entries = await Promise.all(regions.map(async region => {
    const skipIds = region === 'en' ? (state.webSeen ?? []).filter(id => state.seen.includes(id)) : state.regional?.[region]?.seen ?? [];
    try {
      return [region, await fetchRegionalSocialPosts(region, { fetchImpl, now: +now, skipIds, warn })];
    } catch (error) {
      warn(`Official social feed ${region} unavailable: ${error.message}`);
      return [region, null];
    }
  }));
  return Object.fromEntries(entries);
}

const seenIds = (old, posts) => [...new Set([...old, ...posts.map(post => post.id)])].sort().slice(-256);
export function recordSocialFeeds(state, feeds, now) {
  const campaigns = new Map((state.campaigns ?? []).filter(row => +now - Date.parse(row.publishedAt) <= 31 * DAY)
    .map(row => [row.id, row]));
  for (const [region, posts] of Object.entries(feeds)) {
    if (!posts) continue;
    for (const post of posts) {
      const evidence = campaignEvidence(region, post);
      if (evidence) campaigns.set(post.id, evidence);
    }
    if (region === 'en') {
      state.webSeen = seenIds(state.webSeen ?? [], posts);
      continue;
    }
    state.regional ??= {};
    const old = state.regional[region] ?? { seen: [], posts: [] };
    const announcements = new Map(old.posts.filter(row => +now - Date.parse(row.publishedAt) <= 31 * DAY).map(row => [row.id, row]));
    for (const post of posts.filter(post => isRegionalAnnouncement(region, post))) {
      const { id, url, text, publishedAt } = post;
      announcements.set(id, { id, url, text, publishedAt });
    }
    state.regional[region] = { seen: seenIds(old.seen, posts), posts: [...announcements.values()] };
  }
  state.campaigns = [...campaigns.values()];
}
