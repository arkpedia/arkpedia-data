import { DAY } from './global-social-news.mjs';

// Permanent themes have no regional activity window. Reviewed names from JP
// https://www.arknights.jp/news/5365 and KR https://cafe.naver.com/arknightskor/1251551.
const reviewedThemes = {
  rogue_6: { jp: '堕落者の黒流樹海', kr: '침몰자의 블랙 플로우' },
};

const launch = {
  jp: /(?:イベント|サイドストーリー|オムニバスストーリー|統合戦略|生息演算|危機契約|キャンペーン)/i,
  kr: /(?:이벤트|Side\s*Story|스토리 모음집|통합 전략|생존 연산|위기 협약)/i,
};
const opening = { jp: /開催|開放|開始|登場/, kr: /개방|개최|시작|진행|오픈/ };
const unrelated = /(?:웹\s*이벤트|이벤트 페이지|이벤트 캘린더|통계 보고|당첨자|공모전|트레일러|점검|WEBイベント|特設サイト|メンテナンス|プレゼント|抽選|PV\b)/i;
const normalize = text => text.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const rerun = /復刻|재개방/;

export function isRegionalAnnouncement(region, { text }) {
  if (!launch[region]?.test(text) || !opening[region].test(text) || unrelated.test(text)) return false;
  const head = text.trim().split(/\n\s*\n/)[0];
  if (region === 'jp') return !/リマインド|栄光の軌跡|特殊褒章/.test(head) && launch.jp.test(head);
  return launch.kr.test(head) && (!/통합 전략/.test(head) || opening.kr.test(head));
}

// Only match the named subject, never a reward, trailer or related event in
// the body. A rerun must be explicitly named as one in both records.
function subject(region, text, social) {
  const head = text.trim().split(/\s+\/\s+|\n\s*\n/)[0];
  if (unrelated.test(head)) return null;
  if (!social && region === 'jp' && /^「[^」]+」$/.test(head)) return normalize(head.slice(1, -1));
  if (!launch[region].test(head)) return null;
  if (!social && region === 'kr' && /통합 전략/.test(head) && !opening.kr.test(head)) return null;
  const title = region === 'jp' ? head.match(/[「『]([^」』]+)[」』]/)?.[1]
    : head.match(/['‘“"]([^'’”"]+)['’”"]/)?.[1] ?? head.match(/\[통합 전략\s*[-–]\s*([^\]]+)\]/)?.[1];
  return title && normalize(title);
}

/** Attach links only. Global mode time limits candidate age, never dates the region. */
export function regionalNewsSources(region, { events, windows, notices, posts, previous = {}, topics = {} }) {
  const known = events.flatMap(event => {
    const row = windows[event.name];
    const theme = /^rogue_\d+$/.test(event.modeId) ? topics[event.modeId]?.name ?? reviewedThemes[event.modeId]?.[region] : null;
    const local = row?.localName ?? theme;
    const start = Date.parse(row?.startAt ?? event.global?.startAt);
    if (!local || !Number.isFinite(start)) return [];
    return [{ name: event.name, start, repeat: rerun.test(local), title: normalize(local.replace(/・復刻$|\s*\(재개방\)$/, '')) }];
  });
  const sources = Object.fromEntries(events.filter(event => Object.hasOwn(previous, event.name)).map(event => [event.name, previous[event.name]]));
  function match(text, time, social) {
    const title = subject(region, text, social);
    if (!title || title.length < 2) return;
    const rows = known.filter(row => row.title === title && row.repeat === rerun.test(text)
      && time >= row.start - 31 * DAY && time <= row.start + DAY);
    if (rows.length === 1) return rows[0].name;
  }
  for (const post of posts) {
    const handle = region === 'jp' ? 'ArknightsStaff' : 'ArknightsKorea';
    if (!/^\d{19}$/.test(post.id) || post.url !== `https://x.com/${handle}/status/${post.id}` || !isRegionalAnnouncement(region, post)) continue;
    const name = match(post.text, Date.parse(post.publishedAt), true);
    if (name) sources[name] ??= post.url;
  }
  for (const notice of notices) {
    if (!notice.title) continue;
    const name = match(notice.title, notice.publishTime, false);
    if (name && (!sources[name] || sources[name].startsWith('https://x.com/'))) sources[name] = notice.url;
  }
  return sources;
}
