import { createHash } from 'node:crypto';

const YOSTAR = new Set(['webusstatic.yo-star.com', 'ark-jp-static-online.yo-star.com',
  'ark-kr-static-online-1300509597.yo-star.com', 'ark-us-static-online.yo-star.com']);

/** Include the query. Some KR board URLs select a crop from a much larger sheet. */
export function officialArtPath(source) {
  if (!source?.startsWith('https://') || !URL.canParse(source)) return null;
  const url = new URL(source);
  if (url.port || url.username || url.password || (!YOSTAR.has(url.hostname)
      && !(url.hostname === 'pbs.twimg.com' && url.pathname.startsWith('/media/')))) return null;
  return 'content-art/official-' + createHash('sha256').update(source).digest('hex').slice(0, 24) + '.webp';
}
