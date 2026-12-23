// https://cafe.naver.com/arknightskor/ identifies itself as club 29703924.
// 공지사항 (announcements) and 이벤트 (events). Pinned lists also carry unrelated boards.
const BOARD = 'https://apis.naver.com/cafe-web/cafe-boardlist-api/v1/cafes/29703924';
const MENUS = [3, 2];
export const officialMenu = id => MENUS.includes(id);
export const cafeSource = id => `https://cafe.naver.com/f-e/cafes/29703924/articles/${id}`;
export const cafeApi = id => `https://article.cafe.naver.com/gw/v4/cafes/29703924/articles/${id}`;

export async function cafeArticles({ read, now = Date.now(), report = console.warn }) {
  const articles = new Map();
  for (const menu of MENUS) {
    for (const route of [`menus/${menu}/articles?page=1&pageSize=30`, `notices/menus/${menu}`]) {
      const url = BOARD + '/' + route;
      try {
        const body = await read(url);
        if (!Array.isArray(body.result?.articleList)) throw new Error('Invalid Korean official board');
        for (const { item } of body.result.articleList.slice(0, 30)) {
          if (officialMenu(item?.menuId) && Number.isSafeInteger(item.articleId) && item.articleId > 0
            && Number.isFinite(item.writeDateTimestamp) && item.writeDateTimestamp <= now
            && item.writeDateTimestamp >= now - 180 * 86400_000) articles.set(item.articleId, item);
        }
      } catch (error) { report(error, url); }
    }
  }
  return articles;
}

// Never follow a social link directly. Reconstruct the URL from the fixed club and
// a decimal article ID, then check the returned article's menu before using it.
export function cafeLinks(text) {
  const ids = new Set();
  for (const [link] of String(text).matchAll(/https:\/\/[^\s"'<>\\]+/g)) {
    try {
      const url = new URL(link);
      if (!['cafe.naver.com', 'm.cafe.naver.com'].includes(url.hostname) || url.port || url.username || url.password) continue;
      const match = url.pathname.match(/^\/(?:arknightskor|f-e\/cafes\/29703924\/articles|ca-fe\/web\/cafes\/29703924\/articles)\/([1-9]\d{0,11})\/?$/);
      if (match) ids.add(Number(match[1]));
    } catch { /* not an article URL */ }
  }
  return [...ids];
}
