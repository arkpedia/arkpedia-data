/**
 * JP and KR events and banners their own official notices announce before their clients list them.
 *
 * A server's client names an event days after its notice does (the patch that opens it), and some
 * campaigns never get a row. Until then the regional schedule had no window, and the site fell back
 * to Global's opening: Bolívar Diagnosed, eight hours late in JP and KR (2026-12-16). Here each
 * notice gives its event's window, name and, through the board, art.
 *
 * Times are only ever the server's own:
 *   - JP's news post prints the stages', the store's and the banner's intervals.
 *   - KR's cafe post prints the event's opening and the banner's interval in text. The event's close
 *     is only in the notice picture, read with OCR (readNoticePicture), whose English model misreads
 *     the Korean letters between the digits. So the picture is asked to confirm a close, not to
 *     give one: some line must show the post's opening followed by the expected close.
 *
 * Which Global event a notice means is settled by what both print, since no id joins them before
 * the client does: the same opening day and, on each server's own clock, the same close (so it was
 * for all 45 events each server shared with Global from June 2025 to December 2026), and the same
 * kind of event. Exactly one notice for exactly one event, or neither is used (matchNotices).
 * Global's window only picks the event; an event whose regional notice cannot be read gets no
 * window and is reported (missingWindows), as is one whose own art is missing.
 *
 * A client row outranks all of this, and so does a reviewed row (config/regional-event-notices.json).
 */
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { PNG } from 'pngjs';
import { getBytes } from '../lib/official-endpoints.mjs';
import { serverInstant, SERVER_TIME } from '../../lib/time/servers.mjs';
import { boardArt, regionalPoolId, templatePictures } from './regional-board.mjs';

/** The mark on a window that rests on a notice alone. */
export const NOTICE_SIGNAL = 'notice';
/** An event opening this soon without its own window, or its own art, is reported. */
export const REPORT_DAYS = 7;
/** How long a client-listed event's KR notice picture is asked for its art. */
const ART_DAYS = 45;
const DAY = 86_400_000, MINUTE = 60_000;
const fold = text => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/** An instant as the server's wall clock, 'YYYY-MM-DDTHH:MM'. */
export const wall = (instant, server) => new Date((typeof instant === 'number' ? instant : Date.parse(instant)) + SERVER_TIME[server].offset * 3_600_000).toISOString().slice(0, 16);
const day = (instant, server) => wall(instant, server).slice(0, 10);

/** What kinds of event a title names. A hard kind must be in both titles or in neither. */
const KINDS = {
  story: /\[Story Collection\]|オムニバスストーリー|스토리 모음집/i,
  rerun: /\bRerun\b|復刻|재개방/i,
  crisis: /Contingency Contract|危機契約|위기 협약/i,
  duel: /Duel Channel|デュエルチャンネル|듀얼 채널/i,
};
export const sameKind = (a, b) => Object.values(KINDS).every(kind => kind.test(a) === kind.test(b));

const JP_STAMP = String.raw`(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日\s*(?:[（(][^）)]*[）)])?\s*(\d{1,2}):([0-5]\d)`;
const KR_STAMP = String.raw`(?:(\d{4})년\s*)?(\d{1,2})월\s*(\d{1,2})일\s*(?:\([^)]*\))?\s*(\d{1,2}):([0-5]\d)`;

/** A stamp's instant. Without a year it is the one nearest the post's own day. */
function instant([year, month, date, hour, minute], publishTime, server) {
  const at = y => serverInstant(y, +month, +date, +hour, server) + +minute * MINUTE;
  if (year) return at(+year);
  const posted = new Date(publishTime).getUTCFullYear();
  return [posted - 1, posted, posted + 1].map(at).sort((a, b) => Math.abs(a - publishTime) - Math.abs(b - publishTime))[0];
}

/** Every interval a text prints, [{ start, end }]; the last printed minute is played, so it closes one later. */
function intervals(text, stamp, publishTime, server) {
  return [...text.matchAll(new RegExp(`${stamp}\\s*[~〜～]\\s*${stamp}`, 'gu'))].map(m => {
    const start = instant(m.slice(1, 6), publishTime, server);
    const end = instant([m[6] ?? m[1], ...m.slice(7, 11)], publishTime, server) + MINUTE;
    return { start, end: end <= start && !m[6] ? instant([String(new Date(start).getUTCFullYear() + 1), ...m.slice(7, 11)], publishTime, server) + MINUTE : end };
  }).filter(({ start, end }) => end > start && end - start <= 60 * DAY);
}
const iso = time => new Date(time).toISOString();
const span = rows => (rows.length ? { startAt: iso(Math.min(...rows.map(row => row.start))), endAt: iso(Math.max(...rows.map(row => row.end))) } : null);

/** The lines under one ▼ label, up to the next label, section or note. */
function under(lines, label) {
  const at = lines.findIndex(line => label.test(line));
  if (at < 0) return '';
  const rest = lines.slice(at + 1), stop = rest.findIndex(line => /^[▼◆※]/.test(line));
  return rest.slice(0, stop < 0 ? undefined : stop).join('\n');
}

/** A JP news post: { event, banners }, each with its window and JP name; event null for a post that opens none. */
export function readJpNotice(post) {
  const lines = post.lines ?? [], sections = [];
  for (const line of lines) {
    if (/^◆/.test(line)) sections.push({ title: line, lines: [] });
    else sections.at(-1)?.lines.push(line);
  }
  const read = (rows, label) => span(intervals(under(rows, label), JP_STAMP, post.publishTime, 'jp'));
  const name = text => text?.match(/「([^」]+)」/)?.[1] ?? null;
  const text = lines.join('\n');
  let window = read(lines, /^▼イベント開催期間/), localName = null;
  if (window) {
    localName = name(text.match(/(?:オムニバスストーリー|サイドストーリー|期間限定イベント)「[^」]+」/)?.[0]) ?? name(post.title) ?? post.title;
    // A crisis season's own name is its whole title: 「澄墨」 is only the battleplan.
    if (KINDS.crisis.test(post.title)) localName = post.title;
    const shop = read(lines, /^▼報酬受取期間/);
    if (shop && shop.endAt > window.endAt) window = { ...window, shopEndAt: shop.endAt };
  } else {
    const campaign = sections.find(section => /^◆\s*コラボキャンペーン「/.test(section.title));
    window = campaign ? read(campaign.lines, /^▼開催期間/) : null;
    localName = name(campaign?.title);
  }
  const banners = sections.filter(section => /スカウト「[^」]+」\s*$/.test(section.title)).flatMap(section => {
    const open = read(section.lines, /^▼開催期間/);
    return open ? [{ ...open, localName: name(section.title), title: section.title, timingSource: post.url }] : [];
  });
  return { event: window && localName ? { ...window, localName, boardName: fold(post.title).includes(fold(localName)) ? null : post.title, title: post.title, timingSource: post.url, day: day(post.publishTime, 'jp') } : null, banners };
}

/** A KR cafe post: { event, banners }. The event has no close: the picture confirms it. */
export function readKrNotice(post) {
  const text = (post.lines ?? []).join('\n');
  const quoted = part => part.match(/'([^']+)'/)?.[1] ?? part.match(/\[([^\]]+)\]\s*(?:개방|$)/)?.[1] ?? null;
  const own = { title: post.title, timingSource: post.url, day: day(post.publishTime, 'kr') };
  const open = intervals(text, KR_STAMP, post.publishTime, 'kr');
  if (/헤드헌팅/.test(post.title.split(' / ')[0])) {
    const localName = quoted(post.title);
    // The Kernel and Standard rotations have client rows; their posts quote the rotation, not a name.
    return { event: null, banners: localName && !/헤드헌팅/.test(localName) && open.length === 1 ? [{ ...span(open), localName, ...own }] : [] };
  }
  // The event's own post announces its opening; trailers, calendars and previews of it do not count.
  const starts = [...text.matchAll(new RegExp(`${KR_STAMP}\\s*부터 개방`, 'gu'))];
  if (starts.length !== 1 || !/보고드리니/.test(text)) return { event: null, banners: [] };
  const first = post.title.split(' / ')[0].trim();
  const localName = KINDS.crisis.test(first) ? first : quoted(first) ?? first;
  return { event: { startAt: iso(instant(starts[0].slice(1, 6), post.publishTime, 'kr')), localName, ...own, title: first }, banners: [] };
}

/** Global records with an official Global window to compare, { name, record, window }, listed here or not. */
const globalEvents = events => events.filter(event => !event.modeId && event.global?.startAt && event.global?.endAt && event.global.timingSource
  && !/estimat|predict|withdrawn/i.test(event.global.note ?? '')).map(event => ({ record: event, name: event.name, window: event.global }));
const globalBanners = banners => banners.filter(banner => banner.global_window?.startAt && banner.global_window?.endAt && !banner.global_date_estimated)
  .map(banner => ({ record: banner, name: banner.name, window: banner.global_window }));
const unlisted = (candidates, windows) => candidates.filter(({ name }) => !windows[name]);

/** A listed window a notice is about: the same name and opening. */
const names = (notice, window) => window.startAt === notice.startAt && fold(window.localName).length > 1
  && (fold(window.localName).startsWith(fold(notice.localName)) || fold(notice.localName).startsWith(fold(window.localName)));

/**
 * The notices that may name a record this server has not listed: not one that names a listed
 * window, nor one whose interval a listed window no notice names also has (its notice may be this
 * one under another name). `close(notice, endAt)` is whether the notice shows that close.
 */
export function openNotices(notices, windows, close = (notice, endAt) => notice.endAt === endAt) {
  const listed = Object.values(windows), unnamed = listed.filter(window => !notices.some(notice => names(notice, window)));
  return notices.filter(notice => !listed.some(window => names(notice, window)) && !unnamed.some(window => window.startAt === notice.startAt && close(notice, window.endAt)));
}

/**
 * One notice to one Global record: the same opening day, the same close on each server's clock
 * (`close(notice, window)`, so KR can ask its picture) and, for events, the same kind. A notice two
 * records fit, or a record two notices fit, joins nothing. [{ notice, name, record, window }].
 */
export function matchNotices(notices, candidates, server, { kinds = false, close = (notice, window) => wall(notice.endAt, server) === wall(window.endAt, 'en') } = {}) {
  const pairs = notices.flatMap(notice => candidates.filter(({ name, window }) => day(notice.startAt, server) === day(window.startAt, 'en')
    && (!kinds || sameKind(notice.title, name)) && close(notice, window)).map(candidate => ({ notice, ...candidate })));
  return pairs.filter(pair => pairs.filter(other => other.notice === pair.notice).length === 1 && pairs.filter(other => other.name === pair.name).length === 1);
}

/* ---- KR's notice picture ----------------------------------------------------------- */

/**
 * How well an OCR line shows a KR stamp after `before`: 0 at best, Infinity when it does not. The
 * digits survive; 월 and 일 each become one character, at times none or two ("128179" is 12월 17일),
 * so the count of odd ones tells two readings of the same digits apart: "12172" is 1월 17일 (1),
 * and 1월 7일 only with two characters for 월.
 */
function ocrDistance(text, at, before) {
  const [, month, date, hour, minute] = wall(at, 'kr').match(/-(\d\d)-(\d\d)T(\d\d):(\d\d)/);
  let best = Infinity;
  for (const m of [0, 1, 2]) for (const d of [0, 1, 2]) {
    const odd = Math.abs(m - 1) + Math.abs(d - 1);
    if (odd < best && new RegExp(`${before}${+month}\\S{${m}}\\s?${+date}[^\\s~]{${d}}\\s?${hour}:?${minute}`).test(text)) best = odd;
  }
  return best;
}
const daysFrom = (at, from, to) => Array.from({ length: to - from + 1 }, (_, i) => at + (from + i) * DAY).filter(other => other !== at);
/** Whether an OCR line shows an opening, the post's own, and no day near it better. */
export function showsOpening(text, start) {
  const at = Date.parse(start), distance = ocrDistance(text, at, '(?:^|\\D)');
  return distance < Infinity && daysFrom(at, -15, 15).every(other => ocrDistance(text, other, '(?:^|\\D)') >= distance);
}
/** Whether an OCR line shows this interval: the opening, then this close and no other day of the
 *  month after the opening as well. "128179 16:00 ~ 128 24% 03:59" is 12월 17일 16:00 ~ 12월 24일 03:59. */
export function showsInterval(text, start, close) {
  if (!showsOpening(text, start)) return false;
  const at = Date.parse(close) - MINUTE, after = '\\d\\d:?\\d\\d\\s*[^\\d\\s]?\\s*', distance = ocrDistance(text, at, after);
  const length = Math.round((at - Date.parse(start)) / DAY);
  return distance < Infinity && daysFrom(at, 1 - length, 30 - length).every(other => ocrDistance(text, other, after) > distance);
}

/** The event's key art in the picture: the wide card whose bottom edge sits just above one of the
 *  first lines showing its opening, { x, y, width, height }, or null. `png` is the decoded strip. */
export function noticeCard(png, lines) {
  const { width, height, data } = png;
  const differs = (a, b) => Math.abs(data[a] - data[b]) + Math.abs(data[a + 1] - data[b + 1]) + Math.abs(data[a + 2] - data[b + 2]) > 15;
  const row = y => { let n = 0; for (let x = 110; x < 890; x++) if (differs((y * width + x) * 4, ((y - 1) * width + x) * 4)) n++; return n / 780; };
  const rows = Array.from({ length: height }, (_, y) => (y ? row(y) : 0));
  // The first date line with a card over it is the event's: later cards are its store's and banner's.
  let card = null;
  for (const { y } of lines.slice(0, 3)) {
    const found = [];
    for (let top = Math.max(1, y - 370); top < y - 240; top++) for (let tall = 240; tall <= 300; tall++) {
      const bottom = top + tall, gap = y - bottom;
      if (gap < 10 || gap > 70 || bottom >= height || Math.min(rows[top], rows[bottom]) < 0.6) continue;
      found.push({ top, tall, score: rows[top] + rows[bottom] });
    }
    const best = Math.max(...found.map(option => option.score));
    // Nested frames tie: the innermost is the art.
    if (best >= 1.5) { card = found.filter(option => option.score >= best - 0.05).sort((a, b) => a.tall - b.tall || b.score - a.score)[0]; break; }
  }
  if (!card) return null;
  const { top, tall } = card;
  const column = x => { let n = 0; for (let y = top + 8; y < top + tall - 8; y++) if (differs((y * width + x) * 4, (y * width + x - 1) * 4)) n++; return n / (tall - 16); };
  // Its two sides, as a pair at the template's width (some notices set the card further left).
  const columns = Array.from({ length: width }, (_, x) => (x >= 55 && x <= 960 ? column(x) : 0));
  let sides = { left: 94, wide: Math.min(811, width - 94), score: 0.7 };
  for (let left = 55; left <= 106; left++) for (let wide = 806; wide <= 890 && left + wide < width; wide++) {
    const score = columns[left] + columns[left + wide];
    if (score > sides.score) sides = { left, wide, score };
  }
  return { x: sides.left, y: top, width: sides.wide, height: tall };
}

/** A Tesseract reader for a whole picture: its lines with their height, top first. Call `close` when done. */
export async function pictureReader() {
  const { createWorker } = await import('tesseract.js');
  const require = createRequire(import.meta.url);
  const langPath = path.join(path.dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int');
  const worker = await createWorker('eng', 1, { langPath, cacheMethod: 'none', gzip: true });
  await worker.setParameters({ tessedit_pageseg_mode: '11' });
  return {
    lines: async image => ((await worker.recognize(image, {}, { blocks: true })).data.blocks ?? []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines))
      .map(line => ({ y: line.bbox.y0, text: line.text.trim() })).sort((a, b) => a.y - b.y),
    close: () => worker.terminate(),
  };
}

const KR_PICTURE = /https:\/\/ark-kr-static-online[a-z0-9-]*\.yo-star\.com\/announce\/images\/\d{8}\/[a-f0-9]+\.(?:jpe?g|png)/g;
/** How much of the strip is read: its first event section. KR's host crops and converts it (Tencent COS). */
const READ_HEIGHT = 3200;

/** The board's own item for a KR event post: the one event notice it showed that day, else the one naming the event. */
export function krBoardItem(notice, board) {
  const items = (board?.bulletins ?? []).filter(item => item.kind === 'event' && /이벤트 안내$/.test(item.title ?? '') && item.displayDate === notice.day);
  const named = items.filter(item => fold(item.heading).includes(fold(notice.localName)));
  return (named.length === 1 ? named : items.length === 1 ? items : [null])[0];
}

/**
 * The notice picture behind a KR board item: { lines, source, art }, or null when its page has no
 * single strip. `art` is the host's crop of the event's card, { url, sha1, bytes }, or null.
 */
export async function readNoticePicture(item, board, { startAt, fetcher, reader }) {
  const pages = (board.notices ?? []).filter(notice => notice.url && notice.title === item.title && notice.date === item.displayDate);
  if (pages.length !== 1) return null;
  const pictures = [...new Set((await getBytes(pages[0].url, fetcher)).toString('utf8').match(KR_PICTURE) ?? [])].filter(url => url !== item.image?.url);
  if (pictures.length !== 1) return null;
  const [url] = pictures;
  const strip = await getBytes(`${url}?imageMogr2/cut/1000x${READ_HEIGHT}x0x0/format/png`, fetcher);
  const lines = await reader.lines(strip);
  const card = noticeCard(PNG.sync.read(strip), lines.filter(line => showsOpening(line.text, startAt)));
  if (!card) return { lines, source: pages[0].url, art: null };
  const crop = `${url}?imageMogr2/cut/${card.width}x${card.height}x${card.x}x${card.y}/format/webp`;
  const bytes = await getBytes(crop, fetcher);
  return { lines, source: pages[0].url, art: { url: crop, sha1: crypto.createHash('sha1').update(bytes).digest('hex'), bytes: bytes.length } };
}

/* ---- the join ---------------------------------------------------------------------- */

/**
 * The windows a server's notices add to its client's: { events, banners } of new windows only, and
 * `names`, the board name of any event (client-listed too) its board titles differently, and
 * `settled`, the addresses of the notices read whole (keepNoticeWindows). A KR board item gets its notice's own art as `noticeArt`, in place, so every reader of the board shows it.
 */
export async function announcedWindows({ server, notices, windows, events, banners, board, fetcher, reader, now, onProblem = () => {} }) {
  const read = notices.map(server === 'jp' ? readJpNotice : readKrNotice);
  const eventNotices = read.flatMap(notice => (notice.event ? [notice.event] : [])), bannerNotices = read.flatMap(notice => notice.banners);
  const result = { events: {}, banners: {}, names: {}, settled: new Set(notices.map(post => post.url)) };
  const pictures = new Map();
  if (server === 'kr') for (const notice of eventNotices) {
    const item = krBoardItem(notice, board);
    const listed = Object.values(windows.events).some(window => fold(window.localName) === fold(notice.localName));
    // A client-listed event needs the picture only for its art, and only while its notice is new.
    if (!item || (listed && (item.noticeArt || Date.parse(item.displayDate) < now - ART_DAYS * DAY))) continue;
    try {
      const picture = await readNoticePicture(item, board, { startAt: notice.startAt, fetcher, reader: await reader() });
      if (!picture) continue;
      pictures.set(notice, picture);
      result.settled.add(picture.source);
      if (picture.art && !item.noticeArt) item.noticeArt = { ...picture.art, noticeSource: picture.source };
    } catch (error) {
      result.settled.delete(notice.timingSource);
      onProblem({ key: `kr:picture:${item.id}`, reason: 'The KR notice picture could not be read; its event keeps what is already known.', sourceRef: notice.timingSource });
      console.warn(`kr notice picture ${item.id}: ${error.message}`);
    }
  }
  const shown = (notice, close) => (pictures.get(notice)?.lines ?? []).some(line => showsInterval(line.text, notice.startAt, close));
  const regional = window => iso(Date.parse(`${wall(window, 'en')}:00Z`) - SERVER_TIME[server].offset * 3_600_000);
  const kr = server === 'kr';
  const openEvents = openNotices(eventNotices, windows.events, kr ? shown : undefined);
  for (const { notice, name, record, window } of matchNotices(openEvents, unlisted(globalEvents(events), windows.events), server,
    { kinds: true, ...(kr ? { close: (notice, window) => shown(notice, regional(window.endAt)) } : {}) })) {
    const endAt = notice.endAt ?? regional(window.endAt);
    const shop = notice.shopEndAt ?? (server === 'kr' && window.shopEndAt && shown(notice, regional(window.shopEndAt)) ? regional(window.shopEndAt) : null);
    if (window.shopEndAt && !shop) onProblem({ key: `${server}:store:${name}`, action: 'published-partial', reason: 'The regional notice does not show when this event\'s store closes; the store is taken to close with the stages.', sourceRef: notice.timingSource });
    result.events[name] = { startAt: notice.startAt, endAt, ...(shop ? { shopEndAt: shop } : {}), timingSource: pictures.get(notice)?.source ?? notice.timingSource,
      status: 'announced', signal: NOTICE_SIGNAL, localName: notice.localName, ...(record.activityId ? { activityId: record.activityId } : {}) };
  }
  for (const { notice, name } of matchNotices(openNotices(bannerNotices, windows.banners), unlisted(globalBanners(banners), windows.banners), server)) {
    result.banners[name] = { startAt: notice.startAt, endAt: notice.endAt, timingSource: notice.timingSource, status: 'announced', signal: NOTICE_SIGNAL, localName: notice.localName };
  }
  for (const notice of openNotices(bannerNotices, { ...windows.banners, ...result.banners })) {
    if (Date.parse(notice.endAt) < now) continue;
    onProblem({ key: server + ':unmapped-notice:' + notice.localName, action: 'omitted-new',
      reason: 'Unmatched regional banner announcement: ' + notice.localName, sourceRef: notice.timingSource });
  }
  // A collaboration's board item names the franchise, not the event: JP's by its post's own title,
  // KR's by the item the event's post shares its day with.
  const all = { ...windows.events, ...result.events };
  for (const notice of eventNotices) {
    const own = Object.entries(all).filter(([, window]) => fold(window.localName).startsWith(fold(notice.localName)) && window.startAt === notice.startAt);
    const item = server === 'kr' ? krBoardItem(notice, board) : null;
    // Two collaborations with one franchise share a heading; the item's title tells the rerun apart.
    const heading = server === 'kr' ? item?.heading && `${item.title} ${item.heading}` : notice.boardName;
    if (own.length === 1 && heading && !own[0][1].boardName && !fold(heading).includes(fold(own[0][1].localName))) result.names[own[0][0]] = heading;
  }
  return result;
}

/** Keeps a window that rested on a notice this run did not read: one that has left the feed (a
 *  campaign no client ever lists keeps its dates), or whose picture failed to load. A notice read
 *  whole that no longer gives the window drops it. In place. */
export function keepNoticeWindows(next, previous, settled = new Set()) {
  for (const kind of ['events', 'banners']) for (const [name, old] of Object.entries(previous?.[kind] ?? {})) {
    if (old.signal === NOTICE_SIGNAL && !next[kind][name] && !settled.has(old.timingSource)) next[kind][name] = old;
  }
}

/* ---- banner art -------------------------------------------------------------------- */

/**
 * The board item of a banner the pool join (regional-board.mjs) gives no one picture for. The board
 * shows a banner before it opens without its pool, and at times links the wrong one:
 *   - the same pool under another server's code (KR linked DOUBLE_EN_42_0_9, 2026-12-04);
 *   - the item that names the banner (JP's "スカウト 確定せし混沌");
 *   - JP's rotation titled with its opening day ("中堅スカウト 12.1更新");
 *   - KR's unnamed "이벤트 헤드헌팅", shown the day the post naming the banner went up.
 */
export function bannerItems(window, server, board, notices = []) {
  const items = (board?.bulletins ?? []).filter(item => item.kind === 'banner' || item.kind === 'event');
  const near = item => { const at = Date.parse(`${item.displayDate}T00:00:00Z`); return at >= Date.parse(window.startAt) - 21 * DAY && at <= Date.parse(window.endAt); };
  // The board posts a banner again, at times with a new file, once it opens: the newest is its art.
  const newest = found => found.sort((a, b) => a.displayDate.localeCompare(b.displayDate)).slice(-1);
  const rotation = /^(?:CLASSIC_)?DOUBLE_/.exec(window.poolId ?? '')?.[0];
  if (rotation) {
    const linked = items.filter(item => item.poolId && regionalPoolId(item.poolId, server) === window.poolId);
    if (linked.length || server !== 'jp') return newest(linked);
    const [, month, date] = day(window.startAt, server).split('-').map(Number);
    const title = new RegExp(`^${rotation === 'DOUBLE_' ? '常設' : '中堅'}スカウト 0?${month}\\.0?${date}更新$`);
    return newest(items.filter(item => near(item) && title.test(item.title)));
  }
  const name = fold(window.localName);
  if (name.length < 3) return [];
  const named = items.filter(item => near(item) && !item.heading && fold(item.title).includes(name));
  if (named.length || server !== 'kr') return newest(named);
  const days = new Set(notices.map(readKrNotice).flatMap(notice => notice.banners).filter(banner => fold(banner.localName) === name).map(banner => banner.day));
  return newest(items.filter(item => near(item) && days.has(item.displayDate) && /^(?:이벤트|한정|특선) 헤드헌팅$/.test(item.title)));
}

/** Gives each banner window without art the picture of its own board item (bannerItems), in place. */
export function addBannerArt(banners, server, board, notices) {
  const templates = templatePictures(board);
  for (const [name, window] of Object.entries(banners)) {
    if (window.art || !window.localName) continue;
    const art = boardArt(bannerItems(window, server, board, notices), templates);
    if (art) banners[name] = { ...window, art };
  }
}

/* ---- the report -------------------------------------------------------------------- */

/** Missing dates or art on near-term regional records. */
export function missingWindows({ server, windows, events, banners, now }) {
  const soon = window => { const at = Date.parse(window?.startAt); return at > now - DAY && at <= now + REPORT_DAYS * DAY; };
  const region = server.toUpperCase();
  const undated = [...unlisted(globalEvents(events), windows.events), ...unlisted(globalBanners(banners), windows.banners)].filter(({ window }) => soon(window))
    .map(({ name }) => ({ key: `${server}:undated:${name}`, action: 'omitted-new', reason: `${region} has no dates for this yet. No ${region} notice was matched to it: add its window to config/regional-event-notices.json.` }));
  const artless = ['events', 'banners'].flatMap(kind => Object.entries(windows[kind]).filter(([, window]) => window.status === 'announced' && soon(window) && !window.art)
    .map(([name]) => ({ key: `${server}:art:${name}`, action: 'published-partial', reason: `${region}'s own art for this was not found on its board.` })));
  return [...undated, ...artless];
}

