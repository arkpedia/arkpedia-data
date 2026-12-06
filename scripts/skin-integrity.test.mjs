import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { isNonEventReleaseLabel, validateSkinReleaseIntegrity } from './skin-integrity.mjs';

const DATA_ROOT = path.resolve(import.meta.dirname, '../source/data');

function loadCurrentSource() {
  const skins = JSON.parse(fs.readFileSync(path.join(DATA_ROOT, 'skins.json'), 'utf8'));
  const eventsDir = path.join(DATA_ROOT, 'events');
  const events = fs.readdirSync(eventsDir)
    .filter(file => /^events_\d+\.json$/.test(file))
    .sort()
    .flatMap(file => JSON.parse(fs.readFileSync(path.join(eventsDir, file), 'utf8')));
  const eventStores = JSON.parse(fs.readFileSync(path.join(DATA_ROOT, 'event-stores.json'), 'utf8'));
  return { skins, events, eventStores };
}

test('current source/data skins, events, and event stores pass skin release integrity with zero errors', () => {
  const { skins, events, eventStores } = loadCurrentSource();
  assert.deepEqual(validateSkinReleaseIntegrity({ skins, events, eventStores }), []);
});

test('shop and sanctuary labels are rejected as skin.release values while real event names pass', () => {
  for (const label of [
    'Crystallization Sanctuary',
    '[CN] Crystallization Sanctuary',
    '(CN) Crystallization Sanctuary',
    'Secret Sanctuary',
    'Outfit Store',
    'Fashion Review',
    'Certificate Store',
    'Packs Store',
    '结晶圣所',
    '采购中心',
  ]) {
    assert.equal(isNonEventReleaseLabel(label), true, `expected ${label} to be rejected`);
  }
  for (const valid of [
    'Contingency Contract Obliteration',
    '[CN] Contingency Contract Obliteration',
    'Crossing',
    'Sanctuary of the Dawn',
    '[CN] 2026 April Fool Pack',
  ]) {
    assert.equal(isNonEventReleaseLabel(valid), false, `expected ${valid} to be allowed`);
  }
});

test('catches the exact Scene CCB#5 regression (release set to Crystallization Sanctuary)', () => {
  const { skins, events, eventStores } = loadCurrentSource();
  const mutated = skins.map(skin => (skin.skinId === 'char_336_folivo@wild#11'
    ? { ...skin, release: 'Crystallization Sanctuary' }
    : skin));
  const errors = validateSkinReleaseIntegrity({ skins: mutated, events, eventStores });
  assert.ok(errors.length >= 2, `expected multiple integrity failures, got: ${errors.join('; ')}`);
  assert.ok(errors.some(msg => msg.includes('char_336_folivo@wild#11') && msg.includes('shop/sanctuary name')), errors.join('\n'));
  assert.ok(errors.some(msg => msg.includes('char_336_folivo@wild#11') && msg.includes('Contingency Contract Obliteration')), errors.join('\n'));
});

test('catches debut skin rewards in event stores whose skins.json release is missing or points elsewhere', () => {
  const events = [
    {
      name: '[Story Collection] Crossing',
      cn: { dateRange: '2026/03/10–2026/03/17' },
      global: { dateRange: '2026/08/13–2026/08/20' },
      rewards: {
        name: 'Red Wine Championship Commission',
        currency: 'Cork Stopper',
        items: [{ name: 'Charm of the Tiles', type: 'skin', price: 350, stock: '1' }],
      },
    },
    {
      name: '[Side Story] People, A People',
      cn: { dateRange: '2026/04/07–2026/04/21' },
      global: { dateRange: '2026/09/16–2026/09/30' },
      rewards: {
        name: 'Snow-soaked Campfire',
        currency: 'Broken Poetry Verse',
        items: [{ name: 'Infiltrator', type: 'skin', price: 500, stock: '1' }],
      },
    },
  ];
  const skins = [
    {
      skinId: 'char_4023_rfalcn@epoque#52',
      model: 'Kestrel',
      name: 'Charm of The Tiles',
      release: null,
      howToObtain: 'Red Wine Championship Committee ( 350 Cork Wine Stopper )',
      cnReleaseAt: 1773129600, // 2026/03/10 CN
      globalReleaseAt: 1786640400, // 2026/08/13 Global
    },
    // Legitimate returning old skin resold in a later Side Story shop must NOT trigger a false positive.
    {
      skinId: 'char_355_ethan@epoque#7',
      model: 'Ethan',
      name: 'Infiltrator',
      release: 'Fan Appreciation Event',
      howToObtain: 'Fan Appreciation Sign-In Event (Day 9)',
      cnReleaseAt: 1604894400, // 2020/11/09 CN
      globalReleaseAt: 1588957200, // 2020/05/08 Global
    },
  ];

  const errors = validateSkinReleaseIntegrity({ skins, events });
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.match(errors[0], /char_4023_rfalcn@epoque#52/);
  assert.match(errors[0], /\[Story Collection\] Crossing/);
  assert.doesNotMatch(errors[0], /char_355_ethan@epoque#7/);
});
