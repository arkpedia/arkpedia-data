// Banner identity is shared across the catalogue. Evidence belongs to one
// server and one run. Never read a Global date, featured operator or notice.
import { regionalBannerHistory as reviewed } from './regional-banner-notices.mjs';
import { archiveUrls } from './regional-banner-archive.mjs';
import { regionalPoolId } from './regional-board.mjs';
import { serverDay, SERVER_TIME } from '../../lib/time/servers.mjs';

const tiers = { six_stars: 6, five_stars: 5, four_stars: 4, rate_up_six_stars: 6 };
const titles = {
  jp: { standard: 'スカウト最初の10回以内に★5以上確定！', joint: '連合作戦', 'the front that was': '先途追想' },
  kr: { standard: '다양한 전투에서 활약하는 강력한 오퍼레이터', joint: '연합 작전', 'the front that was': '앞길 회상' },
};
const announcements = {
  jp: /^https:\/\/(?:www\.arknights\.jp\/news\/\d+|ark-jp-static-online\.yo-star\.com\/announce\/Android\/announcement\/\d+\.html)$/,
  kr: /^https:\/\/(?:cafe\.naver\.com\/f-e\/cafes\/29703924\/articles\/\d+|ark-kr-static-online-1300509597\.yo-star\.com\/announce\/Android\/announcement\/\d+\.html)$/,
};
const archive = (server, url) => typeof url === 'string' && (url.split('#')[0] === archiveUrls[server]
  || server === 'jp' && /^https:\/\/arknights\.wikiru\.jp\/attach2\/[a-f0-9_]+\.(?:jpg|jpeg|png)$/i.test(url));
const isOfficial = (server, url) => announcements[server].test(url) || new RegExp('^ingame-board:' + server + '/[0-9]+$').test(url);
const clientSource = (server, url) => /^https:\/\/raw\.githubusercontent\.com\/ArknightsAssets\/ArknightsGamedata\/[a-f0-9]{40}\//.test(url)
  && url.split('/').slice(6).join('/') === server + '/gamedata/excel/gacha_table.json';
const kind = (server, source) => isOfficial(server, source) ? 'announcement' : archive(server, source) ? 'archive' : null;
const close = pool => (pool.endTime + (pool.endTime % 60 === 59 ? 1 : 0)) * 1000;
const day = (server, at) => serverDay(at / 1000, SERVER_TIME[server].offset);

// The March 2023 client updates numbered three pools differently in EN.
// A blind locale substitution makes #85 a featured run, and Never Vowed
// the following rotation. The first Earthborn Metals predates LIMITED.
const aliases = {
  'Standard Pool #01 (Global)': '0_1_1',
  'Standard Pool #85 (Global)': '20_1_3',
  '[Limited-Time] Never Vowed': '20_2_1',
  'Standard Pool #86 (Global)': '20_2_2',
  '[Festival] Earthborn Metals': '6_0_6',
};
export function localBannerId(server, banner) {
  if (server !== 'en' && Object.hasOwn(aliases, banner.name)) return 'NORM_' + server.toUpperCase() + '_' + aliases[banner.name];
  return regionalPoolId(banner.globalPoolId, server);
}

function matches(server, banner, rule, localName) {
  const type = banner.pull_type;
  if (rule === 'NORMAL') {
    if (Object.hasOwn(titles[server], type)) return titles[server][type] === localName;
    return !Object.values(titles[server]).includes(localName) && (['featured', 'unknown'].includes(type) || banner.name === '[Festival] Earthborn Metals');
  }
  if (type === 'kernel') {
    if (banner.name.startsWith('Kernel Locating #')) return rule === 'FESCLASSIC';
    if (banner.name.startsWith('Celebration - Kernel #')) return rule === 'CLASSIC_ATTAIN';
    return ['CLASSIC', 'CLASSIC_DOUBLE'].includes(rule);
  }
  return { SINGLE: 'featured', DOUBLE: 'standard', LIMITED: 'limited', LINKAGE: 'limited',
    ATTAIN: 'celebration', SPECIAL: 'orienteering', GACHAWITHSPECIFIED6: 'stronghold' }[rule] === type;
}

function clientRoster({ gachaRuleType: rule, dynMeta: meta }) {
  const row = { six_stars: [], five_stars: [], four_stars: [], rate_up_six_stars: [] };
  if (['CLASSIC', 'CLASSIC_DOUBLE'].includes(rule)) {
    row.six_stars = [meta?.main6RarityCharId, meta?.sub6RarityCharId];
    row.five_stars = meta?.rare5CharList;
  } else if (['FESCLASSIC', 'SPECIAL'].includes(rule)) {
    row.six_stars = meta?.rarityPickCharDict?.TIER_6;
    row.five_stars = meta?.rarityPickCharDict?.TIER_5;
  } else if (['ATTAIN', 'CLASSIC_ATTAIN'].includes(rule)) row.six_stars = meta?.attainRare6CharList;
  else if (rule === 'GACHAWITHSPECIFIED6') row.six_stars = meta?.charIdList;
  else return null;
  return row;
}

// These lists are regional operator IDs. The site's catalogue supplies
// display names only, after BOTH records attest to the correct rarity.
function translate(row, characters, byId) {
  const result = {};
  for (const [field, rarity] of Object.entries(tiers)) {
    if (!Array.isArray(row[field])) return null;
    result[field] = [];
    for (const id of row[field]) {
      const op = byId.get(id);
      if (!characters[id]?.name || characters[id].rarity !== 'TIER_' + rarity || op?.rarity !== rarity) return null;
      result[field].push(op.name);
    }
  }
  return result;
}

function complete(banner, roster, rule, byName, pool) {
  if (!roster) return false;
  const seen = new Set();
  for (const [field, rarity] of Object.entries(tiers)) {
    if (!Array.isArray(roster[field])) return false;
    for (const name of roster[field]) {
      if (seen.has(name) || byName.get(name)?.rarity !== rarity) return false;
      seen.add(name);
    }
  }
  const headliner = pool?.limitParam?.limitedCharId || pool?.linkageParam?.guaranteeTarget6Char;
  if (headliner && !roster.six_stars.some(name => byName.get(name).internalName === headliner)) return false;
  const [six, five, four, boosted] = Object.keys(tiers).map(field => roster[field].length);
  if (boosted && banner.pull_type !== 'limited') return false;
  if (four && !['limited', 'featured', 'the front that was'].includes(banner.pull_type)) return false;
  switch (banner.pull_type) {
    case 'standard': return six === 2 && five === 3;
    case 'joint': return six === 4 && five === 6;
    case 'the front that was': return six === 3 && five === 3 && four === 3;
    case 'orienteering': return six === 6 && five === 6;
    case 'stronghold': return six === 10 && !five;
    case 'kernel':
      if (rule === 'FESCLASSIC') return six === 12 && five === 24;
      if (rule !== 'CLASSIC_ATTAIN') return six === 2 && five === 3;
      return six > 0 && !five;
    case 'celebration': return six > 0 && !five;
    case 'unknown': return !six && five === 2;
    case 'featured': return six === 1 && five === 2 && four <= 2;
    case 'limited':
      if (rule === 'LINKAGE' || !rule && six === 1) {
        const expected = { LINKAGE_R6_01: 2, LINKAGE_MH_01: 1, LINKAGE_LOOP6_NEW5: 1 }[pool?.linkageRuleId];
        return six === 1 && (expected ? five === expected : five === 1 || five === 2) && !four && !boosted;
      }
      return six === 2 && five === 1 && four <= 1 && boosted <= 3;
    default: return false;
  }
}
const equal = (a, b) => Object.keys(tiers).every(field => a[field].length === b[field].length && a[field].every(name => b[field].includes(name)));

function freePulls(pool, table) {
  if (pool?.gachaRuleType !== 'LIMITED') return {};
  const free = table.freeGacha?.find(entry => entry.poolId === pool.gachaPoolId && entry.openTime === pool.openTime && entry.endTime === pool.endTime);
  if (!free || ![0, 1].includes(free.freeCount)) return {};
  const freeDaily = free.freeCount * Math.round((free.endTime - free.openTime) / 86400);
  const freeTicket = table.limitTenGachaItem?.some(entry => entry.endTime === pool.endTime) ? 10 : 0;
  return { freeDaily, freeTicket };
}

// The launch pool's January 1 preload predates service. JP's launch
// announcement (also @ArknightsStaff/1217642792962252800 at 12:00 JST)
// and Korea's 'around noon' notice support only an approximate opening.
const launch = { jp: 'https://www.arknights.jp/news/1100', kr: 'https://cafe.naver.com/f-e/cafes/29703924/articles/6299' };
const launchTime = '2020-01-16T03:00:00.000Z';
const first = (server, pool) => pool?.gachaPoolId === 'NORM_' + server.toUpperCase() + '_0_1_1';
function withinOpening(server, pool, startAt, endAt) {
  const opening = pool.openTime * 1000, actual = Date.parse(startAt);
  if (first(server, pool)) return startAt === launchTime && Date.parse(endAt) === close(pool);
  return Date.parse(endAt) === close(pool) && actual >= opening && actual <= opening + 12 * 3600000 && day(server, actual) === day(server, opening);
}

// Attach only verified regional rosters, including an explicit null when
// the client gives only a timer or guarantee. Never infer the missing slots.
export function applyRegionalBanners({ server, windows, banners, operators, characters, gachaTable, source, candidates,
  previous = {}, checked = new Set(), now = Date.now(), onProblem = () => {} }) {
  const byId = new Map(operators.map(op => [op.internalName, op]));
  const byName = new Map(operators.map(op => [op.name, op]));
  const pools = new Map(gachaTable.gachaPoolClient.map(pool => [pool.gachaPoolId, pool]));
  const catalogue = new Map(banners.map(b => [b.name, b]));
  const assigned = new Set(Object.values(windows).map(window => window.poolId));
  if (pools.size !== gachaTable.gachaPoolClient.length) throw new Error(server + ': duplicate regional pool IDs');
  for (const [id, pool] of pools) {
    if (!id.includes('_' + server.toUpperCase() + '_')) throw new Error(server + ': foreign client pool ' + id);
    // The RETURN pool (enum 11) is account-specific. A new mechanic or
    // different numbering on one client must remain visible for review.
    if (assigned.has(id) || id.startsWith('RETURN_') && [11, 'RETURN'].includes(pool.gachaRuleType)) continue;
    onProblem({ key: server + ':unmapped:' + id, reason: 'Unmatched regional banner ' + id + ' (' + pool.gachaPoolName + ').',
      action: 'omitted-new', sourceRef: source });
  }
  for (const [name, window] of Object.entries(windows)) {
    const banner = catalogue.get(name);
    const pool = pools.get(window.poolId);
    if (!banner || window.poolId && (!pool || !matches(server, banner, pool.gachaRuleType, pool.gachaPoolName))) {
      throw new Error(server + ': wrong regional banner or mechanic for ' + name);
    }
    if (first(server, pool)) Object.assign(window, { startAt: launchTime, approximate: true, status: 'announced', timingSource: launch[server] });
    const key = window.poolId ?? name;
    let candidate = candidates.get(key);
    const old = previous[name];
    const sameRun = old && old.poolId === window.poolId && old?.startAt === window.startAt && old.endAt === window.endAt;
    // A feed rolling over cannot downgrade first-party evidence to an
    // archive transcription. A rechecked but withdrawn statement is held.
    if (candidate && archive(server, candidate.source) && sameRun && old.lineup?.lineupSource === 'announcement') {
      candidate = checked.has(old.lineup.source) ? { source: old.lineup.source, problem: 'Regional statement needs rechecking.' } : null;
    }
    const problem = reason => onProblem({ key: server + ':lineup:' + key, reason: name + ': ' + reason,
      action: 'published-partial', sourceRef: candidate?.source ?? window.timingSource });
    window.lineup = null;
    if (pool) Object.assign(window, { ruleType: pool.gachaRuleType }, freePulls(pool, gachaTable));
    const ids = pool && clientRoster(pool);
    const client = ids && translate(ids, characters, byId);
    const valid = row => complete(banner, row, window.ruleType, byName, pool);
    if (ids && !valid(client)) throw new Error(server + ': invalid regional client roster for ' + key);
    if (candidate) {
      const lineupSource = kind(server, candidate.source);
      const roster = translate(candidate, characters, byId);
      if (candidate.problem || !lineupSource || !pool && lineupSource !== 'announcement' || candidate.supportingSource && !kind(server, candidate.supportingSource) || !valid(roster) || client && !equal(roster, client)) {
        problem(candidate.problem || 'Invalid, incomplete or conflicting local roster.');
        continue;
      }
      if (candidate.startAt || candidate.endAt) {
        const timing = candidate.timingSource ?? (lineupSource === 'announcement' ? candidate.source : null);
        const same = candidate.startAt === window.startAt && candidate.endAt === window.endAt;
        if (timing && !isOfficial(server, timing) || !same && !(pool && timing && withinOpening(server, pool, candidate.startAt, candidate.endAt))) {
          problem('Notice dates differ from the regional run.');
          continue;
        }
        if (timing && !first(server, pool)) Object.assign(window, { status: 'announced', timingSource: timing, startAt: candidate.startAt });
      }
      window.lineup = { ...roster, lineupSource, source: candidate.source,
        ...(candidate.supportingSource ? { supportingSource: candidate.supportingSource } : {}) };
    } else if (client) {
      window.lineup = { ...client, lineupSource: 'client', source };
    } else {
      // The feeds are bounded. Retain dated evidence only on the same
      // run, never after re-reading an article missing its former roster.
      if (old?.lineup && sameRun
        && kind(server, old.lineup.source) === old.lineup.lineupSource && !checked.has(old.lineup.source) && valid(old.lineup)) {
        window.lineup = old.lineup;
      } else if (old?.lineup || Date.parse(window.endAt) >= now) problem('Awaiting a complete regional operator list.');
    }
  }
}

// Validate reviewed snapshots offline. A selected banner import must also
// cover every linked local pool and agree with the same pinned client again.
export function checkRegionalBanners({ server, schedule, banners, operators, client }) {
  const source = schedule?.sources?.gacha;
  if (schedule?.bannerVersion !== 1 || !schedule.banners || !clientSource(server, source)) return [server + ': missing regional banner snapshot'];
  const windows = schedule.banners;
  const byName = new Map(operators.map(op => [op.name, op]));
  const byId = new Map(operators.map(op => [op.internalName, op]));
  const catalogue = new Map(banners.map(b => [b.name, b]));
  const pools = new Map(client?.gachaTable.gachaPoolClient.map(pool => [pool.gachaPoolId, pool]));
  const errors = [], seen = new Set();
  for (const [name, window] of Object.entries(windows)) {
    const fail = reason => errors.push(server + ': ' + name + ': ' + reason);
    const banner = catalogue.get(name);
    if (!banner) { fail('unknown regional banner'); continue; }
    const { poolId, ruleType, lineup, timingSource, status, startAt, endAt } = window;
    if (!(Date.parse(startAt) < Date.parse(endAt)) || !window.localName ||
      !(status === 'announced' ? isOfficial(server, timingSource) : status === 'datamined' && poolId && timingSource === source)) fail('invalid regional timing');
    const pool = pools.get(poolId);
    if (poolId) {
      if (seen.has(poolId) || !poolId.includes('_' + server.toUpperCase() + '_') || poolId !== localBannerId(server, banner)
        || !matches(server, banner, ruleType, window.localName)) fail('wrong regional pool or mechanic');
      seen.add(poolId);
      if (client && (!pool || pool.gachaRuleType !== ruleType || pool.gachaPoolName !== window.localName ||
        !withinOpening(server, pool, startAt, endAt) || status === 'datamined' && Date.parse(startAt) !== pool.openTime * 1000)) fail('window differs from regional client');
      if (pool) {
        const free = freePulls(pool, client.gachaTable);
        if (window.freeDaily !== free.freeDaily || window.freeTicket !== free.freeTicket) fail('wrong regional free pulls');
      }
    } else if (ruleType || status !== 'announced') fail('unlinked client claims');
    const ids = pool && clientRoster(pool);
    const record = reviewed[server][poolId];
    if (lineup === null && !ids && !record) continue;
    if (record && lineup) {
      if (record.start !== day(server, Date.parse(startAt)).replaceAll('/', '-') || record.end !== day(server, Date.parse(endAt)).replaceAll('/', '-') ||
        record.startAt && record.startAt !== startAt || record.endAt && record.endAt !== endAt) fail('window differs from reviewed regional notice');
      const names = Object.fromEntries(Object.keys(tiers).map(field => [field, record[field].map(id => byId.get(id)?.name)]));
      if (!complete(banner, lineup, ruleType, byName, pool) || !equal(lineup, names)) fail('lineup differs from reviewed regional notice');
    }
    if (!complete(banner, lineup, ruleType, byName, pool)) { fail('invalid regional lineup'); continue; }
    if (!poolId && lineup.lineupSource !== 'announcement') fail('unlinked non-announcement');
    if (lineup.supportingSource && !kind(server, lineup.supportingSource)) fail('wrong supporting source');
    if (lineup.lineupSource === 'client' ? !poolId || lineup.source !== source || client && !ids
      : !lineup.lineupSource || kind(server, lineup.source) !== lineup.lineupSource) fail('wrong regional evidence');
    if (client) {
      for (const [field, rarity] of Object.entries(tiers)) {
        if (lineup[field].some(name => client.characters[byName.get(name).internalName]?.rarity !== 'TIER_' + rarity)) fail('unknown regional operator or rarity');
      }
      const roster = ids && translate(ids, client.characters, byId);
      if (ids && (!roster || !equal(lineup, roster))) fail('regional lineup differs from client');
    }
  }
  for (const [name, date] of Object.entries(schedule.standardAdditions ?? {})) {
    const url = schedule.standardAdditionSources?.[name];
    const found = Object.values(windows).some(w => w.lineup?.source === url && Object.keys(tiers).some(field => w.lineup[field]?.includes(name))
      && Date.parse(w.startAt) < Date.parse(date) && Date.parse(date) <= Date.parse(w.endAt));
    if (!found || !byName.has(name) || !isOfficial(server, url) || !/T04:00:00\+09:00$/.test(date)) errors.push(server + ': unverified Standard entry for ' + name);
  }
  if (client) for (const banner of banners) {
    const id = localBannerId(server, banner);
    if (pools.has(id) && windows[banner.name]?.poolId !== id) errors.push(server + ': missing linked regional pool ' + id);
  }
  return errors;
}

// A JP notice can admit new operators before the pickup ends. Require the
// affirmative "all newly opened scouts" statement, the named debut and the
// same regional operator IDs. An undated promise of future admission (e.g.
// Korea notice 1436 §03) cannot date Standard eligibility.
export function standardAdmissions({ server, windows, characters, notices, operators, previous, onProblem }) {
  const clean = text => text.normalize('NFKC').replace(/\s/g, '');
  const local = new Map(operators.flatMap(op => {
    const name = characters[op.internalName]?.name;
    return name ? [[op.name, '★' + op.rarity + clean(name)]] : [];
  }));
  const days = {}, sources = {};
  for (const [name, url] of Object.entries(previous?.standardAdditionSources ?? {})) {
    if (server !== 'jp' || !isOfficial(server, url) || notices.some(post => post.url === url)) continue;
    days[name] = previous.standardAdditions[name];
    sources[name] = url;
  }
  if (server === 'jp') for (const { url, lines } of notices) {
    if (!isOfficial(server, url)) continue;
    const text = lines.map(clean);
    const statements = text.filter(line => /上記オペレーターは.*以降に新しく開催される全てのスカウトに追加されます/.test(line));
    if (statements.length !== 1) continue;
    const [, y, m, d] = statements[0].match(/(20\d\d)年(\d{1,2})月(\d{1,2})日(?:\(.\))?(?:0?4:00|0?3:59)以降/) ?? [];
    if (!y) continue;
    const date = y + '-' + m.padStart(2, '0') + '-' + d.padStart(2, '0') + 'T04:00:00+09:00';
    const at = Date.parse(date);
    if (!Number.isFinite(at) || day(server, at) !== date.slice(0, 10).replaceAll('-', '/')) continue;
    for (const window of Object.values(windows)) {
      if (window.lineup?.source !== url || !(Date.parse(window.startAt) < at && at <= Date.parse(window.endAt))) continue;
      const title = 'スカウト「' + clean(window.localName) + '」';
      const debut = text.find(line => line.includes(title) && line.includes('新オペレーター') && line.includes('スカウト可能'));
      if (!debut || text.indexOf(debut) >= text.indexOf(statements[0])) continue;
      for (const name of [...window.lineup.six_stars, ...window.lineup.five_stars, ...window.lineup.four_stars]) {
        const label = '「' + local.get(name) + '」';
        if (!debut.includes(label) || statements[0].includes(label)) continue;
        const reviewed = operators.find(op => op.name === name)?.howToObtain?.['JP Standard Addition Date'];
        if (reviewed && Date.parse(reviewed) !== at || days[name] && days[name] !== date) {
          onProblem({ key: 'jp:standard-entry:' + name, action: 'kept-previous', sourceRef: url, reason: name + ': conflicting regional Standard entry dates.' });
          continue;
        }
        days[name] = date;
        sources[name] = url;
      }
    }
  }
  if (Object.keys(days).length) return { standardAdditions: days, standardAdditionSources: sources };
}
