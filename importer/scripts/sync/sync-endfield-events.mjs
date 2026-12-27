// Arknights: Endfield's banners and events with their dates, read from the official English notices.
//
// Each version's "Version Update Notes" list every headhunting banner, weapon issue and event of
// that version in one fixed layout, with its window. This stage reads them (through the bulletin
// index the endfield-news stage keeps) into data/endfield-events.json, which the site's home page
// banners and event calendar are drawn from. docs/importer.md ("Endfield events") has the rules.
//
// Times. "(server time)" is the same wall clock on both servers and so two different moments:
// Asia at UTC+8, Americas / Europe at UTC-5. Every bound is stored as both instants. Maintenance is
// one moment for everybody, so a bound that follows it ("after the version update", "before version
// update and maintenance") is the same instant twice.
//
// What a notice leaves open stays open (end: null), never guessed. The one estimate is the running
// version's end before its maintenance is announced: the Sanity Supply event is cut short on the
// Americas / Europe server at the hour maintenance begins (17:00), and that end is marked
// `expected` until a maintenance notice confirms it.
import { beginStaging } from '../lib/staged-art.mjs';
import { adoptCovers, mirrorCovers } from './sync-endfield-covers.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const FILE = 'data/endfield-events.json';
const NEWS = 'data/endfield-news.json';
const RECORDS = 'data/endfield-tier-list.json';
const REFERENCE = 'data/endfield-reference.json';
const eventCovers = JSON.parse(fs.readFileSync(new URL('../../config/endfield-event-covers.json', import.meta.url), 'utf8'));
const article = id => `https://web-news.gryphline.com/api/bulletin/${id}?lang=en-us&code=arknights_endfield_official`;
const OFFSET = { asia: 8, americas: -5 };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DATE = String.raw`(?:[A-Z][a-z]{2,8}\.? ?\d{1,2}, \d{4} at \d{1,2}:\d{2}|\d{4}/\d{2}/\d{2} \d{1,2}:\d{2})`;
const DASH = String.raw`\s*[–—-]\s*`;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘' };

/** An article's HTML as its lines of text. */
export function noticeLines(html) {
  return html.replace(/<br ?\/?>|<\/(?:p|div|h\d|li|tr)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&(#x?[\da-f]+|\w+);/gi, (all, name) => name[0] === '#'
      ? String.fromCodePoint(/^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1))) : ENTITIES[name] ?? all)
    .replace(/ /g, ' ').split('\n').map(line => line.trim()).filter(Boolean);
}

/** One server's wall clock time as an instant. */
function instant(text, offset) {
  const slash = text.match(/^(\d{4})\/(\d{2})\/(\d{2}) (\d{1,2}):(\d{2})$/);
  const words = text.match(/^([A-Z][a-z]+)\.? ?(\d{1,2}), (\d{4}) at (\d{1,2}):(\d{2})$/);
  const month = words && MONTHS.indexOf(words[1].slice(0, 3).toLowerCase());
  if (!slash && (!words || month < 0)) throw new Error(`Unreadable date: ${text}`);
  const [year, m, day, hour, minute] = slash ? [slash[1], slash[2] - 1, slash[3], slash[4], slash[5]].map(Number)
    : [Number(words[3]), month, Number(words[2]), Number(words[4]), Number(words[5])];
  const time = Date.UTC(year, m, day, hour, minute);
  if (new Date(time).getUTCDate() !== day || hour > 24 || minute > 59) throw new Error(`Impossible date: ${text}`);
  return new Date(time - offset * 3_600_000).toISOString().replace('.000Z', 'Z');
}
const both = text => ({ asia: instant(text, OFFSET.asia), americas: instant(text, OFFSET.americas) });
const day = (time, offset) => new Date(Date.parse(time) + offset * 86_400_000).toISOString().slice(0, 10);
const same = value => ({ asia: value, americas: value });

/** The update's maintenance window, the same moment on both servers. */
export function maintenance(lines) {
  const read = (server, offset) => {
    const line = lines.find(text => new RegExp(`^${server} Server: .*\\(UTC`).test(text));
    const match = line?.match(new RegExp(`Server: (${DATE})${DASH}(${DATE}) \\(UTC`));
    return match && [instant(match[1], offset), instant(match[2], offset)];
  };
  const asia = read('Asia', OFFSET.asia), americas = read('Americas / Europe', OFFSET.americas);
  if (!asia || !americas) return null;
  if (asia.join() !== americas.join()) throw new Error(`The two servers' maintenance times differ: ${asia} and ${americas}`);
  return { from: asia[0], to: asia[1] };
}

/** One written window. Null when it is not one this stage knows. */
export function readWindow(text, version, server) {
  const bound = server ? value => ({ [server]: instant(value, OFFSET[server]) }) : both;
  const value = text.replace(/\(server time\)/g, '').replace(/\s+([;,.])/g, '$1').replace(/\s+/g, ' ').replace(/\.$/, '').trim();
  const opening = same(version.start);
  if (/^Throughout the \[.+\] version$/.test(value)) return { start: opening, ends: 'version' };
  if (/^Permanently available after \[.+\] version (?:update|release)$/.test(value)) return { start: opening, ends: 'never' };
  const match = value.match(new RegExp(`^(?:Opens )?(?:(${DATE})|[Aa]fter \\[.+?\\] version (?:update|release))(.*)$`));
  if (!match) return null;
  const start = match[1] ? bound(match[1]) : opening;
  const rest = match[2].trim();
  if (!rest) return { start, ends: 'unstated' };
  const until = rest.match(new RegExp(`^${DASH}(${DATE})$`));
  if (until) return { start, end: bound(until[1]), ends: 'date' };
  if (new RegExp(`^${DASH}Before (?:the next )?version update and maintenance$`).test(rest)) return { start, ends: 'version' };
  const banners = rest.match(/^[;,] (?:and )?ends after (\d) \[Chartered Headhunting\] banners \(starting from (?:the )?\[(.+)\](?: banner)?\)$/);
  if (banners) return { start, ends: 'banners', banners: Number(banners[1]), from: banners[2] };
  const alongside = rest.match(/^[;,] (?:and )?ends at the same time as \[(.+?)\]/);
  if (alongside) return { start, ends: 'with', from: alongside[1] };
  return null;
}

const names = text => [...text.matchAll(/\[([^\]]+)\]/g)].map(match => match[1]);
export const slug = text => text.normalize('NFKD').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// The cover of a combined bulletin advertises the operator. Its weapon strip is the
// image immediately below the matching Issue heading, not necessarily the last image.
const combined = title => /Headhunting/.test(title) && names(title).some(name => name.endsWith(' Issue'));
function issueStrips(html) {
  const strips = new Map();
  let start = 0;
  for (const image of html.matchAll(/<img\b[^>]*>/gi)) {
    const heading = noticeLines(html.slice(start, image.index)).at(-1);
    start = image.index + image[0].length;
    const name = heading?.match(/^▼\s*\/\/\s*\[([^\]]+ Issue)\]\s+.*Issue(?: #\d+)? Details$/)?.[1];
    const cover = image[0].match(/\ssrc=["'](https:\/\/web-static\.hg-cdn\.com\/upload\/image\/\d{8}\/[\w-]+\.(?:jpe?g|png|webp))["']/i)?.[1];
    if (!name || !cover) continue;
    // Some notices (e.g. 8992) omit dimensions on the standard 1650 x 300 strip.
    const coverWidth = Number(image[0].match(/\sdata-width=["'](\d+)["']/)?.[1]) || 1650;
    const coverHeight = Number(image[0].match(/\sdata-height=["'](\d+)["']/)?.[1]) || 300;
    strips.set(name, { cover, coverWidth, coverHeight });
  }
  return strips;
}

/** A numbered heading as its name and kind. */
function heading(text, operators) {
  const [name, second] = names(text);
  if (!name) return null;
  let kind = text.replace(/\[[^\]]+\]/g, '').replace(/\s+/g, ' ').replace(/ ?#\d+/, '').trim();
  for (const operator of operators) if (kind.startsWith(operator + ' ')) kind = kind.slice(operator.length + 1);
  if (/Headhunting/.test(kind)) return { group: 'headhunting', name, kind: kind.replace(/ (?:Open|Details)$/, '') };
  if (/ Issue$/.test(name)) return { group: 'issue', name, kind: /RE-Factor/.test(kind) ? 'RE-Factor Issue' : 'Arsenal Issue' };
  if (name === 'Echoes of War') return { group: 'gameplay', name, kind: 'Permanent Challenge Mode', seasons: true };
  if (name === 'Umbral Monument') return { group: 'gameplay', name: second ?? name, kind: 'Umbral Monument' };
  if (name.startsWith('Delver of the Cryptic')) return { group: 'gameplay', name, kind: 'Puzzle-Solving Event', set: true };
  const group = /Update|Gameplay Mode/.test(kind) ? 'gameplay' : 'event';
  return { group, name, kind: kind.split(/ & (?=[A-Z][a-z]+ Event$)(?<!Fun & )|,/)[0].replace(/^Sign-In Event$/, 'Limited-Time Sign-In').trim() || 'Event' };
}

/** Every dated item of one version's update notes, plus the lines that carry a time this stage could not read. */
export function readVersionNotes(lines, version, operators) {
  const items = [], unread = [];
  const first = lines.findIndex(line => /^■ New (?:Headhunting|Events?\b)/.test(line));
  if (first < 0) throw new Error(`${version.title}: no banner or event section`);
  let stop = lines.findIndex((line, index) => index > first && /^(?:■ Acquisition Center Update|▼)/.test(line));
  if (stop < 0) stop = lines.length;
  let item = null, server = null, open = false;
  const start = fields => { item = { ...fields, windows: [], text: [] }; items.push(item); server = null; open = false; };
  const add = (text, context) => {
    const window = readWindow(text, version, server);
    if (window) item.windows.push({ ...window, ...(server && { server }) });
    else unread.push(`${item?.name ?? '?'}: ${context}`);
  };
  for (const line of lines.slice(first, stop)) {
    if (/^■ (?!Event (?:Time|Details))/.test(line)) { item = null; open = false; continue; }
    if (/^\d+\. /.test(line)) {
      const head = heading(line.replace(/^\d+\. /, ''), operators);
      if (head) start(head); else { item = null; unread.push(line); }
      continue;
    }
    if (!item) continue;
    const season = line.match(/^○ ?\[(Season [^\]]+)\]$/);
    if (season) { start({ group: 'gameplay', name: season[1], kind: 'Echoes of War' }); continue; }
    const nested = line.match(/^\[([^\]]+)\] (?:limited-time )?(?:challenge )?event will (?:also )?be available/);
    if (nested) { start({ group: 'event', name: nested[1], kind: 'Challenge Event' }); continue; }
    const side = line.match(/^(Asia|Americas \/ Europe) Server: ?(.*)$/);
    if (side && open) {
      server = side[1] === 'Asia' ? 'asia' : 'americas';
      if (side[2]) add(side[2], line);
      continue;
    }
    if (open && new RegExp(`^${DATE}`).test(line)) { add(line, line); continue; }
    const field = line.match(/^[·■○]\s*(.*?(?:Time|Availability|Season Update|opens)):\s*(.*)$/);
    if (!field || field[1].length > 60) { open = false; if (/^[·■○]/.test(line)) item.text.push(line); continue; }
    const [, label, value] = field;
    server = null;
    open = !value;
    if (/(?:Event|Content) Update Time$/.test(label)) {
      const dates = value.match(new RegExp(DATE, 'g'));
      if (dates) item.updates = dates.map(both); else unread.push(`${item.name}: ${line}`);
    } else if (/^(?:Event Time|Event Availability|Availability|Season Update|Update Time)$/.test(label)) {
      if (value) add(value, line);
    } else if (/^New spatial set \[.+\] opens$/.test(label)) {
      item.text.push(line);
      add(value, line);
    } else {
      // "[Secret Sanctuary] Availability", "Goods Exchange Availability": a part with a window of its own.
      const part = names(label)[0] ?? label.replace(/ (?:Availability|Time)$/, '');
      const window = readWindow(value, version);
      if (window) items.push({ group: item.group, name: item.name, part, kind: item.kind, windows: [window], text: [] });
      else unread.push(`${item.name}: ${line}`);
    }
  }
  for (const entry of items) {
    if (entry.set) {
      const set = entry.text.join('\n').match(/spatial set \[([^\]]+)\]/)?.[1];
      if (set) entry.part = set;
    }
    // A numbered item with no time of its own: the Echoes of War heading over its seasons.
    if (!entry.windows.length && !entry.seasons && !unread.some(line => line.startsWith(`${entry.name}: `))) unread.push(`${entry.name}: no time`);
  }
  return { items: items.filter(entry => entry.windows.length && !(entry.seasons && items.some(other => other.kind === 'Echoes of War'))), unread };
}

/** "features the Rate-UP 6★ operator [Kay]", or a list of them: the operators or weapons with raised odds. */
function rateUp(text, what) {
  const match = text.match(new RegExp(`Rate-UP 6★ ${what}s? ((?:\\[[^\\]]+\\](?:,? and |, | / | & )?)+)`));
  if (match) return names(match[1]);
  // A Special Headhunting raises no single operator: the few it can give are its featured ones.
  const pool = what === 'operator' && text.match(/Special Headhunting include: ([^.]+)\./);
  return pool ? pool[1].split(' / ').map(name => name.trim()) : [];
}

/** "6★ operators that may appear in this banner include: Kay / Argent Flow / Si / Ember / …": everyone a banner can give. */
const pool = text => text.match(/6★ operators that may appear.*? include: (.+)/)?.[1].split(' / ')
  // The sentence ends after the last name; a full stop inside an earlier one is part of it.
  .map((name, i, all) => (i === all.length - 1 ? name.replace(/\.(\s.*)?$/, '') : name).trim()) ?? [];

/**
 * A Chartered banner's rate-up operator stays in the next two, at the base odds. The notes list them
 * after the new one and before the permanent operators. A rate-up is in three banners, so a name in more than three is permanent.
 */
function earlierRateUps(listed, featured, permanent) {
  const rest = listed.filter(name => !featured.includes(name));
  const end = rest.findIndex(name => permanent.has(name));
  return end < 0 ? [] : rest.slice(0, end);
}

/** Per server windows, paired by their order, as single windows with both instants. */
function paired(windows) {
  const asia = windows.filter(window => window.server === 'asia'), americas = windows.filter(window => window.server === 'americas');
  if (!asia.length && !americas.length) return windows;
  if (asia.length !== americas.length) throw new Error('The two servers list a different number of windows');
  return asia.map((window, index) => ({ ends: window.ends,
    start: { ...window.start, ...americas[index].start }, ...(window.end && { end: { ...window.end, ...americas[index].end } }) }));
}

/**
 * The calendar, from the bulletin index and the articles it needs. `articles` maps an id to its lines.
 * Throws when a banner or a whole version cannot be read, so the last good file stays.
 */
export function buildCalendar({ posts, articles, operators, weapons, patches, strips = new Map(), warn = console.warn }) {
  const idOf = new Map(operators.map(({ id, name }) => [name, id]));
  const weaponOf = new Map(weapons.map(({ id, name }) => [name, id]));
  const notes = posts.filter(post => NOTES.test(post.title)).reverse();
  const starts = new Map();
  for (const post of posts.filter(post => MAINTENANCE.test(post.title))) {
    const window = articles.has(post.id) && maintenance(articles.get(post.id));
    const title = names(post.title)[0];
    if (window && !starts.has(title)) starts.set(title, window);
  }
  const versions = [];
  for (const post of notes) {
    const title = names(post.title)[0];
    const window = maintenance(articles.get(post.id));
    if (!window) throw new Error(`${post.title}: no maintenance time`);
    const known = patches.find(patch => patch.title === title)?.version;
    const before = versions.at(-1)?.version;
    // The wiki names a new version after the game does: until then it is the one after the last.
    const version = known ?? (before && before.replace(/\d+$/, minor => String(Number(minor) + 1)));
    if (!version) throw new Error(`${title}: no version number`);
    const record = { version, title, start: window.to, notice: post.url, cover: post.cover };
    const { items, unread } = readVersionNotes(articles.get(post.id), record, [...idOf.keys()]);
    for (const line of unread) warn(`::warning::Endfield ${version}: unread time, left out of the calendar: ${line}`);
    if (!items.some(item => item.group === 'headhunting') || items.length < 8) throw new Error(`${version}: only ${items.length} items could be read`);
    if (unread.length > (items.length + unread.length) / 5) throw new Error(`${version}: ${unread.length} times could not be read`);
    versions.push({ ...record, maintenance: window, items });
  }
  // A version the maintenance notice announces before its update notes are out.
  const newest = versions.at(-1);
  const next = [...starts].map(([title, window]) => ({ title, ...window })).filter(({ from }) => from > newest.maintenance.from)
    .sort((a, b) => a.from.localeCompare(b.from))[0];
  for (const [index, version] of versions.entries()) {
    const confirmed = versions[index + 1]?.maintenance.from ?? next?.from;
    if (confirmed) { version.end = confirmed; continue; }
    const cut = version.items.flatMap(item => item.windows).map(window => window.server === 'americas' && window.end?.americas)
      .filter(end => end && end.endsWith('T22:00:00Z')).sort().at(-1);
    version.end = cut ?? null;
    if (cut) version.endExpected = true;
  }

  const chartered = versions.flatMap(version => version.items.filter(item => item.kind === 'Chartered Headhunting')
    .map(item => ({ item, version }))).sort((a, b) => a.item.windows[0].start.asia.localeCompare(b.item.windows[0].start.asia));
  const pools = chartered.map(({ item }) => pool(item.text.join('\n'))).filter(names => names.length);
  const permanent = new Set(pools.flat().filter(name => pools.filter(names => names.includes(name)).length > 3));
  const bannerEnd = ({ item, version }) => item.windows[0].end ?? (version.end && same(version.end));
  const notices = posts.filter(post => /Headhunting|Issue\]|Event Details/.test(post.title) && !NOTES.test(post.title));
  const output = versions.map(version => {
    const entries = [], seen = new Map();
    for (const item of version.items) {
      for (const window of paired(item.windows)) {
        let { end = null, ends } = window, left;
        let expected = false;
        if (ends === 'version' && version.end) { end = same(version.end); expected = !!version.endExpected; }
        if (ends === 'banners') {
          const at = chartered.findIndex(banner => banner.item.name === window.from);
          if (at < 0) throw new Error(`${item.name}: it follows the unknown banner ${window.from}`);
          const last = chartered[at + window.banners - 1];
          if (last) { end = bannerEnd(last); expected = !last.item.windows[0].end && !!last.version.endExpected; }
          else left = at + window.banners - chartered.length;
        }
        if (ends === 'with') {
          const other = version.items.find(entry => entry.name === window.from);
          if (!other) throw new Error(`${item.name}: it ends with the unknown ${window.from}`);
          end = bannerEnd({ item: other, version });
          expected = !other.windows[0].end && !!version.endExpected;
        }
        if (end && (end.asia <= window.start.asia || end.americas <= window.start.americas)) throw new Error(`${item.name}: it ends before it starts`);
        const base = [version.version, item.name, item.part].filter(Boolean).map(slug).join('-');
        const turn = (seen.get(base) ?? 0) + 1;
        seen.set(base, turn);
        const text = item.text.join('\n');
        // A rerun has a notice of its own under the same name: the one from this version's days.
        const notice = item.part ? undefined : notices.find(post => names(post.title).includes(item.name)
          && post.date >= day(version.start, -7) && (!version.end || post.date <= day(version.end, 0)));
        const entry = { id: turn > 1 ? `${base}-${turn}` : base, group: item.group, kind: item.kind, name: item.name,
          ...(item.part && { part: item.part }), start: window.start, end, ...(expected && { endExpected: true }),
          ...(ends === 'never' && { permanent: true }), ...(left && { bannersLeft: left }), ...(item.updates && { updates: item.updates }) };
        if (item.group === 'headhunting') {
          const featured = rateUp(text, 'operator');
          if (!featured.length) warn(`::warning::Endfield ${version.version}: no rate-up operator found for ${item.name}`);
          const named = name => ({ name, ...(idOf.has(name) && { id: idOf.get(name) }) });
          entry.operators = featured.map(named);
          if (item.kind === 'Chartered Headhunting') {
            const earlier = earlierRateUps(pool(text), featured, permanent);
            // Always the last two: any other number is a list this stage misread.
            if (earlier.length === 2) entry.earlier = earlier.map(named);
            else warn(`::warning::Endfield ${version.version}: no earlier rate-up operators read for ${item.name}`);
          }
        }
        if (item.group === 'issue') {
          const featured = rateUp(text, 'weapon').map(name => name.replace(/ \([^)]+\)$/, ''));
          if (featured.length) entry.weapons = featured.map(name => ({ name, ...(weaponOf.has(name) && { id: weaponOf.get(name) }) }));
        }
        if (notice) {
          entry.notice = notice.url;
          if (item.group === 'issue' && combined(notice.title)) {
            const strip = strips.get(notice.id)?.get(item.name);
            if (strip && strip.cover !== notice.cover) Object.assign(entry, strip);
            else warn(`::warning::Endfield ${version.version}: missing issue art for ${item.name} in notice ${notice.id}`);
          } else if (notice.cover && item.kind !== 'Narrative Event') entry.cover = notice.cover;
        }
        entries.push(entry);
        if (item.group === 'headhunting' && /\[Combat Drills\] will also/.test(text)) {
          entries.push({ ...entry, id: `${version.version.replace('.', '-')}-combat-drills-${slug(entry.operators[0]?.name ?? item.name)}`, group: 'event',
            kind: 'Operator Trial Event', name: 'Combat Drills', part: entry.operators[0]?.name, cover: undefined, notice: undefined, earlier: undefined });
        }
      }
    }
    const pass = articles.get(version.notice.split('/').at(-1)).join('\n').match(/\[(Protocol Pass: [^\]]+)\] is available/)?.[1];
    if (pass) entries.push({ id: `${slug(version.version)}-${slug(pass)}`, group: 'event', kind: 'Protocol Pass', name: pass,
      start: same(version.start), end: version.end && same(version.end), ...(version.endExpected && { endExpected: true }) });
    // Reviewed artwork is specific to a version, including its separate windows and passes.
    for (const entry of entries) if (!entry.cover && eventCovers[entry.id]) Object.assign(entry, eventCovers[entry.id]);
    const { items, maintenance: window, ...record } = version;
    return { ...record, entries };
  });
  return { versions: output.reverse(), ...(next && { next: { title: next.title, maintenance: next.from, start: next.to } }) };
}

const NOTES = /^\[.+\] Version Update Notes$/;
const MAINTENANCE = /^\[.+\] Version (?:Pre-Download & Update Notice|Update & Maintenance Preview)$/;

export async function syncEndfieldEvents({ root = process.cwd(), fetcher = fetch, dryRun = false, warn } = {}) {
  const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const { posts } = read(NEWS), { operators, patches } = read(RECORDS), { weapons } = read(REFERENCE);
  const wanted = posts.filter(post => NOTES.test(post.title) || MAINTENANCE.test(post.title) || combined(post.title));
  const articles = new Map(), strips = new Map();
  for (const { id, title } of wanted) {
    const response = await fetcher(article(id), { signal: AbortSignal.timeout(30_000), redirect: 'error' });
    if (!response.ok) throw new Error(`Endfield notice ${id}: HTTP ${response.status}`);
    const { code, data } = await response.json();
    if (code !== 0 || data?.cid !== id || typeof data.data !== 'string' || !data.data.trim()) throw new Error(`Endfield notice ${id}: unreadable`);
    if (combined(title)) strips.set(id, issueStrips(data.data));
    else articles.set(id, noticeLines(data.data));
  }
  const calendar = buildCalendar({ posts, articles, operators, weapons, patches, strips, warn });
  const file = path.join(root, FILE);
  const previous = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  // The official index keeps every version's notes; one that goes missing is a bad read.
  for (const { version, entries } of previous ? JSON.parse(previous).versions : []) {
    const updated = calendar.versions.find(entry => entry.version === version);
    if (!updated) throw new Error(`Version ${version} is missing from the notices`);
    // Rediscovery can lag the calendar. Retain the matching published event art across refreshes.
    for (const event of updated.entries) {
      if (event.kind !== 'Narrative Event' || eventCovers[event.id]) continue;
      const old = entries.find(row => row.id === event.id && row.name === event.name && row.kind === event.kind);
      if (old?.cover === '/endfield/events/' + slug(event.name) + '.webp') {
        const { cover, coverWidth, coverHeight } = old;
        Object.assign(event, { cover, coverWidth, coverHeight });
      }
    }
  }
  // The staged-art pass picks up .cache/endfield-events-covers/ only after this stage succeeds.
  await mirrorCovers(calendar.versions.flatMap(version => [version, ...version.entries]), {
    root, fetcher, dryRun, stage: 'endfield-events', staging: dryRun ? null : beginStaging('endfield-events-covers', root),
  });
  const text = JSON.stringify(calendar, null, 1) + '\n';
  if (!dryRun && text !== previous) {
    const temporary = `${file}.${process.pid}.tmp`;
    try { fs.writeFileSync(temporary, text); fs.renameSync(temporary, file); }
    finally { fs.rmSync(temporary, { force: true }); }
  }
  return calendar;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--adopt-covers')) {
    await adoptCovers();
    process.exit(0);
  }
  const { versions, next } = await syncEndfieldEvents({ dryRun: process.argv.includes('--dry-run') });
  for (const version of versions) console.log(`Endfield ${version.version}: ${version.entries.length} entries, until ${version.end ?? 'unknown'}${version.endExpected ? ' (expected)' : ''}`);
  if (next) console.log(`Next: ${next.title}, ${next.start}`);
}
