#!/usr/bin/env node
import { cafeApi, cafeArticles, cafeSource, officialMenu } from './official-cafe.mjs';
import { SOCIAL_FILE } from './global-social-news.mjs';
import { campaignEntry } from './social-discovery.mjs';
import { fetchCampaignNotice } from './regional-social-notices.mjs';
import { SERVER_TIME } from '../../lib/time/servers.mjs';
/** Discover campaigns from official regional news and the KR official event board.
 * Read-only GET/HEAD; campaign HTML/JSON/entry scripts are read as text, never executed.
 * A regional counterpart is only a candidate until its own canonical URL and rules agree.
 * Unreadable or ambiguous campaigns keep their previous record and enter quarantine.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { decodeEntities, newsLines } from '../build/official-news.mjs';
import { beginStage, defaultNow } from '../lib/quarantine.mjs';

export const OUTPUT = 'data/community-web-events.json';
export const REGIONS = [
  { id: 'en', domain: 'arknights.global', region: 'Global (EN)', offset: SERVER_TIME.en.offset, zone: 'UTC−7' },
  { id: 'kr', domain: 'arknights.kr', region: 'Korea (KR)', offset: SERVER_TIME.kr.offset, zone: 'KST' },
  { id: 'jp', domain: 'arknights.jp', region: 'Japan (JP)', offset: SERVER_TIME.jp.offset, zone: 'JST' },
];
const MAX_BYTES = 5_000_000;
const RECENT = 180 * 86400_000;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const byUrl = (a, b) => a.url < b.url ? -1 : a.url > b.url ? 1 : 0;

export function campaignUrl(value, region) {
  return campaignEntry(decodeEntities(value), region.id);
}

export function campaignLinks(text, region) {
  const unescaped = String(text).replaceAll('\\/', '/');
  return [...new Set([...unescaped.matchAll(/https:\/\/[^\s"'<>\\]+/g)].map(match => campaignUrl(match[0], region)).filter(Boolean))];
}

function meta(html, name) {
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = Object.fromEntries([...match[0].matchAll(/([\w:-]+)\s*=\s*["']([^"']*)["']/g)].map(m => [m[1].toLowerCase(), decodeEntities(m[2])]));
    if (attrs.property === name || attrs.name === name) return attrs.content;
  }
}
export function officialMedia(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && !u.port && !u.username && !u.password && u.hostname === 'webusstatic.yo-star.com'; } catch { return false; }
}
function stamp(year, month, day, hour = 0, minute = 0, offset = 0) {
  const ms = Date.UTC(+year, +month - 1, +day, +hour, +minute);
  const local = new Date(ms);
  if (local.getUTCFullYear() !== +year || local.getUTCMonth() !== +month - 1 || local.getUTCDate() !== +day || +hour > 23 || +minute > 59) throw new Error('Invalid campaign date');
  return { date: local.toISOString().slice(0, 10), time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, ms: ms - offset * 3600_000 };
}

/** Only the campaign's duration/rules field, not reward-claim or shipping dates. */
export function campaignWindow(text, region) {
  // The lottery rules are HTML embedded in a string, sometimes escaped twice.
  // Read only period-labelled items, ignoring shipping and prize deadlines.
  const period = /^(?:DURATION|EVENT (?:PERIOD|DURATION)|開催期間|イベント期間|이벤트 (?:시간|기간))\s*[:：]/i;
  const durations = [];
  for (const [, rules] of String(text).matchAll(/"game\.lottery\.rule"\s*:\s*"(.+?)(?<!\\)"/g)) {
    for (const line of newsLines(rules)) {
      const item = line.replace(/^\d+\.\s*/, '');
      if (period.test(item)) durations.push(item);
    }
  }
  text = String(text).replaceAll('\\"', '"');
  for (const [, duration] of text.matchAll(/"duration"\s*:\s*\[\s*"([^"\n]+)"/g)) durations.push(duration);
  // Wishes in Pages uses rules:{title:"Event Rules",item_01:"Duration: …"}.
  // Only period-labelled rule items qualify. Raffle and shipping dates are separate.
  for (const [, item] of text.matchAll(/\bitem_\d+"?\s*:\s*"([^"\n]{1,400})"/g)) {
    if (period.test(item)) durations.push(item);
  }
  // Static HTML campaigns may put their rules directly in the page.
  durations.push(...newsLines(text).filter(line => period.test(line)));
  const windows = new Map();
  for (const duration of durations) {
    const statedZone = duration.match(/UTC\s*([+\-−])\s*(\d{1,2})/i);
    if (statedZone && Number(`${statedZone[1] === '+' ? '+' : '-'}${statedZone[2]}`) !== region.offset) continue;
    let start, end, exactStart = true;
    if (region.id === 'en' && /UTC\s*[-−]\s*7/.test(duration)) {
      const numeric = [...duration.matchAll(/(\d{1,2})\/(\d{1,2}),?\s*(\d{4}),?\s*(\d{1,2}):(\d{2})(?!:)/g)];
      if (numeric.length === 2) {
        [start, end] = numeric.map(m => stamp(m[3], m[1], m[2], m[4], m[5], region.offset));
      } else {
        const named = [...duration.matchAll(/([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4}),?\s*(\d{1,2}):(\d{2})(?!:)/g)];
        if (named.length === 2) [start, end] = named.map(m => stamp(m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, m[2], m[4], m[5], region.offset));
        else {
          // Year first, as Kal'tsit's Archives' rules give it: "2026/10/13-2026/10/19 12:59
          // (UTC-7)". The end needs its time; a start without one opens that day (no opensAt).
          const ymd = [...duration.matchAll(/(\d{4})\/(\d{1,2})\/(\d{1,2})(?:,?\s*(\d{1,2}):(\d{2})(?!:))?/g)];
          if (ymd.length === 2 && ymd[1][4] != null) {
            exactStart = ymd[0][4] != null;
            [start, end] = ymd.map(m => stamp(m[1], m[2], m[3], m[4] ?? 0, m[5] ?? 0, region.offset));
          }
        }
      }
    } else if (region.id !== 'en') {
      const local = [...duration.matchAll(/(\d{4})\s*[年년]\s*(\d{1,2})\s*[月월]\s*(\d{1,2})\s*[日일](?:\s*(?:（[^）]*）|\([^)]*\))?\s*(\d{1,2}):(\d{2})(?!:))?/g)];
      if (local.length === 2 && local[1][4] != null) {
        exactStart = local[0][4] != null;
        [start, end] = local.map(m => stamp(m[1], m[2], m[3], m[4] ?? 0, m[5] ?? 0, region.offset));
      }
    }
    if (!start || !end) continue;
    if (end.ms < start.ms || end.ms - start.ms > RECENT) throw new Error('Implausible campaign window');
    const window = { start: start.date, end: end.date, ...(exactStart ? { opensAt: new Date(start.ms).toISOString() } : {}), closingTime: `${end.time} (${region.zone})`, expiresAt: new Date(end.ms + 60_000).toISOString() };
    windows.set(JSON.stringify(window), window);
  }
  if (windows.size !== 1) throw new Error(windows.size ? 'Conflicting campaign windows' : 'No complete campaign window');
  return [...windows.values()][0];
}

async function read(url, fetcher, acceptJson = false) {
  const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'Arkpedia-refresh/1.0 (+https://arkpedia.net)', accept: acceptJson ? 'application/json' : 'text/html,application/javascript,application/json' } });
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}: ${url}`), { status: response.status });
  if (+response.headers?.get('content-length') > MAX_BYTES) throw new Error('Campaign response too large');
  const text = await response.text();
  if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('Campaign response too large');
  return acceptJson ? JSON.parse(text) : text;
}

export async function readCampaign(url, region, { fetcher = globalThis.fetch, sourceUrl = url } = {}) {
  if (campaignUrl(url, region) !== url) throw new Error('Invalid campaign entry URL');
  const html = await read(url, fetcher);
  if (campaignUrl(meta(html, 'og:url'), region) !== url) throw new Error('Campaign canonical URL is missing or differs');
  const name = (meta(html, 'og:title') ?? html.match(/<title>([^<]+)<\/title>/i)?.[1] ?? '').trim();
  if (!name || name.length > 100) throw new Error('Campaign title is missing');
  const texts = [html];
  // Read first-party entry scripts as text. Ignore analytics, login SDKs and runtime vendors.
  const origin = new URL(url).origin;
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)]
    .map(m => new URL(decodeEntities(m[1]), url))
    .filter(script => !script.pathname.includes('/websdk/') && (script.origin === origin || officialMedia(script))
      && /\/(?:(?:index|main|app)[^/]*|rogue_\d+(?:\.[a-f0-9]+)?)\.js$/i.test(script.pathname))
    .slice(0, 4);
  for (const script of scripts) texts.push(await read(script.href, fetcher));
  let window;
  try { window = campaignWindow(texts.join('\n'), region); }
  catch (error) { error.verifiedCampaign = true; throw error; }
  const image = meta(html, 'og:image');
  let verifiedImage;
  if (officialMedia(image)) {
    try {
      const response = await fetcher(image, { method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(15_000) });
      if (response.ok && /^image\//.test(response.headers.get('content-type') ?? '')) verifiedImage = image;
    } catch { /* A missing image never hides a verified campaign. */ }
  }
  return { name: decodeEntities(name), region: region.region, ...window, url, ...(verifiedImage ? { image: verifiedImage } : {}), sourceUrl };
}

export async function discoverCampaigns({ fetcher = globalThis.fetch, now = defaultNow().getTime(), report = () => {}, campaigns = [], accepted = new Set() } = {}) {
  const candidates = new Map();
  const add = (text, region, sourceUrl) => { for (const url of campaignLinks(text, region)) if (!candidates.has(url)) candidates.set(url, { region, sourceUrl, announced: true }); };
  for (const region of REGIONS) {
    const base = `https://www.${region.domain}`;
    // Bound the archive walk. Already discovered campaigns are rechecked separately.
    for (const kind of ['home', 'news/list?index=1&size=30&type=latest']) {
      const url = `${base}/api/resource/${kind}`;
      try {
        const body = await read(url, fetcher, true);
        if (body.code !== 0 || !body.data) throw new Error('Invalid official feed');
        const rows = body.data.rows;
        if (kind.startsWith('news') && !Array.isArray(rows)) throw new Error('Invalid news rows');
        if (rows) {
          for (const row of rows) if (Number.isFinite(row.publishTime) && row.publishTime >= now - RECENT) add(JSON.stringify(row), region, `${base}/news/${row.id}`);
        } else add(JSON.stringify(body.data), region, url);
      } catch (error) { console.warn(error.message); report(`source:${region.id}:${kind.split('/')[0]}`, 'The official regional feed could not be read; previously verified campaigns stand.', url); }
    }
  }
  // The Korean event board links campaigns even when titles never say "web".
  // Bound both lists, deduplicate pinned notices and preserve board order for citations.
  const cafeError = (error, source) => {
    console.warn(error.message);
    report('source:kr:cafe', 'The official Korean event board could not be read completely; previously verified campaigns stand.', source);
  };
  const articles = await cafeArticles({ read: url => read(url, fetcher, true), now, report: cafeError });
  const ids = new Set(articles.keys());
  // An official X post can point at a notice beyond the first board page.
  for (const link of campaigns.filter(row => row.region === 'kr')) {
    for (const id of link.cafe) if (Number.isSafeInteger(id) && id > 0) ids.add(id);
  }
  const articleIds = [...ids];
  const korea = REGIONS.find(region => region.id === 'kr');
  for (let i = 0; i < articleIds.length; i += 4) {
    const batch = articleIds.slice(i, i + 4);
    const posts = await Promise.allSettled(batch.map(async id => {
      const body = await read(cafeApi(id), fetcher, true);
      const post = body.result?.article;
      if (post?.menu && !officialMenu(post.menu.id) && !articles.has(id)) return null;
      if (!officialMenu(post?.menu?.id) || (post.id != null && post.id !== id) || typeof post.contentHtml !== 'string') throw new Error('Invalid official Korean article');
      return post.contentHtml;
    }));
    posts.forEach((post, index) => {
      const url = cafeSource(batch[index]);
      if (post.status === 'rejected') cafeError(post.reason, url);
      else if (post.value !== null) {
        add(post.value, korea, url);
        accepted.add(batch[index]);
      }
    });
  }
  // Direct notice links ('arknights.jp/news/…') often contain the only path to
  // the campaign. Read their official API before considering an X attribution.
  const notices = new Set();
  for (const link of campaigns) {
    const region = REGIONS.find(r => r.id === link.region);
    if (!region) continue;
    for (const notice of link.notices) {
      if (notices.has(notice) || notices.size >= 30) continue;
      notices.add(notice);
      try { add(await fetchCampaignNotice(notice, region.id, { fetchImpl: fetcher }), region, notice); }
      catch (error) {
        console.warn(error.message);
        report('notice:' + notice, 'The linked official campaign notice could not be read. Existing campaigns stand.', notice);
      }
    }
  }
  for (const link of campaigns) {
    const region = REGIONS.find(r => r.id === link.region);
    if (region) for (const url of link.urls) add(url, region, link.sourceUrl);
  }
  // A link announced in one region can reveal its localized siblings. No record is
  // published on naming alone: readCampaign requires that sibling's own URL and rules.
  for (const [url, { region, sourceUrl }] of [...candidates]) {
    const label = new URL(url).hostname.slice(0, -region.domain.length - 1);
    for (const sibling of REGIONS) {
      const candidate = `https://${label}.${sibling.domain}/`;
      if (!candidates.has(candidate)) candidates.set(candidate, { region: sibling, sourceUrl, announced: false });
    }
  }
  return candidates;
}

export async function syncWebEvents(root, { fetcher = globalThis.fetch, now = defaultNow().getTime(), seeds, warn = console.warn } = {}) {
  // The record is the only source: what a previous run verified is what this run starts from.
  const fallback = seeds ?? [];
  const at = path.join(root, OUTPUT);
  const prior = fs.existsSync(at) ? JSON.parse(fs.readFileSync(at, 'utf8')) : [];
  const events = new Map([...fallback, ...prior].map(event => [event.url, event]));
  const stage = beginStage(root, 'community-web-events', now);
  const report = (key, reason, sourceRef, action = 'kept-previous') => stage.add({ key, reason, sourceRef, action });
  const cache = path.join(root, SOCIAL_FILE);
  const social = fs.existsSync(cache) ? JSON.parse(fs.readFileSync(cache, 'utf8')) : null;
  const accepted = new Set();
  const candidates = await discoverCampaigns({ fetcher, now, report, campaigns: social?.campaigns, accepted });
  const discovered = candidates.size;
  if (!discovered) {
    const warning = 'No web campaign candidates discovered in official feeds. Check regional announcements and discovery filters. Existing records are retained.';
    warn(process.env.GITHUB_ACTIONS === 'true' ? `::warning title=Web event discovery empty::${warning}` : `Warning: ${warning}`);
  }
  let verified = 0;
  for (const event of events.values()) {
    // Closed campaigns are retained as history, but no longer polled forever.
    if (Date.parse(event.expiresAt) <= now) continue;
    const region = REGIONS.find(region => campaignUrl(event.url, region));
    if (region && !candidates.has(event.url)) candidates.set(event.url, { region, sourceUrl: event.sourceUrl ?? event.url, announced: true });
  }
  for (const [url, { region, sourceUrl, announced }] of [...candidates].sort(([a], [b]) => a < b ? -1 : 1)) {
    try {
      // Retain a direct website citation when it falls off the index. A guessed
      // sibling or a later social reminder must not replace that stronger source.
      const old = events.get(url);
      const keep = old && (!announced || (sourceUrl.startsWith('https://x.com/') && old.sourceUrl && !old.sourceUrl.startsWith('https://x.com/')));
      const event = await readCampaign(url, region, { fetcher, sourceUrl: keep ? old.sourceUrl ?? url : sourceUrl });
      verified++;
      events.set(url, event);
      if (!event.image) report(`art:${url}`, 'The official campaign artwork is unavailable; the verified event is published without art.', url, 'published-partial');
    }
    catch (error) {
      console.warn(`Web campaign ${url}: ${error.message}`);
      // Some campaigns publish their rules only as an image (Kal'tsit's Archives, 2026-10-13):
      // the page verifies (canonical URL and title) but holds no text window. A record whose
      // window was read from that official rules image by a person (windowSource) stands as
      // it is, rather than being reported every night; a page that stops verifying still is.
      const prior = events.get(url);
      if (prior?.windowSource && error.verifiedCampaign && /campaign window/.test(error.message)) continue;
      // An absent sibling is normal; an announced or already published page needs review.
      if (announced || events.has(url) || error.verifiedCampaign) report(`campaign:${url}`, 'The campaign canonical URL or regional rules could not be verified; no dates were inferred.', sourceUrl, events.has(url) ? 'kept-previous' : 'omitted-new');
    }
  }
  const output = [...events.values()].sort(byUrl);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, `${JSON.stringify(output, null, 2)}\n`);
  if (social && accepted.size) {
    social.cafe = [...new Set([...(social.cafe ?? []), ...accepted])].sort((a, b) => a - b).slice(-256);
    fs.writeFileSync(cache, JSON.stringify(social, null, 2) + '\n');
  }
  stage.commit();
  console.log(`Web campaigns: ${discovered} candidates discovered, ${verified} verified this run, ${output.length} total records including history.`);
  return output;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) syncWebEvents(process.cwd()).catch(error => { console.error(error); process.exitCode = 1; });
