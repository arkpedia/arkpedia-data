import { OFFICIAL_USER_AGENT } from '../lib/official-endpoints.mjs';

// JP and EN sometimes announce a web campaign via the game's news page.
// Only request the fixed regional API, never an arbitrary URL from a post.
function notice(value, region) {
  const id = region?.id ?? region;
  const host = id === 'en' ? 'arknights.global' : id === 'jp' ? 'arknights.jp' : null;
  const match = /^https:\/\/(?:www\.)?(arknights\.(?:global|jp))\/news\/([1-9]\d{0,9})\/?(?:[?#][^\s]*)?$/i.exec(value);
  if (!match || match[1].toLowerCase() !== host) return null;
  return { origin: `https://www.${host}`, article: match[2] };
}

export function noticeLinks(text, region) {
  const links = new Set();
  for (const [url] of String(text).matchAll(/https:\/\/[^\s<>"'、。]+/gi)) {
    const match = notice(url, region);
    if (match) links.add(`${match.origin}/news/${match.article}`);
  }
  return [...links];
}

export async function fetchCampaignNotice(url, region, { fetchImpl = fetch } = {}) {
  const match = notice(url, region);
  if (!match) throw new Error('Invalid regional news URL');
  const response = await fetchImpl(`${match.origin}/api/resource/news/detail?id=${match.article}`, {
    signal: AbortSignal.timeout(10_000), redirect: 'error', headers: { 'user-agent': OFFICIAL_USER_AGENT },
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} for regional news`);
  const { code, data } = await response.json();
  if (code !== 0 || String(data?.id) !== match.article || typeof data.content !== 'string' || !data.content.trim()) {
    throw new Error('Missing or inconsistent regional news article');
  }
  return data.content;
}
