#!/usr/bin/env node
/**
 * Starts the import soon after a game patch, instead of at the nightly run: every ten minutes
 * (.github/workflows/client-version-dispatch.yml, started by hetzner-vps's tools/dispatch-timer,
 * with GitHub's own schedule as the fallback) it asks each region's client which
 * version it is on (network_config's version file, scripts/lib/official-endpoints.mjs) and
 * compares that with the version the published release's tables were built from --
 * data/client-versions.json in arkpedia-data `main`, written by the client-versions stage
 * (scripts/sync/watch-client-versions.mjs): its `mirror.resVersion`, the version the mirror
 * carried at that run's pin.
 *
 * A region whose client is past the published tables is ready once the mirror its tables come
 * from carries the live version (MIRROR_VERSION: ArknightsAssets/ArknightsGamedata's file list
 * for en/jp/kr, yuanyan3060's `version` file for CN), read at the mirror's branch head (the
 * commit an import would pin) from the file's first bytes. A ready region dispatches import.yml
 * on main with reason=patch, unless:
 *   - an import is queued or running on main: a second dispatch would replace the queued one
 *     (GitHub keeps one pending run per concurrency group), and a running import reads the
 *     mirrors anyway;
 *   - this dispatcher started one less than MIN_HOURS_BETWEEN ago;
 *   - it already started one for these same versions less than RETRY_HOURS ago: an import that
 *     ran and still left the published versions behind failed, and the 'Import failing' issue and
 *     the application's 'Content release failing' issue report that; retrying every few hours
 *     would not help.
 * The import marks its commit on the imports branch "patch", and the application's content
 * watcher (arkpedia/arkpedia scripts/content/editorial-watch.mjs) compiles a marked import as soon
 * as it sees it, rather than at its nightly run. Moved here from the application with the import
 * (data split phase 4), so no token crosses between the repositories.
 * A new Endfield bulletin or changed version broadcast starts a run of the relevant Endfield
 * stages only (ENDFIELD_STAGES), when no full import is due: the site's Endfield news, banners and
 * event calendar come from them. It keeps its own last dispatch, so it never holds back a patch.
 * Its last dispatch (when, and for which versions) is the state file STATE, kept between runs
 * in the Actions cache by the workflow. Every run logs why it did or did not dispatch.
 *
 *   node scripts/content/client-version-dispatch.mjs [--dry-run] [--data-branch main] [--state FILE]
 *
 * GET only toward the game's servers and the mirrors, under the site's User-Agent.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { getJson, OFFICIAL_USER_AGENT, REGIONS, regionNetwork } from '../lib/official-endpoints.mjs';
import { MIRROR_VERSION, mirrorResVersion } from '../sync/watch-client-versions.mjs';
import { cafeArticles } from '../sync/official-cafe.mjs';
import { socialFeeds, shouldDispatch } from '../sync/social-discovery.mjs';
import { DAY, SOCIAL_FILE } from '../sync/global-social-news.mjs';
import { broadcastChanges, CATALOGUE, fetchBroadcasts, FILE as VIDEO_FILE } from '../sync/sync-endfield-broadcasts.mjs';
import { lsRemote, MIRRORS } from './pin-upstream.mjs';

const DATA = 'arkpedia/arkpedia-data';
/** Whether any of these workflow runs is still queued or running. */
export const isBusy = runs => runs.some(run => run.status !== 'completed');
const PUBLISHED = 'source/data/client-versions.json';
export const MIN_HOURS_BETWEEN = 6;
export const RETRY_HOURS = 24;
export const STATE = '.cache/client-version-dispatch/state.json';
const HOUR = 3_600_000;

/** The version a published region's tables were built from: what its mirror carried at the pin. */
const tablesVersion = entry => entry?.mirror?.resVersion ?? entry?.resVersion ?? null;

/**
 * The decision, from what each step read:
 *   live:      { region: resVersion | null }          null when the client could not be read
 *   mirrors:   { region: resVersion | null }          the mirror's head, null when unread
 *   published: { regions: {...} } | null              data main's client-versions.json, null when absent
 *   busy:      whether an import is queued or running on the branch
 *   last:      { at: ISO time, versions: { region: resVersion } } | null, this dispatcher's last dispatch
 * Returns { dispatch, reason, regions: [{ region, status, detail }], versions } where versions is
 * the live set this dispatch is for.
 */
export function dispatchPlan({ live, mirrors, published, busy, last, news = [], now = new Date() }) {
  const regions = [];
  for (const region of REGIONS) {
    const version = live[region] ?? null;
    if (!version) { regions.push({ region, status: 'unread', detail: "the client's version could not be read" }); continue; }
    const entry = published?.regions?.[region];
    if (!entry) { regions.push({ region, status: 'no-baseline', detail: `live ${version}; the published release records no version for it` }); continue; }
    const built = tablesVersion(entry);
    if (built === version) { regions.push({ region, status: 'current', detail: `live ${version} = published tables` }); continue; }
    const mirror = mirrors[region] ?? null;
    if (mirror === version) regions.push({ region, status: 'ready', detail: `live ${version}, published tables ${built}, mirror has ${version}` });
    else regions.push({ region, status: 'mirror-behind', detail: `live ${version}, published tables ${built}, mirror ${mirror ?? 'unread'}` });
  }
  const ready = regions.filter(entry => entry.status === 'ready');
  const versions = Object.fromEntries(REGIONS.filter(region => live[region]).map(region => [region, live[region]]));
  const no = reason => ({ dispatch: false, reason, regions, versions, news });
  if (!published && !news.length) return no('The published release carries no client-versions.json yet (its content run predates the client-versions stage): nothing to compare with.');
  if (!ready.length && !news.length) {
    const waiting = regions.filter(entry => entry.status === 'mirror-behind').map(entry => entry.region);
    return no(waiting.length ? `A new client version is live in ${waiting.join(', ')}, but the mirror does not carry it yet.` : 'No region has a client version newer than the published tables.');
  }
  const names = [...ready.map(entry => entry.region), ...(news.length ? [`official news ${news.join(', ')}`] : [])].join(', ');
  if (busy) return no(`${names} ready, but an import is already queued or running: it would be replaced, or it reads the mirrors itself.`);
  const lastAt = Date.parse(last?.at ?? '');
  if (Number.isFinite(lastAt)) {
    const hours = (now.getTime() - lastAt) / HOUR;
    const minimum = news.length ? 1 : MIN_HOURS_BETWEEN;
    if (hours < minimum) return no(`${names} ready, but this dispatcher started an import ${hours.toFixed(1)} h ago (at most one per ${minimum} h).`);
    const same = ready.every(entry => last?.versions?.[entry.region] === live[entry.region]) && news.every(id => last?.news?.includes(id));
    if (same && hours < RETRY_HOURS) return no(`${names} ready, but an import was already started for these versions ${hours.toFixed(1)} h ago and the published release still lags: see that run rather than retrying before ${RETRY_HOURS} h.`);
  }
  return { dispatch: true, reason: `New published source: ${names}. Starting the import.`, regions, versions, news };
}

/** New first-party notices trigger a refresh even before the next client patch.
 * Compare IDs with the published cache; failures never pretend the cache is empty. */
export async function unpublishedNews(fetcher, api, dataBranch, now) {
  const response = await fetcher('https://www.arknights.global/api/resource/news/list?index=1&size=30&type=latest', {
    signal: AbortSignal.timeout(30000), headers: { 'user-agent': OFFICIAL_USER_AGENT } });
  if (!response.ok) throw new Error(`Official news HTTP ${response.status}`);
  const body = await response.json();
  if (body?.code !== 0 || !Array.isArray(body.data?.rows) || !body.data.rows.length) throw new Error('Unreadable official news list');
  const files = api(`repos/${DATA}/contents/source/data/official-news/global?ref=${encodeURIComponent(dataBranch)}`);
  if (!Array.isArray(files) || !files.length) throw new Error('Published news baseline unavailable');
  const cached = new Set(files.map(file => file.name));
  return [...new Set(body.data.rows.filter(row => row.type === 'event' && Number.isSafeInteger(row.id)
    && Number.isFinite(row.publishTime) && row.publishTime <= now.getTime() && row.publishTime >= now.getTime() - 14 * 86400000
    && !cached.has(`${row.id}.json`)).map(row => row.id))].sort((a, b) => a - b);
}

export async function unpublishedSocial(fetcher, api, dataBranch, now, { regions, cafe = true } = {}) {
  // A new installation has no social cache until its first import. All other
  // failures defer discovery rather than treating previously read posts as new.
  let state = { seen: [] };
  try {
    const file = api(`repos/${DATA}/contents/source/${SOCIAL_FILE}?ref=${encodeURIComponent(dataBranch)}`);
    state = JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
  } catch (error) {
    if (!String(error.stderr ?? error.message).includes('HTTP 404')) throw error;
  }
  if (!Array.isArray(state.seen)) throw new Error('Published social news baseline unavailable');
  const read = async url => {
    const response = await fetcher(url, { signal: AbortSignal.timeout(10_000), redirect: 'error', headers: { 'user-agent': OFFICIAL_USER_AGENT } });
    if (!response.ok) throw new Error('Official KR board HTTP ' + response.status);
    return response.json();
  };
  const [feeds, articles] = await Promise.all([
    socialFeeds(state, { fetchImpl: fetcher, now, regions }),
    cafe ? cafeArticles({ read, now: +now }) : new Map(),
  ]);
  const ids = [];
  for (const [region, posts] of Object.entries(feeds)) {
    for (const post of posts ?? []) if (shouldDispatch(region, post, state)) ids.push('x-' + post.id);
  }
  for (const [id, item] of articles) {
    if (item.writeDateTimestamp >= +now - 7 * DAY && !state.cafe?.includes(id)) ids.push('cafe-' + id);
  }
  return ids;
}

export const ENDFIELD_STAGES = 'endfield-news,endfield-events,endfield-stories';
const ENDFIELD_FEED = 'https://web-news.gryphline.com/api/bulletin?lang=en-us&code=arknights_endfield_official&page=1&pageSize=20';

/** The posts on the first page of Endfield's official news that the published index does not list. */
export async function unpublishedEndfieldNews(fetcher, api, dataBranch) {
  const response = await fetcher(ENDFIELD_FEED, { signal: AbortSignal.timeout(30_000), redirect: 'error', headers: { 'user-agent': OFFICIAL_USER_AGENT } });
  if (!response.ok) throw new Error(`Endfield news HTTP ${response.status}`);
  const { code, data } = await response.json();
  if (code !== 0 || !Array.isArray(data?.list) || !data.list.length) throw new Error('Unreadable Endfield news list');
  const file = api(`repos/${DATA}/contents/source/data/endfield-news.json?ref=${encodeURIComponent(dataBranch)}`);
  const { posts } = JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
  if (!posts?.length) throw new Error('Published Endfield news baseline unavailable');
  const published = new Set(posts.map(post => post.id));
  return data.list.map(post => String(post.cid)).filter(id => !published.has(id)).sort();
}

async function unpublishedBroadcasts(fetcher, api, dataBranch) {
  const rows = await fetchBroadcasts(fetcher);
  if (!rows.some(row => row?.source === 'endfield-global')) return [];
  const read = name => {
    const file = api(`repos/${DATA}/contents/source/${name}?ref=${encodeURIComponent(dataBranch)}`);
    return JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
  };
  return broadcastChanges(rows, read(VIDEO_FILE), read(CATALOGUE))
    .map(video => `stream-${video.version}-${video.youtubeId}-${video.startsAt}`).sort();
}

/** Start Endfield stages at most hourly, and once a day for the same changes. */
export function endfieldPlan({ news, busy, last, now }) {
  if (!news.length) return { dispatch: false, reason: 'No new Endfield post or broadcast.' };
  const names = `Endfield updates ${news.join(', ')}`;
  if (busy) return { dispatch: false, reason: `${names}: an import is already queued or running.` };
  const hours = (now.getTime() - Date.parse(last?.at ?? '')) / HOUR;
  if (hours < 1) return { dispatch: false, reason: `${names}: the last one was started ${hours.toFixed(1)} h ago.` };
  if (hours < RETRY_HOURS && news.every(id => last.news?.includes(id))) return { dispatch: false, reason: `${names}: already started ${hours.toFixed(1)} h ago and still unpublished; see that run.` };
  return { dispatch: true, reason: `New ${names}. Starting its stages.` };
}

export function readState(file) {
  try {
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    return state && (typeof state.at === 'string' || state.endfield) ? state : null;
  } catch {
    return null;
  }
}

async function liveVersions(fetcher) {
  const live = {};
  for (const region of REGIONS) {
    try {
      const network = await regionNetwork(region, fetcher);
      const version = String((await getJson(network.hv, fetcher))?.resVersion ?? '');
      live[region] = mirrorResVersion(version);
      if (!live[region]) throw new Error(`${network.hv} names no resVersion`);
    } catch (error) {
      console.warn(`${region}: ${error.message}`);
      live[region] = null;
    }
  }
  return live;
}

/** Each region's mirror at its branch head, from the first bytes of its version file. */
async function mirrorVersions(fetcher, head) {
  const mirrors = {}, heads = new Map();
  for (const region of REGIONS) {
    const { repository, file } = MIRROR_VERSION[region];
    try {
      if (!heads.has(repository)) heads.set(repository, head(repository, MIRRORS.find(entry => entry.repository === repository && !entry.key).branch));
      const commit = await heads.get(repository);
      const url = `https://raw.githubusercontent.com/${repository}/${commit}/${file}`;
      const response = await fetcher(url, { signal: AbortSignal.timeout(30_000), headers: { 'user-agent': OFFICIAL_USER_AGENT, range: 'bytes=0-511' } });
      if (!response.ok && response.status !== 206) throw new Error(`HTTP ${response.status} for ${url}`);
      mirrors[region] = mirrorResVersion(await response.text());
    } catch (error) {
      console.warn(`${region}: the mirror's version could not be read: ${error.message}`);
      mirrors[region] = null;
    }
  }
  return mirrors;
}

const ghJson = route => JSON.parse(execFileSync('gh', ['api', route], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }));

/** data/client-versions.json as `dataBranch` of arkpedia-data publishes it, or null when absent. */
function publishedVersions(dataBranch, api) {
  try {
    const file = api(`repos/${DATA}/contents/${PUBLISHED}?ref=${encodeURIComponent(dataBranch)}`);
    return JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
  } catch (error) {
    if (String(error.stderr ?? error.message).includes('HTTP 404')) return null;
    throw error;
  }
}

/**
 * One look. `dryRun` reads and decides but starts nothing and writes no state; the workflow
 * forces it anywhere but main, since only main's import reaches the live release.
 */
export async function run({ dryRun = false, dataBranch = 'main', branch = 'main', state = STATE, now = new Date(),
  fetcher = globalThis.fetch, api = ghJson, head = lsRemote, start = args => execFileSync('gh', args, { stdio: 'inherit' }) } = {}) {
  const [live, mirrors] = await Promise.all([liveVersions(fetcher), mirrorVersions(fetcher, head)]);
  const published = publishedVersions(dataBranch, api);
  const runs = api(`repos/${DATA}/actions/workflows/import.yml/runs?branch=${encodeURIComponent(branch)}&per_page=30`).workflow_runs ?? [];
  let news = [];
  try { news = await unpublishedNews(fetcher, api, dataBranch, now); }
  catch (error) { console.warn(`Official news discovery: ${error.message}; client checks still apply.`); }
  try { news.push(...await unpublishedSocial(fetcher, api, dataBranch, now)); }
  catch (error) { console.warn(`Regional social news: ${error.message}; the other checks still apply.`); }
  let endfieldNews = [];
  try { endfieldNews = await unpublishedEndfieldNews(fetcher, api, dataBranch); }
  catch (error) { console.warn(`Endfield news discovery: ${error.message}; the other checks still apply.`); }
  const stages = endfieldNews.length ? [ENDFIELD_STAGES] : [];
  try {
    const streams = await unpublishedBroadcasts(fetcher, api, dataBranch);
    if (streams.length) {
      endfieldNews.push(...streams);
      stages.push('endfield-broadcasts');
    }
  } catch (error) { console.warn(`Endfield broadcasts: ${error.message}; the other checks still apply.`); }
  const busy = isBusy(runs), last = readState(state);
  const plan = dispatchPlan({ live, mirrors, published, busy, last, news, now });
  for (const entry of plan.regions) console.log(`${entry.region}: ${entry.status} (${entry.detail})`);
  console.log(`${plan.dispatch ? (dryRun ? 'Would dispatch' : 'Dispatching') : 'Not dispatching'}: ${plan.reason}`);
  const save = next => {
    fs.mkdirSync(path.dirname(state), { recursive: true });
    fs.writeFileSync(state, `${JSON.stringify(next, null, 1)}\n`);
  };
  if (plan.dispatch) {
    if (dryRun) return plan;
    start(['workflow', 'run', 'import.yml', '--repo', DATA, '--ref', branch, '-f', 'reason=patch']);
    save({ at: now.toISOString(), versions: plan.versions, news: plan.news, ...(last?.endfield && { endfield: last.endfield }) });
    return { ...plan, started: true };
  }
  // A full import reads Endfield's notices too, so its own run starts only when none is due.
  const endfield = endfieldPlan({ news: endfieldNews, busy, last: last?.endfield, now });
  console.log(`Endfield: ${endfield.dispatch && dryRun ? 'would start. ' : ''}${endfield.reason}`);
  const result = { ...plan, reason: `${plan.reason} ${endfield.reason}`, endfield };
  if (!endfield.dispatch || dryRun) return result;
  start(['workflow', 'run', 'import.yml', '--repo', DATA, '--ref', branch, '-f', 'reason=patch', '-f', `stages=${stages.join(',')}`]);
  save({ ...last, endfield: { at: now.toISOString(), news: endfieldNews } });
  return { ...result, started: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const value = name => { const at = process.argv.indexOf(name); return at > 0 ? process.argv[at + 1] : undefined; };
  run({ dryRun: process.argv.includes('--dry-run'), dataBranch: value('--data-branch') ?? 'main', state: value('--state') ?? STATE })
    .then(plan => {
      const summary = process.env.GITHUB_STEP_SUMMARY;
      if (plan.started && process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, 'dispatched=true\n');
      if (summary) fs.appendFileSync(summary, `### Client version dispatch\n\n${plan.regions.map(entry => `- **${entry.region}**: ${entry.status} (${entry.detail})`).join('\n')}\n\n${plan.reason}\n`);
    }, error => { console.error(error); process.exitCode = 1; });
}
