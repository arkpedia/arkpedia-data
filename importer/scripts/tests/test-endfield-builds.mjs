import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FILE } from '../sync/sync-endfield-builds.mjs';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
const data = read(FILE);
const ref = read('data/endfield-reference.json');

test('each recipe yields an identifiable gear item with independently indexed stat lines', () => {
  const sets = new Set(data.sets.map(set => set.id));
  assert.equal(sets.size, data.sets.length);
  assert.ok(sets.size >= 24 && data.gear.length >= 291);
  assert.equal(new Set(data.gear.map(item => item.id)).size, data.gear.length);
  for (const set of data.sets) {
    assert.ok(set.count > 0 && set.bonuses && set.name && set.description);
    assert.doesNotMatch(set.description, /[{}<>]/);
  }
  for (const g of data.gear) {
    assert.ok(g.name && ['Armor', 'Gloves', 'Kit'].includes(g.type));
    assert.equal(g.image, '/endfield/gear/' + g.id + '.webp');
    assert.ok(!g.set || sets.has(g.set));
    assert.ok(g.def > 0 && g.level > 0);
    assert.equal(new Set(g.stats.map(x => x.index)).size, g.stats.length);
    assert.equal(g.stats.at(-1).index, 3);
    for (const { name, values } of g.stats) {
      assert.ok(name && values.every((v, i) => Number.isFinite(v) && v > (values[i - 1] ?? 0)));
      assert.equal(values.length, g.rarity === 5 ? 4 : 1);
    }
  }
  const gloves = data.gear.find(g => g.id === 'item_equip_t4_suit_usp02_hand_06');
  assert.deepEqual(gloves.stats[0].values, [65, 71, 78, 84]);
  assert.ok(gloves.stats[2].percent && Math.abs(gloves.stats[2].values[3] - 26.69643) < .0001);
  const comm = data.gear.find(g => g.id === 'item_equip_t1_parts_tundra01_edc_01');
  assert.deepEqual(comm.stats.map(s => [s.index, s.name]), [[3, 'Critical Rate']]);
});

test('every operator level curve agrees with its dossier and preview', () => {
  const roster = read('data/endfield-tier-list.json').operators;
  assert.equal(Object.keys(data.operators).length, roster.length);
  for (const { id, details } of roster) {
    const op = data.operators[id];
    assert.equal(op.levels.length, 90);
    assert.ok(op.levels.every(row => row.length === 6 && row.every(n => n > 0)));
    assert.deepEqual(op.levels[89], ['hp', 'atk', 'strength', 'agility', 'intellect', 'will']
      .map(key => Number(details.stats[key].toFixed(6))));
    assert.equal(op.nodes.length, 4);
    assert.deepEqual(op.potentials.map(p => p.description),
      read('data/endfield-operators/' + id + '.json').potentials.map(p => p.description));
  }
});

test('compact skill metrics reproduce the full operator archive at each rank', () => {
  const roster = read('data/endfield-tier-list.json').operators;
  assert.equal(Object.keys(data.skillRanks).length, roster.length * 4);
  for (const { id, details } of roster) {
    const archive = read('data/endfield-operators/' + id + '.json');
    for (const skill of details.skills) {
      const { metrics, ranks } = data.skillRanks[skill.id];
      assert.ok(ranks.length > 1);
      assert.deepEqual(ranks.map(values => values.map((value, i) => ({ name: metrics[i], value }))),
        archive.skillRanks[skill.id].map(rank => rank.stats), skill.id);
    }
  }
});

test('each promotion and prerequisite is charged once with the correct type of EXP', () => {
  assert.equal(data.costs.length, 89);
  assert.ok(data.costs.every((c, i) => c[i < 59 ? 'item_expcard_stage1_high' : 'item_expcard_stage2_high'] > 0));
  for (const op of Object.values(data.operators)) {
    assert.deepEqual(Object.keys(op.promotions), ['20', '40', '60', '80']);
    const costs = [...data.costs, ...Object.values(op.promotions)];
    assert.equal(costs.reduce((sum, x) => sum + x.item_gold, 0), 537620);
    for (const id of new Set(costs.flatMap(x => Object.keys(x)))) {
      assert.ok(data.materials[id].name);
      assert.equal(data.materials[id].image, '/endfield/materials/' + id + '.webp');
    }
  }
});

test('weapon stats and rank one match reference, including three-star essence tags', () => {
  assert.equal(Object.keys(data.weapons).length, ref.weapons.length);
  for (const { id, type, skills, maxLevel, baseAtk, maxAtk, rarity } of ref.weapons) {
    const weapon = data.weapons[id];
    assert.equal(weapon.type, type);
    assert.equal(weapon.atk.length, maxLevel);
    assert.equal(weapon.atk[0], baseAtk);
    assert.equal(weapon.atk.at(-1), maxAtk);
    assert.deepEqual(weapon.skills.map(s => data.essences.find(e => e.id === s.tag).slot),
      rarity === 3 ? [0, 2] : [0, 1, 2]);
    for (const [i, line] of weapon.skills.entries()) {
      assert.equal(line.descriptions[0], skills[i].description);
      assert.equal(line.descriptions.length, 9);
      assert.equal(line.values.length, 9);
      assert.ok(line.values.every(Number.isFinite));
    }
  }
});

test('all operator training and weapon tuning recipes resolve at the current pin', () => {
  const { training, recipes, rankCaps, weaponLevels, tuning, expItemId, itemExp, refundUnit } = data.upgrades;
  assert.deepEqual(rankCaps, [1, 3, 6, 9, 12]);
  for (const id of Object.keys(data.operators)) {
    const rows = training[id];
    assert.equal(rows.nodes.length, data.operators[id].nodes.length);
    for (const kind of ['basic', 'battle', 'combo', 'ultimate']) {
      assert.equal(rows[kind].length, 11);
      assert.deepEqual(rows[kind].slice(-3).map(i => recipes[i].item_char_skill_crown), [1, 2, 3]);
    }
    for (const index of Object.values(rows).flat()) assert.ok(recipes[index]);
  }
  for (const id of Object.keys(data.weapons)) {
    assert.equal(weaponLevels.length + 1, data.weapons[id].atk.length);
    assert.deepEqual(Object.keys(tuning[id]), ['20', '40', '60', '80']);
    for (const index of Object.values(tuning[id])) assert.ok(recipes[index]);
  }
  for (const recipe of recipes) for (const [id, amount] of Object.entries(recipe)) {
    assert.ok(data.materials[id].name && data.materials[id].image);
    assert.ok(Number.isSafeInteger(amount) && amount > 0);
  }
  assert.equal(data.materials[expItemId].name, 'Arms INSP Set');
  assert.deepEqual([itemExp, refundUnit], [10000, 200]);
  assert.deepEqual(weaponLevels.reduce(([e, g], [exp, gold]) => [e + exp, g + gold], [0, 0]), [2524080, 341390]);
});

test('Dijiang ranks keep their English labels, gates, cost sequence and shared sprites', () => {
  const { baseSkills, recipes } = data.upgrades;
  const icons = new Set();
  const absent = Object.keys(data.operators).filter(id => !baseSkills[id]);
  assert.deepEqual(absent.sort(), ['chr_0002_endminm', 'chr_0003_endminf']);
  for (const [id, skills] of Object.entries(baseSkills)) {
    assert.ok(data.operators[id]);
    for (const key of ['base1', 'base2']) {
      const skill = skills[key];
      assert.ok(skill.name);
      assert.match(skill.ranks.join(''), /^(αβ|βγ)$/);
      assert.match(skill.image, /^\/endfield\/base-skill\/facskill_spaceship_[a-z_]+\.webp$/);
      icons.add(skill.image);
      assert.deepEqual(skill.promotions, key === 'base1' ? [1, 3] : [2, 4]);
      assert.deepEqual(skill.recipes.map(i => recipes[i].item_gold), key === 'base1' ? [1600, 8000] : [3000, 20000]);
    }
  }
  assert.ok(icons.size >= 10);
  assert.equal(baseSkills.chr_0040_sweetpie.base1.name, 'Truly Wild Smithing');
  assert.equal(baseSkills.chr_0040_sweetpie.base2.name, 'Honey Waffle Break');
});

test('combat talent names, ranks and promotion gates match the full operator archive', () => {
  const { talents, recipes } = data.upgrades;
  const icons = new Set();
  for (const id of Object.keys(data.operators)) {
    const rows = read('data/endfield-operators/' + id + '.json').talents;
    const tracks = [talents[id].talent1, talents[id].talent2];
    assert.deepEqual(tracks.flatMap(t => t.ranks.map((r, i) => ({
      name: t.name, level: Number(r), unlock: t.promotions[i] ? 'Promotion ' + t.promotions[i] : '',
    }))), rows.map(({ name, level, unlock }) => ({ name, level, unlock })), id);
    for (const track of tracks) {
      assert.match(track.image, /^\/endfield\/talent\/icon_talent_[a-z0-9_]+\.webp$/);
      icons.add(track.image);
      assert.equal(track.min, track.promotions[0] === 0 ? 1 : 0);
      assert.equal(track.recipes.length, track.ranks.length - track.min);
      assert.ok(track.recipes.every(index => recipes[index].item_gold > 0));
    }
  }
  assert.deepEqual(talents.chr_0002_endminm, talents.chr_0003_endminf);
  assert.ok(icons.size >= 72);
});
