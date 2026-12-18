import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = name => JSON.parse(readFileSync(new URL(`../../data/endfield-${name}.json`, import.meta.url), 'utf8'));
const { versions } = read('patches');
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
