import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildCalendar, FILE, maintenance, noticeLines, readWindow, syncEndfieldEvents } from '../sync/sync-endfield-events.mjs';

const version = { start: '2026-11-25T04:00:00Z' };
const both = (asia, americas = asia) => ({ asia, americas });
const opening = both(version.start);

test('each wording of a window is read, on both servers', () => {
  const cases = {
    'After [Shroom] version update – Dec. 23, 2026 at 11:59 (server time)': { start: opening, end: both('2026-12-23T03:59:00Z', '2026-12-23T16:59:00Z'), ends: 'date' },
    'Dec. 16, 2026 at 12:00 (server time) – Before version update and maintenance': { start: both('2026-12-16T04:00:00Z', '2026-12-16T17:00:00Z'), ends: 'version' },
    'After [Ink] version update – Before the next version update and maintenance': { start: opening, ends: 'version' },
    'Sept. 16, 2026 at 12:00 – Sept. 30, 2026 at 16:00 (server time)': { start: both('2026-09-16T04:00:00Z', '2026-09-16T17:00:00Z'), end: both('2026-09-30T08:00:00Z', '2026-09-30T21:00:00Z'), ends: 'date' },
    '2026/03/19 12:00 – 2026/04/02 04:00 (server time)': { start: both('2026-03-19T04:00:00Z', '2026-03-19T17:00:00Z'), end: both('2026-04-01T20:00:00Z', '2026-04-02T09:00:00Z'), ends: 'date' },
    "Throughout the [Meeting You in the World o'Shrooms] version": { start: opening, ends: 'version' },
    'Permanently available after [Homecoming] version update': { start: opening, ends: 'never' },
    'Dec. 27, 2026 at 12:00 (server time)': { start: both('2026-12-27T04:00:00Z', '2026-12-27T17:00:00Z'), ends: 'unstated' },
    'Opens after [Shroom] version update; ends after 3 [Chartered Headhunting] banners (starting from the [Honey] banner)': { start: opening, ends: 'banners', banners: 3, from: 'Honey' },
    'Opens June 26, 2026 at 12:00 (server time), and ends after 3 [Chartered Headhunting] banners (starting from [Expunger of Sin])': { start: both('2026-06-26T04:00:00Z', '2026-06-26T17:00:00Z'), ends: 'banners', banners: 3, from: 'Expunger of Sin' },
    'Opens May 14, 2026 at 12:00 (server time); ends at the same time as [Fest] Special Headhunting.': { start: both('2026-05-14T04:00:00Z', '2026-05-14T17:00:00Z'), ends: 'with', from: 'Fest' },
  };
  for (const [text, expected] of Object.entries(cases)) assert.deepEqual(readWindow(text, version), expected, text);
});

test('an unknown wording is not read as something else', () => {
  for (const text of ['Dec. 16, 2026 at 12:00 (server time) – until further notice', 'Soon', 'After maintenance',
    'Dec. 16, 2026 at 12:00 (server time) – Before the collaboration ends']) assert.equal(readWindow(text, version), null, text);
  assert.throws(() => readWindow('Feb. 30, 2026 at 12:00 (server time)', version), /Impossible date/);
});

test('maintenance is one moment, and two servers that disagree are refused', () => {
  const lines = ['Asia Server: Nov. 25, 2026 at 06:00 – Nov. 25, 2026 at 12:00 (UTC+8)', 'Americas / Europe Server: Nov. 24, 2026 at 17:00 – Nov. 24, 2026 at 23:00 (UTC-5)'];
  assert.deepEqual(maintenance(lines), { from: '2026-11-24T22:00:00Z', to: '2026-11-25T04:00:00Z' });
  assert.throws(() => maintenance([lines[0], lines[1].replace('17:00', '18:00')]), /differ/);
});

const notes = (title, day, body) => [
  `Asia Server: ${day(1)} at 06:00 – ${day(1)} at 12:00 (UTC+8)`, `Americas / Europe Server: ${day(0)} at 17:00 – ${day(0)} at 23:00 (UTC-5)`,
  '■ New Headhunting Events and Issues', ...body(title), '■ Acquisition Center Update', '· [Protocol Pass: Test] is available.', '1. [Outside] Event', '· Event Time: never'];
const permanent = 'Ember / Lifeng / Last Rite';
const banner = (number, name, operator, window, earlier) => [`${number}. [${name}] Chartered Headhunting`, `· Availability: ${window}`,
  `· Headhunting Details: [${name}] Chartered Headhunting features the Rate-UP 6★ operator [${operator}]. 6★ operators that may appear in [${name}] Chartered Headhunting include: ${[operator, ...earlier].join(' / ')} / ${permanent}.`, `· During it, [Combat Drills] will also become available.`];
const events = ['■ New Events', ...[1, 2, 3, 4, 5, 6, 7].flatMap(n => [`${n}. [Event ${n}] Fun & Games Event`, '· Event Time: Throughout the [X] version']),
  '8. [Sanity Supply] Limited-Time Event', '· Event Time:', 'Asia Server:', 'Dec. 31, 2026 at 04:00 – Jan. 7, 2027 at 04:00 (server time)',
  'Americas / Europe Server:', 'Dec. 31, 2026 at 04:00 – Jan. 6, 2027 at 17:00 (server time)'];

function fixture() {
  const url = id => `https://endfield.gryphline.com/en-us/news/${id}`;
  const post = (id, title, date) => ({ id, title, date, url: url(id), cover: `cover-${id}` });
  return {
    posts: [post('3', '[Third Wind] Chartered Headhunting', '2026-11-24'), post('2', '[New] Version Update Notes', '2026-11-25'),
      post('1', '[Old] Version Update Notes', '2026-10-15')],
    articles: new Map([
      ['1', notes('Old', n => `Oct. ${14 + n}, 2026`, () => [...banner(5, 'Day One', 'Liino', 'Oct. 13, 2026 at 12:00 (server time) – Oct. 14, 2026 at 11:59 (server time)', ['Mr. Arcane', 'Camille']),
        ...banner(6, 'Day Two', 'Typhoeus', 'Oct. 14, 2026 at 12:00 (server time) – Oct. 15, 2026 at 11:59 (server time)', ['Liino', 'Mr. Arcane']), ...banner(1, 'First Wind', 'Si', 'After [Old] version update – Nov. 5, 2026 at 11:59 (server time)', ['Typhoeus', 'Liino']),
        '2. [Jade Issue] Arsenal Issue Open', '· Availability: Opens after [Old] version update; ends after 3 [Chartered Headhunting] banners (starting from [First Wind])',
        '· Issue Details: [Jade Issue] features the Rate-UP 6★ weapon [Jade Vessel (Greatsword)].',
        ...banner(3, 'Second Wind', 'Argent Flow', 'Nov. 5, 2026 at 12:00 (server time) – Before version update and maintenance', ['Si', 'Typhoeus']), ...events.slice(0, 15)])],
      ['2', notes('New', n => `Nov. ${24 + n}, 2026`, () => [...banner(1, 'Third Wind', 'Kay', 'After [New] version update – Dec. 23, 2026 at 11:59 (server time)', ['Argent Flow', 'Si']),
        '2. [Roamer Issue] Arsenal Issue Open', '· Availability: Opens after [New] version update; ends after 3 [Chartered Headhunting] banners (starting from [Third Wind])', ...events])],
    ]),
    operators: [{ id: 'si', name: 'Si' }, { id: 'kay', name: 'Kay' }], weapons: [{ id: 'jade', name: 'Jade Vessel' }],
    patches: [{ version: '1.6', title: 'Old' }],
  };
}

test('a calendar follows the chain of versions and banners, and leaves open what is not announced', () => {
  const { versions } = buildCalendar(fixture());
  const [now, old] = versions;
  const find = (from, name) => from.entries.find(entry => entry.name === name);
  assert.deepEqual(versions.map(entry => entry.version), ['1.7', '1.6'], 'a version the wiki does not list yet follows the last');
  assert.equal(old.end, '2026-11-24T22:00:00Z');
  assert.equal(old.endExpected, undefined);
  assert.deepEqual([now.end, now.endExpected], ['2027-01-06T22:00:00Z', true], 'the running version ends when Sanity Supply is cut short');
  assert.deepEqual(find(old, 'Second Wind').end, both('2026-11-24T22:00:00Z'));
  assert.deepEqual(find(old, 'Second Wind').operators, [{ name: 'Argent Flow' }], 'an operator without a record yet keeps the name');
  assert.deepEqual(find(now, 'Third Wind').operators, [{ name: 'Kay', id: 'kay' }]);
  assert.deepEqual(find(now, 'Third Wind').earlier, [{ name: 'Argent Flow' }, { name: 'Si', id: 'si' }], 'the last two rate-ups, without the permanent operators');
  assert.deepEqual(find(old, 'First Wind').earlier.map(({ name }) => name), ['Typhoeus', 'Liino'], 'rate-ups from before the first notes too');
  assert.deepEqual(find(old, 'Day Two').earlier.map(({ name }) => name), ['Liino', 'Mr. Arcane'], 'a full stop inside a name');
  assert.equal(find(now, 'Combat Drills').earlier, undefined);
  assert.equal(find(now, 'Third Wind').cover, 'cover-3');
  assert.deepEqual(find(old, 'Jade Issue').end, both('2026-12-23T03:59:00Z', '2026-12-23T16:59:00Z'), 'the third banner from First Wind is Third Wind');
  assert.deepEqual(find(old, 'Jade Issue').weapons, [{ name: 'Jade Vessel', id: 'jade' }]);
  assert.deepEqual([find(now, 'Roamer Issue').end, find(now, 'Roamer Issue').bannersLeft], [null, 2]);
  assert.equal(find(now, 'Event 1').kind, 'Fun & Games Event');
  assert.equal(find(now, 'Outside'), undefined, 'the sections after the events are not read');
  assert.deepEqual(find(now, 'Sanity Supply').end, both('2027-01-06T20:00:00Z', '2027-01-06T22:00:00Z'), 'each server keeps its own hours');
  assert.equal(find(now, 'Combat Drills').part, 'Kay');
  const ids = versions.flatMap(entry => entry.entries.map(({ id }) => id));
  assert.equal(new Set(ids).size, ids.length);
});

test('the maintenance notice of the next version fixes the running one\'s end', () => {
  const input = fixture();
  input.posts.unshift({ id: '4', title: '[Next] Version Pre-Download & Update Notice', date: '2027-01-05', url: 'x/4', cover: '' });
  input.articles.set('4', ['Asia Server: Jan. 8, 2027 at 06:00 – Jan. 8, 2027 at 12:00 (UTC+8)', 'Americas / Europe Server: Jan. 7, 2027 at 17:00 – Jan. 7, 2027 at 23:00 (UTC-5)']);
  const { versions: [now], next } = buildCalendar(input);
  assert.deepEqual([now.end, now.endExpected], ['2027-01-07T22:00:00Z', undefined]);
  assert.deepEqual(next, { title: 'Next', maintenance: '2027-01-07T22:00:00Z', start: '2027-01-08T04:00:00Z' });
});

test('one unreadable time is left out with a warning; several stop the stage', () => {
  const input = fixture(), warnings = [];
  const lines = input.articles.get('2'), at = lines.indexOf('1. [Event 1] Fun & Games Event') + 1;
  lines[at] = '· Event Time: Whenever the moon allows';
  const { versions: [now] } = buildCalendar({ ...input, warn: text => warnings.push(text) });
  assert.equal(now.entries.some(entry => entry.name === 'Event 1'), false);
  assert.ok(warnings.some(text => text.includes('moon')));
  for (const n of [2, 3, 4]) lines[lines.indexOf(`${n}. [Event ${n}] Fun & Games Event`) + 1] = '· Event Time: Whenever';
  assert.throws(() => buildCalendar({ ...input, warn() {} }), /could (?:not )?be read/);
});

test('a banner whose operator list is missing or reads wrong has no earlier rate-ups, and says so', () => {
  for (const list of ['', ' 6★ operators that may appear include: Kay, Argent Flow, Si, Ember, Lifeng, Last Rite.', ' 6★ operators that may appear include: Kay / Si / Ember / Lifeng / Last Rite.', ' 6★ operators that may appear include: Kay / A / B / C / Ember / Lifeng / Last Rite.']) {
    const input = fixture(), warnings = [];
    const lines = input.articles.get('2'), at = lines.findIndex(line => line.includes('operator [Kay]'));
    lines[at] = lines[at].replace(/ 6★ operators that may.*/, list);
    const { versions: [now, old] } = buildCalendar({ ...input, warn: text => warnings.push(text) });
    assert.equal(now.entries.find(entry => entry.name === 'Third Wind').earlier, undefined);
    // One bad line costs only its own banner.
    assert.deepEqual(old.entries.find(entry => entry.name === 'Second Wind').earlier.map(({ name }) => name), ['Si', 'Typhoeus']);
    assert.ok(warnings.some(text => text.includes('earlier rate-up')));
  }
});

function localFeed(t, input) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkpedia-endfield-events-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'data'));
  const write = (name, value) => fs.writeFileSync(path.join(root, 'data', name), JSON.stringify(value));
  write('endfield-news.json', { posts: input.posts });
  write('endfield-tier-list.json', { operators: input.operators, patches: input.patches });
  write('endfield-reference.json', { weapons: input.weapons });
  const fetcher = async url => {
    if (url.startsWith('https://web-static.hg-cdn.com/')) return new Response(Uint8Array.of(255, 216, 255));
    const id = url.match(/bulletin\/(\d+)\?/)[1];
    return Response.json({ code: 0, data: { cid: id, data: input.articles.get(id).map(line => `<p>${line.replace('&', '&amp;')}</p>`).join('') } });
  };
  return { root, fetcher, write };
}

test('a combined bulletin supplies the issue section of that notice, never the operator cover', async t => {
  const input = fixture();
  input.posts[0].title = '[Third Wind] RE-Factor Headhunting #1 and [Roamer Issue] RE-Factor Issue #1 Available';
  const cdn = 'https://web-static.hg-cdn.com/upload/image/20261214/';
  const lines = [
    '▼// [Third Wind] RE-Factor Headhunting #1 Details', `<img src="${cdn}operator.png">`,
    '<strong>▼// [Roamer Issue] RE-Factor Issue #1 Details\u00a0</strong>', `<img src="${cdn}weapon.png">`,
    '▼// [Other Issue] RE-Factor Issue #1 Details', `<img src="${cdn}other.png">`,
  ];
  input.articles.set('3', lines);
  const { root, fetcher } = localFeed(t, input);
  const warnings = [];
  const read = async () => (await syncEndfieldEvents({ root, fetcher, warn: line => warnings.push(line) })).versions[0].entries;
  const entries = await read(), weapon = entries.find(item => item.name === 'Roamer Issue');
  assert.equal(entries.find(item => item.name === 'Third Wind').cover, 'cover-3');
  assert.deepEqual([weapon.cover, weapon.coverWidth, weapon.coverHeight], [cdn + 'weapon.png', 1650, 300]);
  assert.equal(warnings.length, 0);
  lines[3] = `<img data-width="1320" data-height="240" src="${cdn}small.jpg">`;
  const small = (await read()).find(item => item.name === 'Roamer Issue');
  assert.deepEqual([small.cover, small.coverWidth, small.coverHeight], [cdn + 'small.jpg', 1320, 240]);
  for (const invalid of ['<img src="https://untrusted.example/cover.png">', '', `<img src="${cdn}../outside.jpg">`]) {
    lines[3] = invalid;
    const missing = (await read()).find(item => item.name === 'Roamer Issue');
    assert.equal(missing.cover, undefined);
    assert.equal(missing.notice, input.posts[0].url);
    assert.match(warnings.at(-1), /missing issue art for Roamer Issue/);
  }
});

test('reviewed calendar art matches a version and an exact window', () => {
  const input = fixture();
  const { versions: [now] } = buildCalendar(input);
  assert.equal(now.entries.find(entry => entry.name === 'Sanity Supply').cover, '/endfield/events/sanity-supply.webp');
  input.patches.push({ title: 'New', version: '2.0' });
  const [later] = buildCalendar(input).versions;
  assert.equal(later.entries.find(entry => entry.name === 'Sanity Supply').cover, undefined);
});

test('a failed article or a lost version keeps the last good file', async t => {
  const input = fixture();
  const { root, fetcher, write } = localFeed(t, input);
  await syncEndfieldEvents({ root, fetcher });
  const saved = fs.readFileSync(path.join(root, FILE), 'utf8');
  assert.equal(JSON.parse(saved).versions.length, 2);
  await assert.rejects(syncEndfieldEvents({ root, fetcher: async () => new Response('', { status: 503 }) }), /HTTP 503/);
  write('endfield-news.json', { posts: input.posts.slice(0, 2) });
  await assert.rejects(syncEndfieldEvents({ root, fetcher }), /missing|no version number/);
  assert.equal(fs.readFileSync(path.join(root, FILE), 'utf8'), saved);
});

test('notice text keeps its lines and characters', () => {
  assert.deepEqual(noticeLines('<p>A&nbsp;&amp; <b>B</b></p><p>It&#39;s 6★<br/>two</p>'), ["A & B", "It's 6★", 'two']);
});

test('a calendar refresh keeps previously verified narrative artwork on the exact event', async t => {
  const input = fixture();
  const lines = input.articles.get('2');
  lines[lines.indexOf('1. [Event 1] Fun & Games Event')] = '1. [New Day] Narrative Event';
  input.posts.push({ ...input.posts[0], id: '4', title: '[New Day] Narrative Event Details', cover: 'generic-thumbnail' });
  const { root, fetcher, write } = localFeed(t, input);
  const first = await syncEndfieldEvents({ root, fetcher });
  const find = calendar => calendar.versions[0].entries.find(row => row.kind === 'Narrative Event');
  assert.equal(find(first).notice, input.posts.at(-1).url);
  assert.equal(find(first).cover, undefined);
  Object.assign(find(first), { cover: '/endfield/events/new-day.webp', coverWidth: 1200, coverHeight: 675 });
  write('endfield-events.json', first);
  assert.deepEqual(find(await syncEndfieldEvents({ root, fetcher })), find(first));
});
