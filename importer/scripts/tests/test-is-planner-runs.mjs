import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { convertBuff } from '../sync/is-planner-runs.mjs';

const data = path => JSON.parse(readFileSync(new URL('../../../source/data/' + path, import.meta.url)));
const run = n => data('is-planner/runs-' + n + '.json');
const control = (season, id) => run(season).mechanics.find(row => row.id === id).options;

test('linked Emergency Ops include both Revenge of the Toys variants without separate artwork', () => {
  const stages = season => data('is-planner/stages-' + season + '.json').stages;
  const counts = [2, 3, 4, 5, 6].map(season =>
    stages(season).flatMap(stage => stage.variants).filter(variant => variant.emergency).length);
  assert.deepEqual(counts, [36, 37, 36, 124, 91]);
  const { variants } = stages(5).find(stage => stage.id === 'ro4_t_8');
  assert.equal(variants.length, 2);
  for (const variant of variants) {
    assert.equal(variant.emergency, 'All enemies gain greatly increased HP');
    const hp = variant.enemies.find(enemy => enemy.name === 'Fatty').base.hp;
    assert.equal(hp, 80000);
    const rule = variant.runes.find(rune => rune.mode === 'emergency' && rune.type === 'mul');
    assert.equal(hp * rule.values.hp, 144000);
  }
});

test('weight includes stage rules, defaults and only unconditional changes', () => {
  const artifact = (n, name) => run(n).artifacts.find(a => a.name === name);
  const weight = item => item.effects.find(e => e.key === 'enemy_weight_add')?.blackboard[0].value;
  for (const season of [2, 3]) assert.equal(weight(artifact(season, "Angelina's Inspiration")), -1);
  for (const season of [5, 6]) assert.equal(weight(artifact(season, 'Gravity Defying Machine')), -2);
  const totem = artifact(4, 'Cloud-Moving Totem');
  assert.ok(totem.partial);
  assert.equal(weight(totem), undefined);
  for (const name of ['Lone Aegis', "Fate's Decree"]) {
    const coin = control(6, 'tongbao').find(row => row.name === name);
    assert.equal(weight(coin), -1);
    assert.ok(coin.partial);
  }
  const { stages } = data('is-planner/stages-6.json');
  const { variants } = stages.find(stage => stage.name === 'Muted Past');
  assert.equal(variants.length, 3);
  for (const variant of variants) {
    assert.ok(variant.runes.some(r => r.mode === 'emergency' && r.type === 'add' && r.values.weight === 1));
  }
  const enemies = stages.flatMap(s => s.variants.flatMap(v => v.enemies));
  assert.equal(enemies.find(e => e.name === 'Professional Performer').base.weight, 1);
  assert.equal(enemies.find(e => e.id === 'enemy_1124_spbow_2').base.weight, 0);
});

test('enemy collectible effects preserve tags, damage types and coin scopes', () => {
  const artifacts = run(5).artifacts;
  const first = name => artifacts.find(a => a.name === name).effects[0];
  const tags = first('Halo').selector.enemyIdFilter;
  assert.ok(tags.includes('enemy_1010_demon') && tags.includes('enemy_1010_demon_a'));
  assert.ok(!tags.includes('enemy_1017_defdrn'));
  assert.equal(first('Halo').blackboard[0].value, -0.3);
  assert.equal(first('Rusted Razor').blackboard[0].valueStr, 'enemy_damage_scale[phy]');
  assert.equal(first('Rusted Razor').blackboard[1].value, 0.15);
  assert.equal(first("Disaster's Origin").blackboard[0].valueStr, 'enemy_damage_scale[mag]');
  assert.ok(artifacts.find(a => a.name === "Disaster's Origin").partial);
  assert.ok(!artifacts.find(a => a.name === "'Civilight Eterna'")?.effects);
  const coin = name => control(6, 'tongbao').find(row => row.name === name);
  const risk = coin('Risk-Northern Sting');
  assert.deepEqual(risk.effects.flatMap(e => e.selector.enemyRanks), ['ELITE', 'BOSS']);
  assert.equal(risk.dreadfulOrRemnant[0].blackboard[0].value, 1.2);
  assert.equal(coin('Nanwu Glory').effects[0].blackboard[0].value, 1.2);
});

test('IS timed routes use form-specific enemy swaps and enabled groups from the roster', () => {
  const stages = season => data('is-planner/stages-' + season + '.json').stages;
  const phantom = stages(2);
  for (const [stage, from, to] of [
    ['Gun Salute', 'enemy_1024_mortar', 'enemy_1024_mortar_2'],
    ['Accident', 'enemy_1013_airdrp', 'enemy_1109_uabone'],
  ]) {
    const variant = phantom.find(row => row.name === stage).variants[0];
    assert.deepEqual(variant.replacements, { emergency: { [from]: to } });
    assert.ok(variant.enemies.some(row => row.id === from && row.form === 'normal'));
    assert.ok(variant.enemies.some(row => row.id === to && row.form === 'emergency'));
  }
  const variants = stages(6).find(row => row.name === 'Whack-A-Mus').variants;
  for (const { enabledGroups } of variants) {
    assert.deepEqual(enabledGroups.normal, ['copper_d']);
    assert.deepEqual(enabledGroups.emergency, ['copper_d', 'fstar']);
  }
});

test('Global seasons have distinct selectable entries, complete artwork and reviewed ending steps', () => {
  const files = new Set(data('assets/public-asset-index.json').files);
  for (const season of [2, 3, 4, 5, 6]) {
    const record = run(season);
    assert.equal(record.season, season);
    assert.ok(record.artifacts.length > 200);
    for (const item of [...record.squads, ...record.artifacts]) {
      assert.ok(item.icon && files.has(item.icon.slice(1)), item.id);
    }
    for (const items of [record.squads, record.artifacts, ...record.mechanics.map(row => row.options)]) {
      assert.equal(new Set(items.map(row => row.id)).size, items.length);
      assert.equal(new Set(items.map(row => row.name)).size, items.length);
      for (const row of items) assert.ok(row.name && row.description, row.id);
    }
    assert.equal(record.endings.length, season < 4 ? 4 : 5);
    for (const ending of record.endings) {
      assert.ok(ending.name && ending.steps.length && ending.steps.every(Boolean), ending.id);
      assert.match(ending.source, /^https:\/\/arknights\.wiki\.gg\/wiki\//);
    }
  }
});

test('sheet rules preserve profession and rank selectors and ignore unsupported conditions', () => {
  const select = (key, valueStr) => ({ key: 'selector.' + key, valueStr });
  const blackboard = [{ key: 'atk', value: 0.15 }];
  const ally = selector => convertBuff({ key: 'char_attribute_mul', blackboard: [...blackboard, selector] });
  assert.equal(ally(select('profession', 'medic|caster')).selector.professionMask, 40);
  assert.equal(ally(select('profession', 'unknown')), null);
  assert.equal(ally(select('buildable', 'melee')).selector.deploymentType, 'melee');
  assert.equal(ally(select('buildable', 'ranged')).selector.deploymentType, 'ranged');
  assert.equal(ally(select('buildable', 'unknown')), null);
  assert.equal(ally(select('buildable_type', 'melee')), null);
  assert.equal(ally({ key: 'duration', value: 10 }), null);
  assert.equal(convertBuff({ key: 'char_attribute_add', blackboard: [{ key: 'atk', value: 0 }] }), null);
  const enemy = value => convertBuff({ key: 'global_buff_normal', blackboard: [
    { key: 'key', valueStr: 'enemy_atk_down' }, select('enemy_level_type', 'ELITE'), { key: 'atk', value },
  ] });
  assert.deepEqual(enemy(1.2).selector.enemyRanks, ['ELITE']);
  assert.equal(enemy(1.2).key, 'enemy_attribute_mul');
  assert.equal(enemy(-0.3).key, 'enemy_attribute_additive_mul');
});

test('season effects keep their dependencies and unresolved rules', () => {
  const item = (season, id, name) => control(season, id).find(x => x.name === name);
  const survival = item(2, 'hallucination', 'Survivalist');
  assert.deepEqual(survival.effects[2].selector.enemyRanks, ['NORMAL', 'ELITE']);
  assert.ok(survival.partial);
  assert.equal(control(3, 'light').length, 4);
  assert.equal(item(4, 'collapse', 'Complete Cecity').exclusive, item(4, 'collapse', 'Partial Cecity').exclusive);
  assert.equal(item(5, 'toil', 'Mind Fractured · Heavy').minDifficulty, 11);
  assert.equal(item(6, 'hours', 'Ssu-Nung · Clear').minDifficulty, 6);
  assert.equal(item(6, 'tongbao', 'Bal-Wood to Fire').effects[0].blackboard[0].value, -0.3);
  assert.equal(item(6, 'tongbao', 'Risk-West Stones').dreadfulOrRemnant.length, 4);
  assert.ok(!item(6, 'tongbao', 'Bal-Cold').effects, 'tile buffs must never affect the whole squad');
  assert.equal(run(6).artifacts.find(x => x.name === 'Golden Chalice').aspdPerFiveIngots, 7);
});

test('the planner topic list and separate historical IS1 archive cover all stage and run records', async () => {
  const { readdirSync } = await import('node:fs');
  const { themes } = data('is-planner/themes.json');
  const files = new Set(data('assets/public-asset-index.json').files);
  const ids = themes.map(theme => theme.id);
  assert.deepEqual(ids, [...ids].sort((a, b) => a - b), 'themes are in order');
  assert.equal(new Set(ids).size, ids.length, 'one entry per theme');
  const folder = new URL('../../../source/data/is-planner/', import.meta.url);
  const seasons = readdirSync(folder).map(name => /^stages-(\d+)\.json$/.exec(name)?.[1]).filter(Boolean).map(Number).sort((a, b) => a - b);
  // Fungimist predates permanent topics and has a separate historical entry.
  const archived = data('is-planner/theme-1.json');
  assert.equal(archived.id, 1);
  assert.equal(data('is-planner/stages-1.json').season, archived.id);
  assert.equal(run(1).season, archived.id);
  assert.ok(files.has(archived.art.slice(1)));
  assert.deepEqual([archived.id, ...ids], seasons, 'add a theme entry with each new stages file, and records with each new entry');
  for (const theme of themes) {
    assert.equal(data(`is-planner/stages-${theme.id}.json`).season, theme.id);
    assert.equal(run(theme.id).season, theme.id);
    const topic = 'rogue_' + (theme.id - 1);
    const base = '/content-art/integrated-strategies/topics/' + topic;
    const entry = base + '_update/entrykeyvisuals/rogue_kv_default/';
    const expected = {
      2: ['rg1_mode_bg1', 'rg1_mode_bg2'].map(name => base + '/modecommon/bg/' + name + '.webp'),
      3: ['rg2_home_bg1', 'rg2_home_bg2', 'rg2_home_role'].map(name => entry + name + '.webp'),
      4: [entry + 'rl3_home_kv_1_2.webp'],
    }[theme.id] ?? [entry + 'bg.webp'];
    assert.deepEqual([theme.art, theme.rightArt, theme.foreground].filter(Boolean), expected);
    for (const path of expected) assert.ok(files.has(path.slice(1)), path);
    assert.match(theme.focus, /^\d{1,3}%$/);
    assert.ok(theme.name.trim() && theme.short.trim());
  }
});

test('IS7 floors, difficulties and endings follow the active client’s expansion roster', () => {
  const theme = data('is-planner/themes.json').themes.find(row => row.id === 7);
  assert.ok(theme, 'IS7 remains available through Global promotion');
  const book = data('is-planner/stages-7.json');
  const [confluence, blind] = book.lateFloors;
  assert.equal(confluence, theme.cnOnly ? 'Source Confluence' : 'Bestia Aristócrata');
  assert.ok(blind && blind !== confluence);
  // lateFloors lists both known names even when the client only has the
  // original three endings. Check the independent node catalogue for boss 7.
  const expanded = Object.hasOwn(data('is-nodes.json'), 'isw-df_level_obt_roguelike_ro6_level_rogue6_b-7');
  if (theme.cnOnly) assert.ok(expanded, 'the CN fallback includes the fourth ending');
  for (const floor of ['1', '2', '3', '4', '5', 'Encounter', 'Face-Off', 'Hunt', confluence]) assert.ok(book.floors.includes(floor), floor);
  assert.equal(book.floors.includes(blind), expanded);
  assert.ok(!book.floors.includes('6'), 'IS7 has five regular floors');
  assert.deepEqual(book.difficulties.map(row => row.hpPerFloor), [0, 0, 0, 0, 0, 1, 2, 3, 5, 6, 7, 8, 10, 12, 16, 20, ...(expanded ? [25] : [])]);
  assert.deepEqual(book.difficulties.slice(0, 4).map(row => [row.hpScale, row.atkScale]), [[0.6, 0.7], [0.8, 0.8], [undefined, undefined], [0.9, 0.9]]);
  const bosses = Object.fromEntries(book.stages.filter(stage => stage.kind === 'Dreadful Foe').map(stage => [stage.id, stage.floors[0]]));
  assert.equal(bosses.ro6_b_6, confluence);
  assert.equal(bosses.ro6_b_7, expanded ? blind : undefined);
  const enemies = book.stages.flatMap(stage => stage.variants).flatMap(variant => variant.enemies);
  assert.ok(enemies.every(enemy => Number.isFinite(enemy.base.hp)), 'every IS7 enemy has stats');
  // Every layout has a stage record from the active client (stage-pipeline/lib/levelfiles.mjs, cnTopicLevels),
  // so a map, playback and a Stage details page, under the slug the planner links to.
  for (const season of [2, 3, 4, 5, 6, 7]) {
    for (const variant of data(`is-planner/stages-${season}.json`).stages.flatMap(stage => stage.variants)) {
      assert.ok(!variant.noRecord, `${variant.slug} has a stage record`);
      assert.ok(existsSync(new URL(`../../../source/data/stages/${variant.slug}.json`, import.meta.url)), `${variant.slug} has a stage record`);
    }
  }
  const record = data('stages/isw-no_level_obt_roguelike_ro6_level_rogue6_1-1.json');
  if (theme.cnOnly) assert.deepEqual([record.name, record.content.label, record.content.name], ['猎犬病原', 'IS7', '沉沦者的黑流树海']);
  else assert.deepEqual([record.name, record.content.label, record.content.name], ['Hound Disorder Pathogenesis', 'IS7', 'The Black Flow of the Drowning Seekers']);
  assert.ok(!record.description.includes('\\n'), 'the CN table\'s written line breaks are newlines');
  // Enemies only CN has get records too, which the planner links to.
  if (theme.cnOnly) assert.ok(enemies.some(enemy => enemy.slug === 'enemy_2145_cadejo' && enemy.icon), 'CN-only enemies link to their records');
  assert.ok(enemies.some(enemy => enemy.name === 'Originium Slug' || /^[A-Za-z]/.test(enemy.name)), 'enemies Global knows keep their English names');
  const runs = run(7);
  assert.deepEqual(runs.endings.map(row => row.id), ['ro6_ending_1', 'ro6_ending_2', 'ro6_ending_3', ...(expanded ? ['ro6_ending_4'] : [])]);
  assert.ok(runs.endings.every(row => row.source.startsWith('https://prts.wiki/')));
  if (!theme.cnOnly) {
    const files = new Set(data('assets/public-asset-index.json').files);
    for (const ending of runs.endings) {
      assert.ok(files.has(ending.art.slice(1)));
      assert.equal(ending.stepKeys.length, ending.steps.length);
      assert.equal(ending.stepItems.length, ending.steps.length);
      for (const item of ending.stepItems.flat()) {
        assert.ok(item.how && runs.artifacts.some(row => row.id === item.id), item.id);
        for (const field of ['name', 'icon', 'description']) assert.ok(!(field in item), field);
      }
      assert.doesNotMatch(ending.steps.join(' '), /[【】\p{Script=Han}]/u);
    }
    const [first, second, third] = runs.endings;
    assert.equal(first.stepItems[0][0].kind, 'avoid');
    assert.deepEqual(second.stepItems[3], first.stepItems[0]);
    assert.equal(third.stepItems[1][0].id, first.stepItems[0][0].id);
    assert.equal(third.stepItems[1][0].kind, undefined);
    assert.deepEqual(second.stepItems[1].map(item => item.id), ['rogue_6_relic_final_1', 'rogue_6_relic_final_2']);
    assert.deepEqual(third.stepItems[2].map(item => item.kind), ['optional', 'optional', 'optional']);
    const linked = new Set(runs.endings.flatMap(row => row.stepItems.flat().map(item => item.id)));
    for (let n = 1; n <= (expanded ? 8 : 6); n++) assert.ok(linked.has('rogue_6_relic_final_' + n));
    assert.match(first.steps[0], /Pulsating Beacon/);
    assert.match(second.steps[1], /Terrain Model α.*I work for Maylander.*Terrain Model β/);
    assert.match(second.steps[2], /Peeking in the Box.*Prophecy.*Protect the evidence, seize those machines!/);
    assert.match(third.steps[1], /Scout.*Uncharted Tree.*Try looking into the tree's origin/);
    assert.ok(third.steps.at(-1).includes(confluence));
    if (expanded) assert.ok(runs.endings[3].steps.at(-1).includes(blind));
  }
  assert.ok(runs.artifacts.every(row => row.icon), 'every IS7 relic has its picture');
  assert.equal(runs.mechanics.find(row => row.id === 'development').name, 'Game of Life');
});

test('IS7 refresh resolves client labels while keeping original checklist keys and gating expansion steps', async () => {
  const { endingGuide } = await import('../sync/is-planner-endings.mjs');
  const details = {
    endings: { ro6_ending_1: { id: 'ro6_ending_1', name: 'First' } },
    items: { rogue_6_relic_final_3: { name: 'Signal' }, rogue_6_relic_final_8: { name: 'Pact', id: 'rogue_6_relic_final_8', type: 'RELIC' } },
    stages: { ro6_b_4: { name: 'First battle' } },
  };
  const [original] = endingGuide(7, details, { cnOnly: true });
  assert.match(original.steps[0], /怦然信标/);
  const [base] = endingGuide(7, details);
  assert.deepEqual(base.stepKeys, original.steps);
  assert.match(base.steps[0], /Signal/);
  assert.doesNotMatch(base.steps[0], /Pact/);
  assert.match(base.steps[1], /First battle/);
  details.endings.ro6_ending_4 = { id: 'ro6_ending_4', name: 'Fourth' };
  details.zones = { zone_7: { name: 'New floor' } };
  details.items.rogue_6_relic_final_3.name = 'Renamed';
  const [updated, fourth] = endingGuide(7, details);
  assert.deepEqual(updated.stepKeys, original.steps);
  assert.match(updated.steps[0], /Renamed or Pact/);
  assert.deepEqual(base.stepItems[0], []);
  assert.equal(updated.stepItems[0][0].kind, 'avoid');
  assert.equal(fourth.stepItems[2][0].id, 'rogue_6_relic_final_8');
  assert.match(fourth.steps.at(-1), /New floor/);
  assert.doesNotMatch(fourth.steps.join(' '), /undefined|null/);
});

test('new endings use only published art and never inherit unrelated route advice', async () => {
  const { endingGuide } = await import('../sync/is-planner-endings.mjs');
  const details = { endings: { new: { id: 'new', name: 'New', bgId: 'pic_rogue_7_1' } } };
  const path = 'content-art/integrated-strategies/cg/pic_rogue_7_1.webp';
  assert.equal(endingGuide(8, details, { files: new Set() })[0].art, undefined);
  const [ending] = endingGuide(8, details, { files: new Set([path]) });
  assert.equal(ending.art, '/' + path);
  assert.deepEqual(ending.steps, []);
});

test('the same IS topic promotes on Global opening day while a new CN topic stays separate', async () => {
  const { selectThemes } = await import('../sync/is-planner-themes.mjs');
  const { endingGuide } = await import('../sync/is-planner-endings.mjs');
  const art = n => `content-art/integrated-strategies/topics/rogue_${n}_update/entrykeyvisuals/rogue_kv_default/bg.webp`;
  const ending = 'content-art/integrated-strategies/cg/pic_rogue_7_32.webp';
  const images = new Set([art(6), art(7)]);
  const previous = [{ id: 7, art: '/' + art(6), name: 'Reviewed', short: 'Review', cnOnly: true, focus: '72%' }];
  const en = { topics: { rogue_6: { name: 'Global', startTime: 100 } }, details: { rogue_6: {} } };
  const cn = { topics: { rogue_6: { name: '原文' }, rogue_7: { name: '新主题' } }, details: { rogue_6: {}, rogue_7: {} } };
  const before = selectThemes(en, cn, previous, images, 99);
  assert.deepEqual(before[0], previous[0]);
  const after = selectThemes(en, cn, before, images, 100);
  assert.deepEqual(after[0], { id: 7, name: 'Global', short: 'Global', focus: '72%', art: previous[0].art });
  const lag = selectThemes(en, cn, previous, new Set([art(6), ending]), 100);
  assert.deepEqual(lag, [after[0]], 'an unreleased new image must not delay a different promotion');
  assert.throws(() => selectThemes(en, cn, after, new Set([art(6), ending]), 100), /Lost published planner artwork/);
  assert.equal(after[1].cnOnly, true);
  assert.equal(after[1].art, '/' + art(7));
  assert.throws(() => selectThemes({ topics: {}, details: {} }, cn, after, images, 101), /Missing published Global/);
  assert.deepEqual(endingGuide(8, { endings: { new: { id: 'new', name: 'New' } } })[0].steps, []);
});
