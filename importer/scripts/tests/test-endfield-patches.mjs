import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = name => JSON.parse(readFileSync(new URL(`../../data/endfield-${name}.json`, import.meta.url), 'utf8'));
const { versions, videos } = read('patches');
const calendar = read('events').versions;
const { patches, operators, maps, bosses, stories } = read('tier-list');
const { weapons } = read('reference');

test('patch pages cover launch through 1.7 and link to the calendar notice for each update', () => {
  const byVersion = new Map(versions.map(row => [row.version, row]));
  assert.equal(byVersion.size, versions.length);
  for (let i = 0; i <= 7; i++) assert.ok(byVersion.has(`1.${i}`));
  const launch = byVersion.get('1.0');
  assert.equal(launch.notice, 'https://endfield.gryphline.com/en-us/news/4499');
  assert.equal(launch.start, '2026-01-22T03:00:00Z');
  assert.equal(launch.end, '2026-03-11T22:00:00Z');
  for (const row of versions) {
    assert.ok(patches.some(patch => patch.version === row.version), row.version);
    if (row !== launch) {
      const update = calendar.find(entry => entry.version === row.version);
      assert.ok(update, row.version);
      assert.equal(row.notice, update.notice);
    }
    for (const story of row.stories) {
      if (story.imageId) assert.equal(stories.find(s => s.id === story.imageId)?.version, row.version, story.imageId);
    }
    for (const item of [...row.stories, ...row.highlights]) {
      assert.ok(item.title.trim() && item.description.trim(), row.version);
    }
  }
});

test('a debut resolves to a catalogue entry and appears only once across versions', () => {
  for (const [group, entries] of Object.entries({ operators, weapons, areas: maps, bosses })) {
    const ids = new Set(entries.map(entry => entry.id));
    const seen = new Set();
    for (const row of versions) {
      for (const id of row[group]) {
        assert.ok(ids.has(id), `Unknown ${group} entry in ${row.version}: ${id}`);
        assert.ok(!seen.has(id), `Repeat debut in ${row.version}: ${id}`);
        seen.add(id);
      }
    }
  }
});

test('1.7 includes the five-star debuts and excludes the RE-Factor reruns', () => {
  const row = versions.find(entry => entry.version === '1.7');
  const names = (entries, ids) => ids.map(id => entries.find(entry => entry.id === id).name).sort();
  assert.deepEqual(names(operators, row.operators), ['Kay', 'Mimino']);
  assert.deepEqual(names(weapons, row.weapons), ['Raid Comet', 'Star of Tomorrow', 'Sweet Deal']);
  assert.deepEqual(row.bosses.map(id => bosses.find(boss => boss.id === id).inGameName), ['Bolete Prince']);
});

test('reviewed guides and the announced 2.0 program have distinct videos', () => {
  const byVersion = new Map(videos.map(video => [video.version, video]));
  assert.equal(byVersion.size, videos.length);
  for (const row of versions) assert.ok(byVersion.has(row.version), row.version);
  assert.equal(new Set(videos.map(v => v.youtubeId)).size, videos.length);
  for (const video of videos) {
    assert.match(video.youtubeId, /^[A-Za-z0-9_-]{11}$/);
    assert.ok(['livestream', 'preview', 'trailer'].includes(video.kind));
    if (video.startsAt) assert.equal(new Date(video.startsAt).toISOString(), video.startsAt);
  }
  const anniversary = byVersion.get('2.0');
  assert.equal(anniversary.kind, 'livestream');
  assert.equal(anniversary.youtubeId, '-VuvS4nX5qs');
  assert.ok(anniversary.startsAt);
});

test('operator stories resolve to reviewed narrative events and their own covers', () => {
  const { operatorStories } = read('patches');
  const events = new Map(calendar.flatMap(v => v.entries.map(e => [e.id, e])));
  const byOperator = new Map(operatorStories.map(row => [row.operatorId, row]));
  assert.equal(byOperator.size, operatorStories.length);
  assert.equal(new Set(operatorStories.map(row => row.eventId)).size, operatorStories.length);
  // English achievement names keyed by the suffix in achv_quest_<suffix>, through 1.7.
  const reviewed = {
    wolfgd: 'Lone Wolf', laevat: 'Let Fire Consume the Ashen Past',
    yvonne: 'Love, Scream & The Prototype', aglina: 'Letter From a Messenger',
    wulfa: 'The Red Knight', mifu: 'A Fistful of Reflections', camille: 'Danse Macabre',
    liino: 'Like a Star Streaking Through the Boundaries', typhoea: 'A Winter Dream Fogged Deep in the Woods',
    minghe: 'Back to the Rustics', sweetpie: 'I Dream of Honey Waffles',
  };
  const names = {};
  for (const { operatorId, eventId, name, cover } of operatorStories) {
    assert.ok(operators.some(op => op.id === operatorId), operatorId);
    const suffix = operatorId.split('_').at(-1);
    if (eventId.startsWith('1-0-')) {
      assert.equal(cover, '/endfield/events/' + eventId.slice(4) + '.webp');
      names[suffix] = name;
    } else {
      const event = events.get(eventId);
      assert.equal(event?.kind, 'Narrative Event', eventId);
      assert.ok(event.cover, eventId);
      assert.equal(name, undefined);
      assert.equal(cover, undefined);
      names[suffix] = event.name;
    }
  }
  for (const [suffix, expected] of Object.entries(reviewed)) assert.equal(names[suffix], expected);
});
