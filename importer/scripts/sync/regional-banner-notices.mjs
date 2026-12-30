// Named JP scout sections and KR Cafe posts use the local client spelling.
// Never scan a whole event post for operator names. Rewards, additions to
// future pools and shop exchanges are not rate-ups for the current run.
import fs from 'node:fs';
import { DAY_MS, serverCalendarTime, serverInstant } from '../../lib/time/servers.mjs';

// This reviewed backfill stores local operator IDs with one source per
// run. An archive supplies identities only, never a clock. A separate
// timingSource is the official post printing the interval. supportingSource
// records the regional archive when only the returning 5x slots needed it.
export const regionalBannerHistory = JSON.parse(fs.readFileSync(new URL('../../config/regional-banner-notices.json', import.meta.url), 'utf8'));
const official = {
  jp: /^https:\/\/www\.arknights\.jp\/news\/\d+$/,
  kr: /^https:\/\/cafe\.naver\.com\/f-e\/cafes\/29703924\/articles\/\d+$/,
};
const tiers = { 6: 'six_stars', 5: 'five_stars', 4: 'four_stars' };
const fields = [...Object.values(tiers), 'rate_up_six_stars'];
const clean = text => text.normalize('NFKC').replace(/[\u200b\ufeff]/g, '').trim();
// JP 751/1042/1061 mix kana scripts and 1028 uses a horizontal bar.
const fold = text => clean(text).replace(/\s/g, '').toLowerCase()
  .replace(/[ぁ-ゖ]/g, kana => String.fromCharCode(kana.charCodeAt(0) + 96)).replaceAll('―', 'ー');
const day = (server, iso) => serverCalendarTime(new Date(iso), server).toISOString().slice(0, 10);

function localNames(characters) {
  const names = new Map();
  for (const [id, op] of Object.entries(characters)) {
    if (!id.startsWith('char_') || !op.name || !/^TIER_[456]$/.test(op.rarity)) continue;
    const key = op.rarity.slice(-1) + fold(op.name);
    names.set(key, names.has(key) ? null : id);
  }
  return names;
}

const stamps = {
  jp: /(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日(?:\([月火水木金土日]\))?(\d{1,2}):([0-5]\d)/,
  kr: /(?:(\d{4})년)?(\d{1,2})(?:월|\/)(\d{1,2})일?(?:\([월화수목금토일]\))?(\d{1,2}):([0-5]\d)/,
};

// Both publishers print the last playable minute. Resolve omitted years
// near publication, including December into January, independently per end.
function interval(server, line, published) {
  const stamp = stamps[server].source;
  const match = new RegExp(stamp + '[~〜]' + stamp).exec(fold(line));
  if (!match || !Number.isFinite(published)) return;
  const year = new Date(published).getUTCFullYear();
  function instant([y, m, d, h, min]) {
    const times = (y ? [+y] : [year - 1, year, year + 1]).flatMap(value => {
      const ms = serverInstant(value, +m, +d, +h, server) + 60000 * +min;
      const date = serverCalendarTime(new Date(ms), server);
      return date.getUTCMonth() === m - 1 && date.getUTCDate() === +d && +h < 24 && Math.abs(ms - published) <= 90 * DAY_MS ? [ms] : [];
    });
    return times.length === 1 ? times[0] : NaN;
  }
  const start = instant(match.slice(1, 6)), end = instant(match.slice(6)) + 60000;
  if (end > start && end - start <= 45 * DAY_MS) return { startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString() };
}

// The archived notices use alternate spellings of the client titles.
// Scope these exceptions to the specific Japanese article that uses them.
const jpTitles = new Map([
  ['1059/草原に響く風笛', '草原に響く笛の音'],
  ['1035/枷無き劫火', '枷なき劫火'],
  ['1023/麦穂と讃美歌', '麦穂と賛美歌'],
]);

function japanese(lines, published) {
  const result = [];
  for (const [index, title] of lines.entries()) {
    const name = /^(?:[◆■].*|イベント)スカウト[^「]*「([^」]+)」(?:復刻)?$/.exec(title)?.[1];
    const standard = /^[◆■]常設(?:スカウト)?ピックアップ更新/.test(title);
    if (!name && !standard) continue;
    const rest = lines.slice(index + 1), stop = rest.findIndex(line => /^[◆■]/.test(line));
    const section = rest.slice(0, stop < 0 ? undefined : stop).join('\n');
    const dates = interval('jp', section.match(/[▼・]開催期間\s*([^▼※]+)/)?.[1] ?? '', published);
    const list = section.match(/[▼・](?:ピックアップ対象|スカウト候補者(?:\(★6、★5\))?)\s*([\s\S]+?)(?=[▼・](?:新規追加|開催期間))/)?.[1];
    if (!dates || !list) continue;
    const operators = [];
    for (const line of list.trim().split(/\n|\s+(?=★[456])/)) {
      if (/^(?:本スカウトでは、|また、下記の)/.test(line)) continue;
      const match = /^(?:★([456])|([456])★)\s*([^★(]+?)(?:\(期間限定(、復刻)?\)| new!)?$/.exec(line.trim());
      if (!match) { operators.push({}); break; }
      operators.push({ rarity: match[1] ?? match[2], name: match[3], returning: !!match[4] });
    }
    result.push({ ...dates, name, standard, operators });
  }
  return result;
}

function korean(lines, published, title) {
  if (!/헤드\s*헌팅/.test(title) || /커널|로케이팅/.test(title)) return [];
  const times = lines.map(line => interval('kr', line, published)).filter(Boolean);
  if (times.length !== 1) return [];
  // A short promotional sentence naming the new operators only is not
  // a complete list. Take the explicit per-tier list, never the prose.
  const operators = [];
  for (const line of lines) {
    const match = /^(?:([456])★|(★{4,6}))\s*:\s*(.+)$/.exec(line);
    if (!match) continue;
    const rarity = match[1] ?? String(match[2].length);
    for (const name of match[3].split(/[,/]/)) operators.push({ rarity, name: name.trim().replace(/\s*\[한정\]$/, '') });
  }
  // Older Cafe posts mix returning limited operators and main pickups
  // under the same heading. No order-based classification.
  if (!operators.length || /지향/.test(title) || operators.filter(op => op.rarity === '6').length > 2 && !/연합|앞길/.test(title)) return [];
  return [{ ...times[0], title, operators }];
}

function same(a, b, keys = fields) {
  return keys.every(k => a[k].length === b[k].length && a[k].every(id => b[k].includes(id)));
}

export function regionalBannerNotices({ server, windows, banners, notices = [], characters, archive = regionalBannerHistory[server], liveArchive = {} }) {
  const names = localNames(characters), candidates = new Map();
  const checked = new Set(notices.map(post => post.url)), recheck = new Set();
  const catalogue = new Map(banners.map(b => [b.name, b]));
  const runs = Object.entries(windows).map(([name, row]) => ({
    key: row.poolId ?? name, localName: row.localName, type: catalogue.get(name)?.pull_type,
    start: day(server, row.startAt), end: day(server, row.endAt),
  }));
  // The regional client starts the launch preload on January 1. Its
  // January 16 service opening is checked separately by regional-banners.
  for (const run of runs) {
    if (run.key === 'NORM_' + server.toUpperCase() + '_0_1_1') run.start = '2020-01-16';
    const row = archive?.[run.key] ?? liveArchive[run.key];
    if (!row || row.start !== run.start || row.end !== run.end) continue;
    // Text receipts must still parse when the publisher edits the
    // post. Image transcriptions cannot be checked from teaser prose.
    if (row.fromText && checked.has(row.source)) recheck.add(run.key);
    const { start, end, fromText, ...candidate } = row;
    candidates.set(run.key, candidate);
  }
  for (const post of notices) {
    if (!official[server]?.test(post.url)) continue;
    const lines = (post.lines ?? []).map(clean).filter(Boolean);
    const entries = (server === 'jp' ? japanese : korean)(lines, post.publishTime, post.title);
    for (const entry of entries) {
      const start = day(server, entry.startAt), end = day(server, entry.endAt);
      const matches = runs.filter(run => {
        if (!run.localName || run.start !== start || run.end !== end) return false;
        if (server === 'jp') {
          if (entry.standard) return run.type === 'standard';
          const title = jpTitles.get(post.url.split('/').pop() + '/' + entry.name) ?? entry.name;
          return fold(run.localName) === fold(title);
        }
        if (run.type === 'standard') return /일반헤드헌팅/.test(fold(entry.title));
        return fold(entry.title).includes(fold(run.localName));
      });
      if (matches.length !== 1) continue;
      const { key, type } = matches[0], previous = candidates.get(key);
      if (previous?.problem) continue;
      if (previous?.source === post.url) recheck.delete(key);
      const row = { source: post.url, startAt: entry.startAt, endAt: entry.endAt, six_stars: [], five_stars: [], four_stars: [], rate_up_six_stars: [] };
      const seen = new Set();
      for (const { rarity, name, returning } of entry.operators) {
        const id = name && names.get(rarity + fold(name));
        if (!id || seen.has(id) || returning && rarity !== '6') {
          row.problem = 'Unknown or duplicate operator in regional lineup.';
          break;
        }
        seen.add(id);
        row[returning ? 'rate_up_six_stars' : tiers[rarity]].push(id);
      }
      // Recent JP limited notices list only main pickups. Keep the dated
      // regional list of returning 5x operators if all main pickups agree.
      if (type === 'limited' && !row.rate_up_six_stars.length && previous?.rate_up_six_stars.length && same(previous, row, Object.values(tiers))) {
        row.rate_up_six_stars = previous.rate_up_six_stars;
        row.supportingSource = previous.supportingSource ?? previous.source;
      }
      if (type === 'limited' && row.six_stars.length === 2 && !row.rate_up_six_stars.length && entry.startAt >= '2022-04-01') {
        row.problem = 'Missing returning limited operator list.';
      }
      if (previous && !same(previous, row)) row.problem = 'Conflicting regional lineups.';
      if (previous?.startAt && (previous.startAt !== row.startAt || previous.endAt !== row.endAt)) {
        row.problem = 'Conflicting regional announcement times.';
      }
      candidates.set(key, row);
    }
  }
  for (const key of recheck) {
    candidates.set(key, { source: archive[key].source, problem: 'Regional announcement no longer confirms this run.' });
  }
  return candidates;
}
