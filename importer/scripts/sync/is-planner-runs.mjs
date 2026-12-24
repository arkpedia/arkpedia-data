// From arkpedia-data: node importer/scripts/sync/is-planner-runs.mjs [path-to-pinned-roguelike_topic_table.json]
// Run is-planner-stages.py first for stage-specific enemy tags.
// Deliberately reviewed alongside route notes. Never consume a floating upstream branch.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { rawUrl } from '../content/pin-upstream.mjs';
import { selectThemes } from './is-planner-themes.mjs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { endingGuide } from './is-planner-endings.mjs';

const source = new URL('../../../source/data/', import.meta.url);
const values = Object.values;
const professions = { warrior: 1, sniper: 2, tank: 4, medic: 8, support: 16, caster: 32, special: 64, pioneer: 512 };
const art = 'content-art/integrated-strategies/';
const clean = text => (text ?? '').replace(/<\/?color[^>]*>|<@[^>]*>|<\/>/g, '').trim();
const effect = (key, stats, selector = {}) => ({
  key, selector, blackboard: Object.entries(stats).map(([key, value]) => ({ key, value })),
});
const friendly = stats => effect('char_attribute_additive_mul', stats);
const flat = stats => effect('char_attribute_add', stats);
const enemy = (stats, selector) => effect('enemy_attribute_additive_mul', stats, selector);
const nonboss = { enemyRanks: ['NORMAL', 'ELITE'] };
const stats = new Set(['block_cnt', 'max_hp', 'atk', 'def', 'cost', 'magic_resistance', 'attack_speed', 'move_speed',
  'respawn_time', 'mass_level', 'damage_scale']);
const scopes = new Set(['selector.buildable', 'selector.profession', 'selector.enemy', 'selector.enemy_exclude',
  'selector.boss_option', 'selector.enemy_level_type']);

// The rule must be entirely understood, including every selector. In particular,
// buildable type (melee/ranged) isn't the tile the player clicked. Don't apply it globally.
export function convertBuff({ key, blackboard }, races) {
  const fields = Object.fromEntries(values(blackboard ?? {}).map(x => [x.key, x.valueStr ?? x.value]));
  const selector = {};
  const attributes = {};
  for (const [id, value] of Object.entries(fields)) {
    if (stats.has(id) && Number.isFinite(value)) attributes[id] = value;
    else if (id === 'selector.tag' && value === 'sarkaz' && races?.Sarkaz && key === 'global_buff_normal'
        && !('selector.enemy' in fields)) selector.enemyIdFilter = races.Sarkaz.enemyIdFilter;
    else if (id !== 'key' && !scopes.has(id)) return null;
  }
  if (!values(attributes).some(value => value !== 0)) return null;
  if ('selector.buildable' in fields) {
    const type = fields['selector.buildable'];
    if (!key.startsWith('char_') || !['melee', 'ranged'].includes(type)) return null;
    selector.deploymentType = type;
  }
  if (fields['selector.profession']) {
    const selected = fields['selector.profession'].split('|');
    if (!selected.every(id => Object.hasOwn(professions, id))) return null;
    selector.professionMask = selected.reduce((mask, id) => mask | professions[id], 0);
  }
  if (fields['selector.enemy']) selector.enemyIdFilter = fields['selector.enemy'].split('|');
  if (fields['selector.enemy_exclude']) selector.enemyIdExcludeFilter = fields['selector.enemy_exclude'].split('|');
  if (fields['selector.enemy_level_type']) selector.enemyRanks = fields['selector.enemy_level_type'].split('|');
  if (fields['selector.boss_option']) {
    if (fields['selector.boss_option'] !== 'boss') return null;
    selector.enemyRanks = ['BOSS'];
  }
  if ('mass_level' in attributes) {
    const flatWeight = key === 'enemy_attribute_add' || (key === 'global_buff_normal' && fields.key === 'enemy_lighter');
    return flatWeight && Object.keys(attributes).length === 1
      ? effect('enemy_weight_add', { value: attributes.mass_level }, selector) : null;
  }
  if ('damage_scale' in attributes) {
    // Stack-base-one effects encode 1.15 for +15%. CCB expects the signed delta.
    if (key !== 'global_buff_stack_base_one' || Object.keys(attributes).length !== 1 ||
        !['enemy_damage_scale[phy]', 'enemy_damage_scale[mag]'].includes(fields.key)) return null;
    return { key: 'env_gbuff', selector, blackboard: [{ key: 'key', valueStr: fields.key },
      { key: 'damage_scale', value: Number((attributes.damage_scale - 1).toFixed(6)) }] };
  }
  if ('block_cnt' in attributes) {
    return key === 'char_attribute_add' && Object.keys(attributes).length === 1
      ? effect('char_blockcnt_add', { value: attributes.block_cnt }, selector) : null;
  }
  if (/^(char|enemy)_attribute_(add|mul)$/.test(key)) {
    // IS char_attribute_mul uses deltas (+15% is 0.15), unlike CCB's *_mul.
    return effect(key.replace('_mul', '_additive_mul'), attributes, selector);
  }
  if (key !== 'global_buff_normal') return null;
  const attribute = fields.key?.match(/^enemy_(atk|def|max_hp|move_speed|attack_speed)_down$/)?.[1];
  const value = attributes[attribute];
  if (!Number.isFinite(value) || Object.keys(attributes).length !== 1) return null;
  if (attribute === 'attack_speed') return effect('enemy_attribute_add', attributes, selector);
  // Debuffs carry a signed fraction. Curse collectibles instead supply the full multiplier.
  return value >= 1 ? effect('enemy_attribute_mul', attributes, selector) : enemy(attributes, selector);
}

// Base Tongbao only. A selectable coin is one actually tossed for this operation.
// Strip TAKE_OUT after checking the trigger. Leave streaks, tile and target conditions intact.
function tossed(row, details) {
  const id = row.id.slice('rogue_5_copper_buff_'.length, -2);
  const direction = row.name === 'Catching Wind' ? ' · ' + row.usage.split(' ').at(-1) : '';
  const coin = { id: row.id, name: row.name + direction, description: clean(row.usage) };
  const supported = ['B_02', 'B_03', 'B_04', 'B_05', 'B_10', 'F_15', 'F_16', 'F_17', 'F_19', 'F_26',
    'F_31', 'F_32', 'P_02', 'R_09', 'E_07', 'E_17', 'E_26', 'E_29', 'E_30'];
  if (!supported.includes(id)) return coin;
  const buffs = values(details.relics[row.id].buffs);
  const effects = [], special = [];
  for (const buff of buffs) {
    const fields = values(buff.blackboard);
    // Lone Aegis and Fate's Decree declare the weight change on the tossed
    // buff itself. Only the separate skill push/pull rule carries TAKE_OUT.
    const weight = ['E_29', 'E_30'].includes(id) && fields.some(x => x.key === 'key' && x.valueStr === 'enemy_lighter');
    if (!weight && !fields.some(x => x.key === 'trig_type' && x.valueStr === 'TAKE_OUT')) continue;
    // Risk coins use identical bonus runes for Dreadful Foe and both Remnant combat types.
    const bonus = fields.some(x => x.key === 'validator.roguelike_event_type' && x.valueStr === 'BATTLE_BOSS');
    const remaining = fields.filter(x => x.key !== 'trig_type' && !(bonus && x.key === 'validator.roguelike_event_type'));
    const converted = convertBuff({ key: buff.key, blackboard: remaining });
    if (converted) (bonus ? special : effects).push(converted);
  }
  if (effects.length) coin.effects = effects;
  if (special.length) coin.dreadfulOrRemnant = special;
  if (id === 'F_26') coin.remnant = [flat({ attack_speed: 80 })];
  if (['B_10', 'F_17', 'F_19', 'P_02', 'R_09', 'E_07', 'E_26', 'E_29', 'E_30'].includes(id)) coin.partial = true;
  return coin;
}

const unique = rows => [...new Map(rows.map(row => [row.name + '|' + row.description, row])).values()];

// Use the same Global enemy IDs the stage adapter checks. Names are unreliable
// for this (e.g. most Apparitions never mention their type in their title).
function raceSelectors() {
  const ids = { Collapsal: new Set(), Apparition: new Set() };
  const folder = new URL('enemies/', source);
  for (const file of fs.readdirSync(folder).filter(name => name.endsWith('.json'))) {
    const rows = JSON.parse(fs.readFileSync(new URL(encodeURIComponent(file), folder))).enemies;
    for (const row of rows ?? []) if (Object.hasOwn(ids, row.race) && row.id) ids[row.race].add(row.id);
  }
  const book = JSON.parse(fs.readFileSync(new URL('is-planner/stages-5.json', source)));
  ids.Sarkaz = new Set(book.enemyTagIds.sarkaz);
  return Object.fromEntries(Object.entries(ids).map(([race, list]) => {
    if (!list.size) throw new Error('Missing enemy records for ' + race);
    return [race, { enemyIdFilter: [...list].sort() }];
  }));
}

function mechanics(season, details, modules, development, item, races) {
  const controls = [];
  const add = (id, name, description, options, multiple = false) =>
    controls.push({ id, name, description, options, ...(multiple && { multiple }) });
  const ofType = type => values(details.items).filter(row => row.type === type);
  const option = (id, name, description, effects) => ({ id, name, description, ...(effects && { effects }) });
  const variations = () => values(details.variationData).map(row => option(row.id, row.outerName, row.functionDesc));
  if (season === 2) {
    // Plays are single-use cards. Apply only the card the reader activates for this operation.
    const plays = ofType('CAPSULE').map(row => item(row));
    const battle = {
      rogue_1_capsule_6: friendly({ atk: 0.15, max_hp: 0.15 }),
      rogue_1_capsule_19: friendly({ atk: 0.3, max_hp: -0.3 }),
    };
    for (const play of plays) if (battle[play.id]) play.effects = [battle[play.id]];
    add('play', 'Play', 'Choose the card triggering at this node. Unused Plays expire on leaving the floor.', plays);
    // EN descriptions omit magnitudes. https://arknights.wiki.gg/wiki/Hallucination
    const floors = variations();
    for (const row of floors) {
      if (row.name === 'Imagined') row.effects = [enemy({ max_hp: 0.1, atk: 0.1, def: 0.1 })];
      if (row.name === 'Survivalist') {
        row.effects = [friendly({ atk: 0.5 }), flat({ attack_speed: 50 }), enemy({ atk: 1.5 }, nonboss),
          effect('enemy_attribute_add', { attack_speed: 50 }, nonboss)];
        row.partial = true;
      }
      if (row.name === 'Anxious') {
        row.effects = [enemy({ move_speed: 2 })];
        row.partial = true;
      }
    }
    add('hallucination', 'Hallucination', 'Applies to the current floor.', floors);
  }
  if (season === 3) {
    const light = modules.sanCheck.sanRanges.map((row, index, ranges) => {
      const min = (ranges[index + 1]?.sanMax ?? -1) + 1;
      const range = min === row.sanMax ? String(min) : min + '–' + row.sanMax;
      // Standard rolls, before collectible overrides. https://arknights.wiki.gg/wiki/Light
      const outcomes = {
        100: 'No Rejection. A roll of 6–12 grants Enlightenment.',
        99: 'A roll of 1–3 causes one Rejection.',
        49: 'A roll of 1–5 causes one Rejection. Hidden branches are accessible.',
        0: 'A roll of 1–5 causes two Rejections, 6–12 causes one. Hidden branches are accessible.',
      };
      return option(row.diceGroupId, row.description.match(/<(.+?)>/)[1] + ' · ' + range, outcomes[row.sanMax]);
    });
    add('light', 'Light', 'Use current Light after losses and difficulty penalties. A low roll can cause Rejection.', light);
    const echoes = variations();
    for (const row of echoes) {
      if (row.name === 'Predation') row.effects = [flat({ attack_speed: 50 }), effect('enemy_attribute_add', { attack_speed: 50 }, nonboss)];
      if (row.name === 'Proliferation') row.effects = [effect('enemy_attribute_add', { magic_resistance: 15 })];
      if (row.name === 'One Among Many') row.effects = [enemy({ def: 0.5 })];
      if (row.effects) row.partial = true;
    }
    add('echo', 'Call of We Many', 'Choose the effect active on this floor.', echoes);
    add('rejection', 'Rejections', 'Reference for affected operators only. Rejections never apply to the entire squad.', unique(values(details.charBuffData)
      .filter(row => row.buffType === 'MUTATION').map(row => option(row.id, row.outerName, row.functionDesc))), true);
  }
  if (season === 4) {
    const collapse = {
      rogue_3_chaos_3: [enemy({ max_hp: 0.15, move_speed: 0.15 }, races.Collapsal)],
      rogue_3_chaos_3_a: [enemy({ max_hp: 0.2, move_speed: 0.2 }, races.Collapsal),
        effect('enemy_attribute_add', { attack_speed: 20 }, races.Collapsal)],
      rogue_3_chaos_9_a: [enemy({ max_hp: 0.1 })],
      rogue_3_chaos_10_a: [flat({ cost: 1 })],
    };
    add('collapse', 'Collapsal Paradigms', 'Select the current stage of each paradigm after intensification or purification.',
      values(modules.chaos.chaosDatas).map(row => ({
        ...option(row.chaosId, row.name, row.functionDesc), exclusive: row.prevChaosId ?? row.chaosId,
        ...(collapse[row.chaosId] && { effects: collapse[row.chaosId] }),
        ...(['rogue_3_chaos_9_a', 'rogue_3_chaos_10_a'].includes(row.chaosId) && { partial: true }),
      })), true);
    add('foldartal', 'Foldartal effects', 'Apply the declared effects on this node only.', unique(ofType('TOTEM_EFFECT').map(row => item(row))), true);
  }
  if (season === 5) {
    const epochs = values(modules.disaster.disasterData).map(row => {
      const data = option(row.id, row.name + ' · ' + row.levelName, row.functionDesc);
      const level = row.level - 1;
      const bonus = [0.2, 0.3, 0.5][level];
      if (row.type === 'rogue_4_disaster_2') data.effects = [enemy({ atk: [0.2, 0.35, 0.5][level] }, races.Sarkaz)];
      if (row.type === 'rogue_4_disaster_4') data.effects = [flat({ cost: [2, 3, 5][level] })];
      if (row.type === 'rogue_4_disaster_5') data.effects = [enemy({ max_hp: bonus })];
      if (row.type === 'rogue_4_disaster_8') data.effects = [friendly({ max_hp: bonus })];
      if (data.effects) data.partial = true;
      const limits = [{ maxDifficulty: 5 }, { minDifficulty: 6, maxDifficulty: 11 }, { minDifficulty: 12 }];
      return { ...data, ...limits[level], exclusive: row.type };
    });
    add('epochs', 'Epochs', 'Select active Epochs. Expansional starts at Facing Souls 6 and Flourishing at 12.', epochs, true);
    // Global grade 11 changes Standard to Heavy (details.difficulties). Other burden
    // effects are reference-only. https://arknights.wiki.gg/wiki/Inspirer
    const fractured = 'Lose 1 Life on entering a node above 1 Life. The final boss gains additional traits.';
    add('toil', 'Mental Toil', 'Check current load against the Toil Limit shown in the run.', [
      option('lucid', 'Mind Lucid', 'Within the limit.'),
      { ...option('fractured-light', 'Mind Fractured · Light', fractured), maxDifficulty: 4 },
      { ...option('fractured-standard', 'Mind Fractured · Standard', '+2 DP cost. ' + fractured, [flat({ cost: 2 })]),
        partial: true, minDifficulty: 5, maxDifficulty: 10 },
      { ...option('fractured-heavy', 'Mind Fractured · Heavy', '+3 DP cost. ' + fractured, [flat({ cost: 3 })]),
        partial: true, minDifficulty: 11, maxDifficulty: 17 },
      { ...option('fractured-grueling', 'Mind Fractured · Grueling', '−20% ATK and automatic SP recovery. ' + fractured,
        [friendly({ atk: -0.2 })]), partial: true, minDifficulty: 18 },
      option('obstructed', 'Mind Obstructed', 'Reduce Mental Toil before entering another node.'),
    ]);
    const thoughts = { '02': flat({ attack_speed: 35 }), '10': friendly({ max_hp: 0.15 }),
      '11': friendly({ max_hp: 0.3 }), '12': friendly({ atk: 0.1 }), '13': friendly({ atk: 0.2 }),
      '14': friendly({ atk: 0.3, max_hp: 0.5 }), '19': flat({ attack_speed: 15 }),
      '20': friendly({ respawn_time: -0.2 }), '21': flat({ cost: -2 }), '22': flat({ cost: -3 }) };
    add('thought', 'Inspirer', 'Choose the last Inspirer used for the next operation.', values(modules.fragment.fragmentBuffData)
      .filter(row => row.desc).map(row => {
        const buff = thoughts[row.itemId.split('_').at(-1)];
        return option(row.itemId, details.items[row.itemId].name, row.desc, buff && [buff]);
      }));
  }
  if (season === 6) {
    const hours = values(modules.wrath.wrathData).filter(row => /_[a-d]$/.test(row.id)).map(row => {
      const data = option(row.id, row.name + ' · ' + row.levelName, row.functionDesc);
      if (row.group === 'rogue_5_wrath_2' && !row.isPacified) data.effects = [flat({ cost: row.level + 1 })];
      if (row.group === 'rogue_5_wrath_8') {
        const bonus = [0, 0.1, 0.2, 0.3][row.level];
        data.effects = [enemy(row.isPacified ? { atk: -0.05 } : { atk: bonus, max_hp: bonus }, races.Apparition)];
      }
      const limits = [{}, { maxDifficulty: 5 }, { minDifficulty: 6, maxDifficulty: 11 }, { minDifficulty: 12 }];
      return { ...data, ...limits[row.level], exclusive: row.group };
    });
    add('hours', 'Hours of Sui', 'Keep awakened Hours active, including in Remnant Consciousness. Awaken on floor 3, or floors 2, 4 and 6 from Guided Tour 2. Clear starts at 6 and Acute at 12.', hours, true);
    add('tongbao', 'Tongbao', 'Choose only base coins tossed for this battle. Streaks, tile triggers and Coffer effects are shown for reference.',
      ofType('COPPER_BUFF').filter(row => row.id.endsWith('_a')).map(row => tossed(row, details)), true);
    add('candleguests', 'Candleguests', 'Only marked operators benefit from Candleguest effects. The Viewing Gallery records discoveries.',
      [option('under', '0–4', 'Mark at least five operators to take the board in A Game of Weiqi.'),
        option('five', '5+', 'Eligible for the board in A Game of Weiqi. Only Candleguests can enter The Sui Strategist.')]);
  }
  if (development) {
    const keys = { display_bat_max_hp: 'max_hp', display_bat_attack: 'atk', display_bat_def: 'def' };
    const nodes = values(development.developments).flatMap(node => {
      const info = node.buffDisplayInfo?.[0], stat = keys[info?.displayType];
      if (!stat || info.displayForm !== 'PERCENTAGE') return [];
      return [option(node.buffId, node.buffName + ' · #' + node.buffId.split('_').at(-1), node.rawDesc[0],
        [friendly({ [stat]: info.displayNum / 100 })])];
    });
    add('development', { 6: 'Ageless Erudition', 7: 'Game of Life' }[season] ?? 'Historical Reconstruction',
      'Select only permanent stat nodes already unlocked in this theme.', nodes, true);
  }
  return controls;
}

export function buildRuns(table, season, files, races, cnOnly = false) {
  const key = 'rogue_' + (season - 1);
  const details = table.details[key];
  const development = table.customizeData?.[key]?.commonDevelopment;
  const items = values(details.items);
  function item(row) {
    const buffs = values(details.relics?.[row.id]?.buffs ?? {});
    // Plucked Flower packs both block and cost in one rule. CCB represents
    // block separately. Keep every scope on both halves of this rule.
    const rules = buffs.flatMap(buff => {
      if (buff.key !== 'char_attribute_add') return [buff];
      const fields = values(buff.blackboard ?? {});
      if (!fields.some(x => x.key === 'block_cnt') || !fields.some(x => x.key === 'cost')) return [buff];
      return ['block_cnt', 'cost'].map(key => ({ ...buff, blackboard: fields.filter(x => x.key !== key) }));
    });
    const effects = rules.map(rule => convertBuff(rule, races)).filter(Boolean);
    const path = row.type === 'BAND' ? 'topics/' + key + '/init/initreliciconpic/' : 'itempic/';
    const candidates = [row.iconId];
    if (row.type === 'RELIC') candidates.push(row.iconId.replace(/_[abc]$/, ''));
    if (row.type === 'BAND') candidates.push(details.bandRef?.[row.id]?.normalBandId,
      items.find(other => other.type === 'BAND' && other.name === row.name)?.iconId);
    const file = candidates.filter(Boolean).map(id => art + path + id + '.webp').find(path => files.has(path));
    const scaled = buffs.length === 1 && buffs[0].key === 'layer_char_attribute_add'
      ? Object.fromEntries(values(buffs[0].blackboard).map(x => [x.key, x.valueStr ?? x.value])) : {};
    const perFive = scaled.stack_by_res === key + '_gold' && scaled.stack_by_res_cnt === 5
      && Object.keys(scaled).length === 3 && Number.isFinite(scaled.attack_speed);
    return {
      id: row.id, name: row.name, description: clean(row.usage),
      ...(file && { icon: '/' + file }),
      ...(perFive && { aspdPerFiveIngots: scaled.attack_speed }),
      ...(effects.length && { effects }),
      ...(effects.length && /^rogue_4_relic_encounter_[127]$/.test(row.id) && { requiresFloor: 'Fragment' }),
      ...(effects.length && (effects.length < rules.length || /leads expedition/i.test(row.usage)) && { partial: true }),
    };
  }
  const squads = items.filter(row => row.type === 'BAND').map(item);
  const limits = { rogue_4_band_2: 3, rogue_4_band_5: 6, rogue_4_band_7: 9,
    rogue_5_band_2: 3, rogue_5_band_6: 6, rogue_5_band_14: 9 };
  for (const squad of squads) {
    const tier = limits[squad.id];
    if (tier) squad.minDifficulty = tier;
    const level = details.bandRef?.[squad.id]?.bandLevel;
    const base = details.bandRef?.[squad.id]?.normalBandId;
    const variants = squads.filter(row => details.items[row.id].name === details.items[squad.id].name);
    if (variants.length > 1) {
      if (level) squad.name += ' +' + level;
      else if (base && squad.id !== base) squad.name += ' · ' + squad.id.slice(base.length + 1);
      else if (!base) squad.name += ' · ' + (variants.indexOf(squad) + 1);
    }
  }
  return {
    season, squads, artifacts: items.filter(row => row.type === 'RELIC').map(item),
    mechanics: mechanics(season, details, table.modules?.[key], development, item, races),
    endings: endingGuide(season, details, { files, cnOnly }),
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const repository = 'ArknightsAssets/ArknightsGamedata';
  const url = rawUrl(fileURLToPath(new URL('../', source)), repository, 'en/gamedata/excel/roguelike_topic_table.json');
  const ref = new URL(url).pathname.split('/')[3];
  if (!/^[0-9a-f]{40}$/.test(ref)) throw Error('Missing pinned planner source');
  const raw = process.argv[2] ? fs.readFileSync(process.argv[2]) : await fetch(url).then(async response => {
    if (!response.ok) throw new Error(url + ' HTTP ' + response.status);
    return Buffer.from(await response.arrayBuffer());
  });
  const table = JSON.parse(raw);
  const files = new Set(JSON.parse(fs.readFileSync(new URL('assets/public-asset-index.json', source))).files);
  const folder = new URL('is-planner/', source);
  fs.mkdirSync(folder, { recursive: true });
  console.log(fileURLToPath(folder), ref, createHash('sha256').update(raw).digest('hex'));
  const write = (from, season, cnOnly) => {
    const run = buildRuns(from, season, files, races, cnOnly);
    if (!run.artifacts.length || !run.squads.length) throw Error('Incomplete IS run ' + season);
    console.log(season, run.artifacts.length, run.artifacts.filter(row => row.effects).length, run.endings.length);
    fs.writeFileSync(new URL('runs-' + season + '.json', folder), JSON.stringify(run) + '\n');
  };

  // A theme only CN has comes from the CN table: argv[3], else the CN tables the rest of the
  // import uses (ARKPEDIA_CN), else the same pinned mirror's cn/ copy. Global wins wherever
  // both have the theme.
  const cnFile = process.argv[3] ?? path.join(process.env.ARKPEDIA_CN || '.cache/upstream/cn-resource', 'gamedata/excel/roguelike_topic_table.json');
  const cnUrl = url.replace('/en/gamedata/', '/cn/gamedata/');
  const cn = JSON.parse(fs.existsSync(cnFile) ? fs.readFileSync(cnFile) : await fetch(cnUrl).then(async response => {
    if (!response.ok) throw new Error(cnUrl + ' HTTP ' + response.status);
    return Buffer.from(await response.arrayBuffer());
  }));
  const list = new URL('themes.json', folder);
  const archive = JSON.parse(fs.readFileSync(list));
  const themes = selectThemes(table, cn, archive.themes, files);
  if (process.argv.includes('--with-stages')) {
    execFileSync('python3', ['scripts/build/is-planner-stages.py'], {
      stdio: 'inherit', env: { ...process.env, ARKPEDIA_IS_THEMES: JSON.stringify(themes) },
    });
  }
  const races = raceSelectors();
  for (const theme of themes) {
    const book = JSON.parse(fs.readFileSync(new URL('stages-' + theme.id + '.json', folder)));
    if (!book.stages?.length || !book.difficulties?.length || book.season !== theme.id) throw Error('Incomplete IS' + theme.id);
    write(theme.cnOnly ? cn : table, theme.id, theme.cnOnly);
  }
  if (JSON.stringify(archive.themes) !== JSON.stringify(themes)) {
    fs.writeFileSync(list, JSON.stringify({ ...archive, themes }, null, 2) + '\n');
  }
}
