import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { newsSections, parseDuration } from '../build/official-news.mjs';
import { cnTableUrl } from '../content/pin-upstream.mjs';
import { beginStage, defaultNow, readQuarantine } from '../lib/quarantine.mjs';
import { recordSocialFeeds, socialFeeds } from './social-discovery.mjs';
import { readOfficialNews } from './sync-official-news.mjs';
import { DAY, fold, isAnnouncement, namesLaunch, SOCIAL_FILE, statusUrl, websiteFor } from './global-social-news.mjs';

const dateAt = (instant, offset) => new Date(Date.parse(instant) + offset * 3600000).toISOString();
const dayAt = (instant, offset) => dateAt(instant, offset).slice(0, 10).replaceAll('-', '/');
const cleanName = name => fold(name.replace(/^\[[^\]]+\]\s*/, ''));
const intro = [
  [/effects of this theme/i, 'Theme effects'], [/mechanisms and enemies/i, 'Mechanisms and enemies'],
  [/features of this mode/i, 'Features'], [/how it works/i, 'Exploration'],
  [/permanent rewards/i, 'Rewards'], [/new independent mode: Practitioner List/i, 'Practitioner List'], [/new independent mode/i, 'Independent mode'],
];

/** Extract only the explicit subject of a launch, never names in rewards or a related link. */
export function parseLaunch({ text, publishedAt }) {
  const trailer = text.match(/^Arknights Official Trailer\s*[-–]\s*([^\n]+)/i);
  const subject = text.match(/^(?:Dear Doctor,\s*)?(?:New special )?(Integrated Strategies|Reclamation Algorithm|Side Story|Story Collection|Event)\s*:?\s+(.+?)\s+will (?:soon )?(?:be |go )?(?:live|open|available) on /im);
  const modeTrailer = trailer && /New Integrated Strategies will be live on /i.test(text);
  if (!subject && !modeTrailer) return null;
  const title = (subject?.[2] ?? trailer[1]).replace(/^[\["“]|[\]"”]$/g, '').trim();
  const stamp = text.match(/will (?:soon )?(?:be |go )?(?:live|open|available) on ([a-z]+ \d{1,2}, (?:\d{4}, )?\d{1,2}:\d{2} \(UTC[-−]7\))/i);
  const published = Date.parse(publishedAt);
  const parsed = stamp && parseDuration(text, published);
  if (!parsed || parsed.end || !Number.isFinite(published) || Date.parse(parsed.start) < published
      || Date.parse(parsed.start) > published + 31 * DAY || fold(title).length < 5) return null;
  const label = modeTrailer || /^Arknights Special PV - /i.test(text) ? 'Official trailer' : intro.find(([re]) => re.test(text))?.[1] ?? 'Announcement';
  return { title, kind: modeTrailer ? 'Integrated Strategies' : subject[1], startAt: parsed.start, label };
}

function cnTiming(root, modeId) {
  const table = 'excel/roguelike_topic_table.json';
  const file = path.resolve(root, process.env.ARKPEDIA_CN || '.cache/upstream/cn-resource', 'gamedata', table);
  const seconds = fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')).topics?.[modeId]?.startTime;
  const timingSource = cnTableUrl(table);
  if (!Number.isSafeInteger(seconds) || seconds <= 0 || !/\/[a-f0-9]{40}\//.test(timingSource)) return null;
  const startAt = new Date(seconds * 1000).toISOString();
  return { dateRange: null, note: null, releaseDate: dayAt(startAt, 8), startAt, timingSource };
}

// An editorial edit to the generated mode or its window relinquishes ownership permanently.
export const fingerprint = (detail, global) => createHash('sha256').update(JSON.stringify([detail, global])).digest('hex');
const primaryOf = sources => sources.find(s => s.label === 'Official trailer') ?? sources[0];

function adoptWebsiteTime(event, launch, article, report) {
  if (!launch.ownsTiming) return;
  const sections = newsSections(article.lines);
  const own = sections.filter(section => namesLaunch(section.title, launch.title));
  const lines = sections.length ? own.flatMap(section => section.lines) : article.lines;
  const times = new Set(lines.filter(line => /^(?:UPDATE TIME|OPENING TIME|OPEN TIME|START TIME):.*\(UTC[−-]7\)/i.test(line))
    .map(line => parseDuration(line, article.publishTime)?.start).filter(Boolean));
  if (times.size !== 1) return;
  const [startAt] = times;
  if (startAt !== launch.startAt) report(primaryOf(launch.sources).id);
  const releaseDate = dayAt(startAt, -7);
  Object.assign(event.global, { releaseDate, startAt, timingSource: article.url });
  launch.when = releaseDate + ' at ' + dateAt(startAt, -7).slice(11, 16) + ' (UTC−7)';
}

function renderMode(event, launch, article) {
  const { title, themeId, sources, when } = launch;
  const source = article?.url ?? statusUrl(primaryOf(sources).id);
  const guides = [], panels = [], used = new Set();
  for (const { id, photos, label } of sources) {
    const pictures = photos.filter(photo => !used.has(photo.url));
    if (!pictures.length) continue;
    guides.push({ label, url: statusUrl(id), panelCount: pictures.length });
    for (const [index, photo] of pictures.entries()) {
      used.add(photo.url);
      panels.push({ title: label + ' ' + (index + 1), description: photo.alt || '',
        image: photo.url, width: photo.width, height: photo.height });
    }
  }
  const detail = { title: 'Integrated Strategies: ' + title, description: [`Integrated Strategies ${themeId} brings ${title} to Global.`],
    cnLaunch: event.cn.releaseDate, globalLaunch: when, source, poster: event.poster, guides, panels };
  if (launch.ownsTiming && !article) event.global.timingSource = source;
  launch.fingerprint = fingerprint(detail, event.global);
  return detail;
}

// The first normal import writes this alongside the release it will be compiled into.
function readState(root) {
  const file = path.join(root, SOCIAL_FILE);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { seen: [], launches: [], pending: [] };
}

export function importSocial(root, posts, { now = defaultNow(), unavailable = false, feeds = { en: posts }, timing = id => cnTiming(root, id) } = {}) {
  const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const save = (file, value) => {
    const target = path.join(root, file), output = JSON.stringify(value, null, 2) + '\n';
    if (!fs.existsSync(target) || JSON.stringify(read(file)) !== JSON.stringify(value)) fs.writeFileSync(target, output);
  };
  const state = readState(root), website = readOfficialNews(root);
  recordSocialFeeds(state, feeds, now);
  const webPosts = new Set(state.campaigns.filter(row => row.region === 'en' && row.urls.length).map(row => row.id));
  const modes = read('data/mode-details.json'), { themes } = read('data/is-planner/themes.json');
  const files = new Map(fs.readdirSync(path.join(root, 'data/events')).filter(f => /^events_\d{4}\.json$/.test(f))
    .map(file => [file, read('data/events/' + file)]));
  const events = [...files.values()].flat();
  const review = beginStage(root, 'global-social-news', now);
  if (unavailable) review.add({ key: 'social-feed', action: 'kept-previous',
    sourceRef: 'https://x.com/ArknightsEN', reason: 'Official Global social posts could not be verified. Retained previously accepted posts.' });
  for (const region of ['jp', 'kr']) if (feeds[region] === null) review.add({
    key: 'social-feed:' + region, action: 'kept-previous', reason: 'The official regional social feed could not be read. Retained previously verified announcements.',
  });
  const holds = readQuarantine(root).entries;
  const uncertain = holds.some(entry => entry.stage === 'official-news');
  if (uncertain) {
    // A missing website list cannot establish that a Global launch is absent.
    // Regional news and verified campaign links have their own sources.
    for (const entry of holds.filter(row => row.stage === review.stage && row.key.startsWith('social:'))) {
      if (!webPosts.has(entry.key.slice('social:'.length))) review.add(entry);
    }
    save(SOCIAL_FILE, state);
    review.commit();
    return state;
  }
  const report = id => review.add({ key: 'social:' + id, action: 'omitted-new', sourceRef: statusUrl(id),
    reason: 'Official Global launch needs review. No unique matching event and confirmed time, or conflicting sources.' });
  // Source priority also applies when a website notice arrives after the social posts
  // have rolled off the timeline. Keep separately sourced guide art available.
  state.launches = state.launches.filter(launch => {
    const event = events.find(row => row.name === launch.name);
    if (!event || event.global.startAt !== launch.startAt) return false;
    if (!launch.fingerprint) return !websiteFor(website, launch);
    if (fingerprint(modes.modes[launch.name], event.global) !== launch.fingerprint) return false;
    const article = websiteFor(website, launch);
    if (article) {
      adoptWebsiteTime(event, launch, article, report);
      modes.modes[launch.name] = renderMode(event, launch, article);
      return false;
    }
    return true;
  });
  const grouped = new Map();
  // Cache only parsed facts for a week. A matching roster entry or confirmed schedule
  // can land after the post. Its ID stays seen so it never starts a second dispatch.
  const pending = state.pending ?? [];
  const retried = new Set(pending.map(row => 'social:' + row.id));
  state.pending = [];
  const seen = new Set(state.seen);
  for (const post of posts) {
    if (seen.has(post.id)) continue;
    seen.add(post.id);
    if (webPosts.has(post.id) || !isAnnouncement(post)) continue;
    const parsed = parseLaunch(post);
    if (!parsed) { report(post.id); continue; }
    pending.push({ ...parsed, id: post.id, photos: post.photos ?? [], publishedAt: post.publishedAt });
  }
  for (const row of pending) {
    if (+now - Date.parse(row.publishedAt) > 7 * DAY) { report(row.id); continue; }
    const key = fold(row.title);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  }
  for (const [key, sources] of grouped) {
    sources.sort((a, b) => a.id.localeCompare(b.id));
    const { title, startAt, kind } = sources[0];
    const reject = () => sources.forEach(post => report(post.id));
    const retry = () => { state.pending.push(...sources); reject(); };
    if (websiteFor(website, { title, startAt })) continue;
    if (sources.some(row => row.startAt !== startAt || fold(row.kind) !== fold(kind))) { reject(); continue; }
    const isTheme = fold(kind) === 'integrated strategies';
    const matches = themes.filter(theme => fold(theme.name) === key);
    const theme = isTheme && matches.length === 1 ? matches[0] : null;
    const modeId = theme ? 'rogue_' + (theme.id - 1) : null;
    const matching = events.filter(row => cleanName(row.name) === key || (modeId && row.modeId === modeId));
    let event = matching[0];
    if (matching.length > 1 || (event && (cleanName(event.name) !== key || (modeId && event.modeId !== modeId)))) { reject(); continue; }
    const launchDay = dayAt(startAt, -7);
    const when = launchDay + ' at ' + dateAt(startAt, -7).slice(11, 16) + ' (UTC−7)';
    if (isTheme && !theme) { if (matches.length) reject(); else retry(); continue; }
    if (!event && theme && theme.art) {
      if (modes.modes['[Integrated Strategies] ' + theme.name]) { reject(); continue; }
      const cn = timing(modeId);
      if (!cn) { retry(); continue; }
      if (Date.parse(cn.startAt) > Date.parse(startAt)) { reject(); continue; }
      const year = Number(launchDay.slice(0, 4));
      event = { name: '[Integrated Strategies] ' + theme.name, modeId, year, poster: theme.art, cn,
        global: { dateRange: null, note: null }, tw: { dateRange: null, note: null }, hasFashionReview: false };
      const file = 'events_' + year + '.json';
      if (!files.has(file)) files.set(file, []);
      files.get(file).push(event);
      events.push(event);
    }
    if (!event || /estimat|predict|unannounced|withdrawn/i.test(event.global?.note)) { retry(); continue; }
    const undatedTheme = theme && !event.global.startAt && !event.global.releaseDate
      && !event.global.dateRange && !event.global.timingSource && !event.global.note;
    if (event.global.startAt !== startAt && !undatedTheme) {
      if (!event.global.startAt) retry();
      else reject();
      continue;
    }
    if (/arknights\.global\/news\//.test(event.global.timingSource)) continue;
    const { name } = event;
    const detail = modes.modes[name];
    let launch = state.launches.find(entry => entry.name === name && entry.startAt === startAt);
    if (!launch) {
      launch = { name, title: event.name.replace(/^\[[^\]]+\]\s*/, ''), startAt, when, sources: [] };
      if (theme && !detail) {
        launch.themeId = theme.id;
        launch.ownsTiming = !event.global.startAt;
      }
    }
    const listed = new Set([detail?.source, ...(detail?.guides ?? []).map(guide => guide.url)]);
    for (const { id, publishedAt, photos, label } of sources) {
      if (launch.sources.some(item => item.id === id) || listed.has(statusUrl(id))) continue;
      launch.sources.push({ id, publishedAt, photos, label });
    }
    if (!launch.sources.length) continue;
    launch.sources.sort((a, b) => a.id.localeCompare(b.id));
    if (launch.themeId) {
      if (!event.global.startAt) Object.assign(event.global, { releaseDate: launchDay, startAt });
      modes.modes[name] = renderMode(event, launch);
    }
    if (!state.launches.includes(launch)) state.launches.push(launch);
  }
  state.seen = [...seen].sort().slice(-256);
  for (const entry of holds.filter(entry => entry.stage === review.stage && entry.key.startsWith('social:'))) {
    if (!webPosts.has(entry.key.slice('social:'.length)) && !retried.has(entry.key) && now - Date.parse(entry.firstSeen) < 14 * DAY) review.add(entry);
  }
  save(SOCIAL_FILE, state);
  for (const [file, rows] of files) save('data/events/' + file, rows);
  save('data/mode-details.json', modes);
  review.commit();
  return state;
}

// Raw posts are passed only within this run. The durable cache holds regional
// matching inputs and campaign links even when Global website discovery fails.
const CAPTURE = '.cache/prepared-inputs/social-posts.json';
export function captureSocial(root, feeds, now) {
  const state = readState(root);
  recordSocialFeeds(state, feeds, now);
  fs.writeFileSync(path.join(root, SOCIAL_FILE), JSON.stringify(state, null, 2) + '\n');
  const file = path.join(root, CAPTURE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(feeds));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const now = defaultNow(), root = process.cwd();
  const selected = process.env.ARKPEDIA_IMPORT_STAGES;
  const captured = process.argv.includes('--captured') && (!selected || selected.split(',').includes('social-discovery'));
  const feeds = captured ? JSON.parse(fs.readFileSync(CAPTURE, 'utf8')) : await socialFeeds(readState(root), { now });
  if (process.argv.includes('--discover')) captureSocial(root, feeds, now);
  else importSocial(root, feeds.en ?? [], { now, unavailable: !feeds.en, feeds });
  console.log('Official social news:', Object.entries(feeds).map(([region, posts]) => region + '=' + (posts?.length ?? 'unavailable')).join(', '));
}
