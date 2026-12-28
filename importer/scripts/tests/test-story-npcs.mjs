import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { npcProfile } from '../imports/story-npcs.mjs';

const read = path => JSON.parse(fs.readFileSync(new URL(path, import.meta.url)));
const sources = read('../imports/story-npc-cast.json');
const extras = read('../imports/story-npc-art.json');
const files = new Set(read('../imports/story-characters.json').paths);

test('a playable character with the same name cannot supply NPC profile text', () => {
  const tables = {
    handbook: { npcDict: {}, handbookDict: { char_jun: { storyTextAudio: [{ storyTitle: 'Profile', stories: [{ storyText: 'Unrelated' }] }] } } },
    enemies: { boss: { enemyId: 'boss', name: 'The boss', description: 'Encounter' } },
  };
  assert.equal(npcProfile('Jun', {}, tables), undefined);
  assert.deepEqual(npcProfile('Other', { enemy: 'boss' }, tables),
    { source: 'enemy', sourceId: 'boss', title: 'The boss', text: 'Encounter' });
  tables.enemies.boss.hideInHandbook = true;
  assert.throws(() => npcProfile('Other', { enemy: 'boss' }, tables));
  assert.throws(() => npcProfile('Other', { card: 'bad' }, { ...tables, cards: {} }));
});

test('reviewed portraits come from the AVG inventory or the matching source record', () => {
  const art = new Set();
  for (const [name, row] of Object.entries(sources)) {
    for (const file of row.art ?? []) {
      assert.ok(files.has(file), file);
      assert.ok(!art.has(file), name);
      art.add(file);
    }
  }
  for (const [name, items] of Object.entries(extras)) {
    assert.ok(Object.hasOwn(sources, name));
    for (const item of items) {
      assert.ok(item.width >= 512 && item.height >= 512);
      assert.match(item.sha256, /^[a-f0-9]{64}$/);
      assert.ok(item.sourceHash || item.wikiSha1);
      if (item.wikiSha1) assert.ok(item.title.startsWith('File:' + name), item.title);
    }
  }
  assert.deepEqual(sources.Jun.roles, { Jun: ['act49side'] });
  assert.ok(sources.Jun.art.every(file => file.startsWith('avg_npc_2126_1/')));
  assert.deepEqual(sources['High Priest'].art, ['avg_npc_074.png']);
  assert.equal(sources.Sui.artSpoiler, true);
});

test('all reviewed roles are unambiguous by both story and name', () => {
  const found = new Set();
  for (const row of Object.values(sources)) {
    for (const [label, chapters] of Object.entries(row.roles ?? {})) {
      for (const chapter of chapters) {
        const key = JSON.stringify([label, chapter]);
        assert.ok(!found.has(key), key);
        found.add(key);
      }
    }
  }
  assert.deepEqual(sources['Mio (Ato)'].roles.Mio, ['act44side']);
  assert.ok(!sources.Mio.roles.Mio.includes('act44side'));
  assert.ok(!sources.Dario.roles.Dario);
  assert.equal(sources['Midnight (Houei)'].focus.Midnight, 'avg_npc_2101_1');
});
