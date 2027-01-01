import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isNpcPortrait, npcProfile } from '../imports/story-npcs.mjs';

const read = path => JSON.parse(fs.readFileSync(new URL(path, import.meta.url)));
const sources = read('../imports/story-npc-cast.json');
const extras = read('../imports/story-npc-art.json');
const files = new Set(read('../../data/assets/public-asset-index.json').files);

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

test('reviewed portraits come from the AVG inventory, indexed illustrations or the matching source record', () => {
  const art = new Set();
  for (const [name, row] of Object.entries(sources)) {
    for (const file of row.art ?? []) {
      const id = 'npc_' + (row.name ?? name.replace(/ \(NPC\)$/, '')).replaceAll(' ', '_');
      assert.ok(isNpcPortrait(file, id, files), file);
      assert.ok(!art.has(file), name);
      art.add(file);
    }
  }
  for (const [name, items] of Object.entries(extras)) {
    assert.ok(Object.hasOwn(sources, name));
    for (const item of items) {
      assert.ok(item.width >= 512 && item.height >= 512);
      assert.match(item.sha256, /^[a-f0-9]{64}$/);
      assert.ok(item.sourceHash);
      assert.equal(new URL(item.url).hostname, 'raw.githubusercontent.com');
    }
  }
  assert.deepEqual(sources.Jun.roles, { Jun: ['act49side'] });
  assert.ok(sources.Jun.art.every(file => file.startsWith('avg_npc_2126_1/')));
  assert.deepEqual(sources['High Priest'].art, ['avg_npc_074.png']);
  assert.equal(sources.Sui.artSpoiler, true);
});

test('indexed illustrations match the NPC and preserve both Paganini poses', () => {
  const base = '/content-art/story-npcs/';
  assert.deepEqual(sources.Paganini.art, [base + 'npc_Paganini_A.webp', base + 'npc_Paganini_B.webp']);
  assert.deepEqual(sources['E. E. Erikson'].art, [base + 'npc_E._E._Erikson.webp']);
  assert.equal(isNpcPortrait(sources.Biu.art[0], 'npc_Ah_Gen', files), false);
  assert.equal(isNpcPortrait(sources.Biu.art[0], 'npc_Biu', new Set()), false);
  assert.equal(isNpcPortrait('/npc-icons/Biu.webp', 'npc_Biu', files), false);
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

test('named NPC aliases are scoped to the scenes that establish who speaks', () => {
  assert.deepEqual(sources['Islam Witte'].roles.Witte, ['act18d0', 'act51side', 'main_16', 'main_17']);
  assert.deepEqual(sources['Ioleta Russell'].roles.Russell, ['act13side', 'main_17']);
  assert.deepEqual(sources['Jara Wilson'].roles.Marianne, ['act25side', 'act43side']);
  assert.deepEqual(sources['Rat King'].roles['Master Lin'], ['story_ethan_set_1']);
  assert.deepEqual(sources.Faust.roles.Sasha, ['main_6', 'main_8']);
  assert.deepEqual(sources.Theresis.roles.Regent, ['main_7', 'main_9']);
  assert.deepEqual(sources['Mark Max'].roles, { "'President'": ['act25side'], President: ['rogue_6'] });
  assert.deepEqual(sources['The First Saint'].roles["'Matriarch'"], ['act42side']);
  assert.equal(sources['The First Saint'].roles.Matriarch, undefined); // Keph
  assert.deepEqual(sources['Guard (NPC)'].roles.Guard, ['act10mini', 'main_13', 'main_9']);
  assert.deepEqual(sources.Butler.roles.Butler, ['act27side', 'act5d0', 'story_bison_set_1']);
  assert.deepEqual(sources.Lydia.roles, { Lydia: ['act48side'], 'Young Lydia': ['act48side'] });
  // Other Confessarii hold the same title. A matching title by itself
  // cannot assign their dialogue to the individual in this portrait.
  assert.deepEqual(sources["Qui'sartuštaj"].roles.Confessarius, ['act33side', 'main_11', 'main_13']);
});

test('Relaunch Anchor Part 1 uses the two existing archive portraits', () => {
  const claims = Object.entries(sources).flatMap(([name, row]) =>
    Object.entries(row.roles ?? {}).filter(([, chapters]) => chapters.includes('sandbox_2'))
      .map(([label]) => [name, label, row.art]));
  assert.deepEqual(claims, [
    ['Sharp', 'Sharp', ['avg_npc_252.png']],
    ['Stormeye', 'Stormeye', ['avg_npc_167.png']],
  ]);
});
