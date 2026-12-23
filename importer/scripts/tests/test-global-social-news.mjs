import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { importSocial, parseLaunch } from '../sync/sync-global-social-news.mjs';
import { addSocialNews, SOCIAL_FILE, statusUrl } from '../sync/global-social-news.mjs';
import { unpublishedSocial } from '../content/client-version-dispatch.mjs';
import { assertEventRewards } from '../build/build-event-rewards.mjs';

const title = 'The Black Flow of the Drowning Seekers';
const name = '[Integrated Strategies] ' + title;
const day = 'December 23, 05:30 (UTC-7)';
const text = `Dear Doctor, Integrated Strategies: ${title} will soon be live on ${day}.`;
const ids = ['2134846327486062835', '2134861417174237420', '2134936932098707795', '2135208718094520639',
  '2135223809581973674', '2135555998249316852', '2135571115481382923'];
const posts = ['effects of this theme', 'mechanisms and enemies', null, 'features of this mode', 'how it works',
  'permanent rewards', 'new independent mode: Practitioner List'].map((topic, i) => ({
  id: ids[i], publishedAt: '2026-12-21T11:00:02.000Z',
  text: topic ? text + ' Here is a brief introduction to ' + topic + '.'
    : `Arknights Official Trailer - ${title}\nNew Integrated Strategies will be live on ${day}!`,
  photos: Array.from({ length: [8, 4, 0, 4, 8, 5, 3][i] }, (_, j) =>
    ({ url: `https://pbs.twimg.com/media/${i}_${j}.jpg`, width: 1920, height: 1080, alt: null })),
}));
const now = new Date('2026-12-23T12:45Z');
const article = { url: 'https://www.arknights.global/news/9999', title: 'Version update', publishTime: +now,
  lines: ['01 INTEGRATED STRATEGIES: ' + title.toUpperCase(), 'UPDATE TIME: ' + day] };
const file = 'data/events/events_2026.json', details = 'data/mode-details.json', website = 'data/official-news/global/9999.json';
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'social-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const read = f => JSON.parse(fs.readFileSync(path.join(root, f)));
  const write = (f, value) => {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), JSON.stringify(value, null, 2) + '\n');
  };
  write(file, []);
  write(details, { modes: {} });
  write('data/is-planner/themes.json', { themes: [{ id: 7, name: title, art: '/poster.webp', cnOnly: true }] });
  const timing = id => id === 'rogue_6' ? { releaseDate: '2026/07/17', startAt: '2026-07-17T08:00:00.000Z' } : null;
  const sync = batch => importSocial(root, batch, { now, timing });
  return { root, read, write, sync };
}

test('incremental guides, late trailer and replay converge to one IS launch, one News entry and six ordered guides', t => {
  const { read, sync } = fixture(t);
  sync([posts[1]]);
  sync(posts.filter((_, i) => i !== 2));
  const result = sync([posts[2]]);
  assert.deepEqual(sync(posts), result);
  assert.equal(result.launches.length, 1);
  assert.equal(read(file).length, 1);
  assert.deepEqual(read(file)[0].global, { dateRange: null, note: null, startAt: '2026-12-23T12:30:00.000Z',
    releaseDate: '2026/12/23', timingSource: statusUrl(ids[2]) });
  const mode = read(details).modes[name];
  assert.equal(mode.source, statusUrl(ids[2]));
  assert.deepEqual(mode.guides.map(g => g.panelCount), [8, 4, 4, 8, 5, 3]);
  assert.deepEqual(mode.panels.map(p => p.image), posts.flatMap(p => p.photos.map(photo => photo.url)));
  const rewards = {};
  addSocialNews(rewards, read(file), [], result.launches);
  assertEventRewards(rewards);
  assert.equal(rewards[name].groups.length, 1);
  assert.equal(rewards[name].groups[0].source, mode.source);
  assert.deepEqual(rewards[name].groups[0].art, []);
});

test('website coverage wins before and after import, including a named section in a larger announcement', t => {
  const { read, write, sync } = fixture(t);
  write(website, article);
  assert.equal(sync(posts).launches.length, 0);
  assert.deepEqual(read(file), []);
  const late = fixture(t);
  const state = late.sync(posts);
  const rewards = {};
  addSocialNews(rewards, late.read(file), [article], state.launches);
  assert.deepEqual(rewards, {});
  late.write(website, article);
  assert.equal(late.sync([]).launches.length, 0);
  assert.equal(late.read(details).modes[name].source, article.url);
  assert.equal(late.read(file)[0].global.timingSource, article.url);
});

test('existing editorial work and subsequent edits supersede generated content', t => {
  const { read, write, sync } = fixture(t);
  sync(posts);
  const edited = read(details);
  edited.modes[name].description = ['Handwritten'];
  write(details, edited);
  assert.equal(sync([]).launches.length, 0);
  write(SOCIAL_FILE, { seen: [], launches: [] });
  assert.equal(sync(posts).launches.length, 0);
  assert.deepEqual(read(details), edited);
});

test('ambiguous announcements are held with their URL. A conflicting batch creates no launch', t => {
  const { read, sync } = fixture(t);
  sync([posts[0], { ...posts[1], text: text.replace('05:30', '06:30') },
    { ...posts[2], text: 'Dear Doctor, a new event will soon be live!' }]);
  assert.deepEqual(read(file), []);
  assert.deepEqual(read('data/quarantine.json').entries.map(e => e.sourceRef), ids.slice(0, 3).map(statusUrl));
  for (const invalid of ['February 30, 12:00 (UTC-7)', 'December 23, 24:10 (UTC-7)', 'December 22, 04:00 (UTC+8)',
    'December 20, 04:00 (UTC-7)', 'December 23, 04:00', 'March 3, 10:00 (UTC-7)']) {
    assert.equal(parseLaunch({ ...posts[0], text: text.replace(day, invalid) }), null);
  }
  assert.equal(parseLaunch({ ...posts[0], text: text.replace('December 23', 'January 3') }).startAt, '2027-01-03T12:30:00.000Z');
});

test('distinct timed announcements keep separate links and leave the confirmed schedule intact', t => {
  const { read, write, sync } = fixture(t);
  const event = { name: '[Side Story] Test Story', global: { startAt: '2026-12-23T12:30:00.000Z' } };
  write(file, [event]);
  const state = sync(posts.slice(0, 2).map(p => ({ ...p, text: `Side Story: Test Story will be live on ${day}.` })));
  const rewards = {};
  addSocialNews(rewards, read(file), [], state.launches);
  assertEventRewards(rewards);
  assert.deepEqual(rewards[event.name].groups.map(g => g.source), ids.slice(0, 2).map(statusUrl));
  assert.deepEqual(read(file), [event]);
});

test('dispatcher checks unseen posts only and preserves the complete string id', async () => {
  const id = ids[0];
  const api = seen => () => ({ content: Buffer.from(JSON.stringify({ seen, webSeen: seen })).toString('base64') });
  let calls = 0;
  const fetcher = async url => {
    calls++;
    if (url.includes('teapawt')) return { ok: true, text: () => `href="/ArknightsEN/status/${id}"` };
    return { ok: true, json: () => ({ code: 200, tweet: { id, url: statusUrl(id), text,
      author: { id: '1126470462777610241', screen_name: 'ArknightsEN' }, created_timestamp: 1797822002 } }) };
  };
  assert.deepEqual(await unpublishedSocial(fetcher, api([]), 'main', now, { regions: ['en'], cafe: false }), ['x-' + id]);
  assert.deepEqual(await unpublishedSocial(fetcher, api([id]), 'main', now, { regions: ['en'], cafe: false }), []);
  assert.equal(calls, 3);
  const missing = () => { throw new Error('gh: Not Found (HTTP 404)'); };
  assert.deepEqual(await unpublishedSocial(fetcher, missing, 'main', now, { regions: ['en'], cafe: false }), ['x-' + id]);
  const unreliable = () => { throw new Error('HTTP 503'); };
  await assert.rejects(() => unpublishedSocial(fetcher, unreliable, 'main', now, { regions: ['en'], cafe: false }), /503/);
  assert.equal(calls, 5);
});

test('incidental mentions do not suppress a launch. A later notice corrects its time even if X is down', t => {
  const { read, write, sync, root } = fixture(t);
  write(website, { ...article, title: title + ' merchandise', lines: ['01 ' + title.toUpperCase() + ' SHOP OPEN',
    'See https://example.invalid/' + title.replaceAll(' ', '-'), 'A preview of ' + title] });
  assert.equal(sync(posts).launches.length, 1);
  write(website, { ...article, lines: [article.lines[0], 'UPDATE TIME: December 23, 06:30 (UTC-7)'] });
  importSocial(root, [], { now, unavailable: true });
  assert.equal(read(file)[0].global.startAt, '2026-12-23T13:30:00.000Z');
  assert.equal(read(details).modes[name].source, article.url);
  assert.ok(read('data/quarantine.json').entries.some(entry => entry.key === 'social-feed'));
});

test('a later roster match retries without another network lookup or dispatch', t => {
  const { read, write, sync } = fixture(t);
  const post = { ...posts[0], text: `Dear Doctor,\n\nNew special event: Test Story will soon be live on ${day}.` };
  const initial = sync([post]);
  assert.deepEqual(initial.seen, [post.id]);
  assert.equal(initial.pending.length, 1);
  write(file, [{ name: 'Test Story', global: { startAt: '2026-12-23T12:30:00.000Z' } }]);
  const next = sync([]);
  assert.equal(next.pending.length, 0);
  assert.equal(next.launches.length, 1);
  assert.deepEqual(read('data/quarantine.json').entries, []);
});
