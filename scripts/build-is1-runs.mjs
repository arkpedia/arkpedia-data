// Historical Global records only. See docs/catalogue.md for reproducible inputs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { convertBuff } from '../importer/scripts/sync/is-planner-runs.mjs';

const archive = JSON.parse(readFileSync(new URL('../source/data/is-planner/is1-archive.json', import.meta.url)));
const bytes = readFileSync(process.argv[2]);
assert.equal(createHash('sha256').update(bytes).digest('hex'), archive.sourceSha256);
const table = JSON.parse(bytes);

function legacyEffect({ key, blackboard }) {
  // Legacy profession/buildable selectors predate the selector.* prefix. In particular
  // Frozen Claw has a second, boss-only bonus. Never convert it to a global boost.
  const fields = blackboard.map(field => {
    if (['profession', 'buildable'].includes(field.key)) return { ...field, key: 'selector.' + field.key };
    if (key === 'enemy_attribute_mul' && field.key === 'key' && field.valueStr === 'boss') {
      return { ...field, key: 'selector.boss_option' };
    }
    return field;
  });
  return convertBuff({ key, blackboard: fields });
}

const files = new Set(JSON.parse(readFileSync(new URL('../source/data/assets/public-asset-index.json', import.meta.url))).files);
function artwork(key) {
  const path = 'content-art/integrated-strategies/is1/' + key + '.webp';
  assert.ok(files.has(path), 'Missing Fungimist artwork ' + path);
  return '/' + path;
}

function item({ id, name, usage }) {
  const rules = table.itemTable.relics[id].buffs;
  const effects = rules.map(legacyEffect).filter(Boolean);
  const row = { id: 'is1_' + id, name, description: usage, icon: artwork(table.itemTable.items[id].iconId) };
  if (id === 'relic_150') {
    row.description += ' The game data targets Specialists instead. This effect is excluded from calculations.';
    return row;
  }
  if (effects.length) {
    row.effects = effects;
    if (effects.length < rules.length || id === 'relic_168') row.partial = true;
  }
  return row;
}

// Authored route advice using the Global names. PRTS 区域 lists the order and costs.
const source = 'https://prts.wiki/w/刻俄柏的灰蕈迷境#区域';
const routes = {
  ro_ending_1: [
    ['Skip the Bloodstained Flyer and the “Hand Gun”.'],
    ['Defeat the Rusthammer Warrior in Wilderness Hunting Group on Floor 5.'],
  ],
  ro_ending_2: [
    ['Finish Outfitted Attendance once. Play Outfitted Attendance or Treacherous Road.'],
    ['In Non-Existent Fairy Tale I, choose “He deserves a proper burial” and pay 5 Originium Ingots.'],
    ['In Non-Existent Fairy Tale II, spend 1 Objective HP three times and pick up the Psychedelic Treasure Map.', 160],
    ['Before the Floor 4 supply node, choose “Search around everywhere” in Non-Existent Fairy Tale III for the Bloodstained Flyer.', 161],
    ['Defeat the Frozen Monstrosity in Chilling Curse on Floor 5 without the “Hand Gun”.'],
  ],
  ro_ending_3: [
    ['Complete Perplexed Traveller first, unless playing during Unrestricted Mode.'],
    ['Before the Floor 3 boss, take the Heavy Metal Chest in After the Deathmatch.', 169],
    ['Choose the Pitch-Black Key after defeating the Floor 3 boss.', 170],
    ['Before the Floor 5 boss, choose “Carefully stash this item” in Looming Disaster to get the “Hand Gun”.', 168],
    ['Clear Floor 5, then defeat Gravestone in Avoid Dangerous Roads on Floor 6.'],
  ],
};
const endings = archive.endings.map(({ id, name }) => ({
  id: 'is1_' + id, name, source, art: artwork(table.endings[id].backgroundId),
  steps: routes[id].map(([step]) => step),
  stepItems: routes[id].map(([how, number]) => number ? [{ id: 'is1_relic_' + number, how }] : []),
}));
console.log(JSON.stringify({
  season: 1, squads: archive.squads.map(item), artifacts: archive.relics.map(item), mechanics: [], endings,
}));
