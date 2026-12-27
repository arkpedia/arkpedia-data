import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildFloor2, buildMainAreas } from './is7-floor2.mjs';

// Reviewed strategy notes for Global rogue_6. The stage variants and the EN
// enemy handbook (enemy_2138 through enemy_2150) describe the boss mechanics.
// Keep tactics separate from the game's own choice and encounter translations.
const tactics = {
  b_1: 'Bring anti-air for the hangar drones. Reveal Janco in the smoke and keep a second blocker behind the first. Silence can stop his slip past a blocker.',
  b_1_b: 'Space your ranged units out to limit flare damage. President Janco slips past blockers more often, so bring Silence or cover his escape path with ranged damage.',
  b_2: 'Get anti-air and healing ready before hitting de León. Damage sends him airborne, where he bombards groups. Intercept him before he reaches a Pure Gold Bar.',
  b_2_b: 'Cover a long stretch of the route with anti-air. De León accelerates sharply after a hit. Spread out to keep his aerial bombardment from hitting the whole squad.',
  b_3: 'Give Albert’s Sparks room to travel before a melee unit intercepts them. They lose damage with distance. Cover the exit to catch his teleports.',
  b_3_b: 'Intercept Sparks close to Albert the Heretic, away from your main group. Here they gain damage with distance. Cover the exit in case he teleports past your line.',
  b_4: 'Put a sturdy high-Block unit and allies in Cadejo’s range to share Pained Roar. An empty range means a squad-wide Stun. Save area damage for Hound protos and burst for the three Pain Incarnates.',
  b_4_b: 'Plan a fresh group to share Pained Roar after Cadejo teleports. Keep attackers off the teleport path to avoid the attack speed penalty. Finish each Pain Incarnate before it escapes and heals the others.',
  b_5: 'Stop Lorenz before she reaches the Transformer. Once it activates, heal the Modules to keep it vulnerable. Attack from above or below and save healing for faster blasts below half HP.',
  b_6: 'Before each form change, spread out and heal the highest-HP operator through Maw of Calamity. Losing that target extends the attack. Deploy early before the reserve lock and bring anti-air for the third form.',
};

// battleLoadingTips, Security Clearance 0, starting squads, the first three
// commonDevelopment nodes and the existing ending guide underpin these picks.
const beginner = [
  { title: 'First clear', tip: 'Start at Security Clearance 0 with Leader Squad for extra Life Points and recovery after battle. Aim for Reboot first. Leave the Pulsating Beacon behind.' },
  { title: 'Opening squad', tip: 'Borrow a strong attacker during initial recruitment. Add a cheap blocker, healing and anti-air before Floor 3. Temporary Recruitment costs no Hope, so save Hope for a key promotion.' },
  { title: 'Plan the exit', tip: 'Check the route to the exit before detouring for an acorn reward. Running out of Energy brings the Hunt. At Dreadful End, spare Energy converts to Hope.' },
  { title: 'Manage Parts', tip: 'Keep a free slot in your Receptacle. Use Artifacts to adjust your route, grow Seeds in Mechanist’s garden before hard fights and check the activation condition on each Conceptual.' },
  { title: 'Between runs', tip: 'In Game of Life, start with Skeleton for an extra Objective Shield. Take Brain for 10% more Command EXP from battles or Uterus for 2% more Stream Samples.' },
];

// Recommended order of consideration. These are situational choices, not
// spawn guarantees or claims about which routes will generate.
const priorities = {
  FINAL: 'Find your exit first. Use any conserved vouchers you need before moving on.',
  DOOR: 'Check where its partner leads. Travel between the pair costs no Energy.',
  REST: 'Short on movement? Stroke the animal for 2 Energy. If you can reach the exit, consider 3 Hope or an extra squad slot instead.',
  LIGHT: 'Reveal more of the map early if your destination is still hidden. Check the next few moves before committing to a detour.',
  BATTLE_NORMAL: 'Take manageable fights early for Command EXP. Leave enough Energy to reach your destination.',
  BATTLE_ELITE: 'Try this once healing and lane coverage are reliable. Skip it if a loss would jeopardize the boss fight.',
  BATTLE_SAVAGE: 'Clear the stronghold early if roaming Residents are spreading Malice along your route.',
  BATTLE_SHOP: 'Check the shop on Floors 2–3 for Terrain Model β if pursuing Reshape. Keep 1 Ingot for it.',
  SCRAP_SHOP: 'Bring Seeds to grow for rewards. Check Part values before selling and clear space for any new purchases.',
  DUEL: 'Pick a tougher foe if you can finish it in time for a better reward. Losing a Face-Off costs no Life Points.',
  EMPLOY: 'Hire just before the fight you need help with. The operator leaves after one battle.',
  INCIDENT: 'Check the cost before committing. Some encounters lead to combat and some offer a free exit.',
  EXPEDITION: 'For Reconcile, investigate the tree’s origin on Floors 2–4. For a short rest, take 2 Hope instead.',
  STORY: 'For Reshape, prepare your team before seizing the machines on Floor 5. For Reconcile, hand over weakening relics before the final battle.',
  SACRIFICE: 'For Reconcile, keep two spare Natives for the option to restore civilization.',
  WISH: 'At Unmanned Store, consider paying 4 Ingots to upgrade the selection before taking a Collectible.',
  PORTAL: 'Check your Receptacle for an Artifact you can spare before entering the black pond.',
  EVACUATE: 'Use this shortcut when you are ready to leave and want to carry Energy into the next floor.',
  EMPTY: 'Use a clearing as a stepping stone if it shortens the route. For a tie, favor a node with an acorn reward.',
  BATTLE_BOSS: 'Check the stage variant before choosing a squad. Albert’s Sparks reverse how distance affects damage in Exile in Ice.',
};

const nodeByFamily = {
  scout: 'EXPEDITION', sacrifice1: 'SACRIFICE', sacrifice2: 'SACRIFICE', wish: 'WISH',
  evacuate: 'EVACUATE', evacuate2: 'EVACUATE', evacuate3: 'EVACUATE',
  sala1: 'DUEL', sala2: 'DUEL', final1: 'FINAL', rest: 'REST', end1: 'STORY', end2: 'STORY', end3: 'STORY',
};
const route = (ending, step, kind) => ({ endingId: 'ro6_ending_' + ending, step, kind });
const weaken = route(3, 2, 'optional');
const machines = route(2, 2, 'required');
const routes = {
  scout_3: [route(1, 0, 'avoid'), route(2, 3, 'avoid'), route(3, 1, 'required')],
  bomb1_1: [route(2, 1, 'alternative')],
  end1_1: [route(2, 2, 'optional')], end2_1: [machines], end2_4: [machines],
  chimera2_1: [weaken], sacrifice2_20: [weaken], sacrifice2_21: [weaken],
  end3_1: [weaken], end3_3: [weaken], end3_4: [weaken], end3_6: [weaken],
  end3_7: [weaken], end3_9: [weaken], end3_10: [weaken],
};

// A choice's display item can be a flag, currency or internal effect. Only
// expose collectible IDs found in run.artifacts. Also link prerequisites and
// items handed in, which usually have no display item.
const extraRelics = {
  scout_3: ['final_3'], bomb1_1: ['final_1'],
  wish_6: ['legacy_113'], wish_7: ['legacy_113'], wish_11: ['legacy_113'],
  surprise_1: ['cargo_13'], normal5_3: ['cargo_13'],
  end3_3: ['final_4'], end3_6: ['final_6'], end3_9: ['final_5'],
  end3_4: ['cargo_13'], end3_7: ['cargo_13'], end3_10: ['cargo_13'],
};

const nodeArt = '/content-art/integrated-strategies/topics/rogue_6/zone/nodetypeicons/icon_';
const languages = ['en', 'jp', 'kr'];
const localized = read => Object.fromEntries(languages.map(lang => [lang, read(lang)]));
const clean = text => text.replace(/<[@$][^>]*>|<\/>|<\/?i>/g, '').replace(/\s+/g, ' ').trim();

// Separate complete clauses only. The red text style alone is ambiguous:
// normal4_26 receives a relic, end2_1 warns of a fight. Never derive an
// outcome from the next scene's narrative or an unlabelled display flag.
export function choiceText(text) {
  const cost = /^(Lose |Hand over |Plant |Receptacle Capacity -)/.test(text.en);
  const requires = text.en.startsWith('Have ');
  if (!cost && !requires) return { outcome: text };
  const separators = {
    en: requires ? /: / : /, (?:but )?/,
    jp: /、/,
    kr: /, |(?<=보유 시) |(?<=소모해) /,
  };
  const parts = localized(lang => {
    const value = text[lang];
    const split = separators[lang].exec(value);
    return split ? [value.slice(0, split.index), value.slice(split.index + split[0].length)] : [value];
  });
  // If a client phrases it as one sentence, keep the full line intact.
  if (languages.some(lang => !parts[lang][1])) {
    return languages.every(lang => !parts[lang][1]) && cost ? { cost: text } : { outcome: text };
  }
  return { [cost ? 'cost' : 'requirement']: localized(lang => parts[lang][0]), outcome: localized(lang => parts[lang][1]) };
}

// The client table enumerates choices by event family, without a complete
// graph of parent scenes or availability rules. Mark reviewed branches and
// probability types without inventing odds or the exact sequence of events.
function availability(key, type) {
  const [family, index] = key.split('_');
  const after = { bat1: 2, bat2: 2, bat5: 2, bat6: 2, bat6b: 2,
    normal4: 2, task1: 2, task2: 2, sala1: 2, sala2: 2, end3: 2 };
  if (+index > after[family] || /^(sacrifice[12]_(6|10|14|17|21)|end2_3|bat[34]_[35]|scout_4|portal\w+_4)$/.test(key)) return 'follow-up';
  if (type.includes('PROB') || type.endsWith('_SHOW') || /^(sacrifice2_20|scout_3|bat[34]_|surprise_|hire1_|wish_|startbuff_)/.test(key)) return 'conditional';
}

export function buildIS7Guide(details, run, book) {
  const { en } = details;
  const artifacts = new Set(run.artifacts.map(row => row.id));
  const endings = new Map(run.endings.map(row => [row.id, row]));
  const read = (section, id, field) => localized(lang => {
    const value = details[lang][section][id]?.[field];
    if (!value?.trim()) throw Error('Missing IS7 ' + [lang, section, id, field].join('.'));
    return clean(value);
  });
  const nodes = Object.entries(priorities).map(([id, tip]) => {
    // BATTLE_BOSS has boss-specific icons only.
    const sprite = id === 'BATTLE_SHOP' ? 'shop' : id.toLowerCase();
    const icon = nodeArt + sprite + '.webp';
    return { id, name: read('nodeTypeData', id, 'name'), tip, ...(id !== 'BATTLE_BOSS' && { icon }) };
  });
  const bosses = Object.entries(tactics).map(([key, tip]) => {
    const stageId = 'ro6_' + key;
    if (!book.stages.some(stage => stage.id === stageId)) throw Error('Missing IS7 stage ' + stageId);
    const routeNumber = { b_4: 1, b_4_b: 1, b_5: 2, b_6: 3 }[key];
    const endingId = 'ro6_ending_' + routeNumber;
    if (routeNumber && !endings.has(endingId)) throw Error('Missing IS7 ending ' + endingId);
    const sprite = en.stages[stageId].specialNodeId;
    const icon = nodeArt + (routeNumber ? 'battle_' : 'battle_mid_') + sprite + '.webp';
    return { stageId, ...(routeNumber && { endingId }), icon, tip };
  });
  const encounters = new Map();
  const families = new Map();
  for (const { id, background } of Object.values(en.choiceScenes)) {
    const family = /^scene_ro6_(.+)_enter$/.exec(id)?.[1];
    if (!family) continue;
    const name = read('choiceScenes', id, 'title');
    const key = JSON.stringify([name, background]);
    const nodeId = nodeByFamily[family] ?? (family.startsWith('portal') ? 'PORTAL' : undefined);
    if (!encounters.has(key)) encounters.set(key, {
      id, name, description: read('choiceScenes', id, 'description'),
      ...(background && { artId: background, art: '/content-art/integrated-strategies/cg/' + background + '.webp' }),
      ...(nodeId && { nodeId }), choices: [],
    });
    const event = encounters.get(key);
    if (event.id !== id) (event.variantIds ??= []).push(id);
    families.set(family, event);
  }
  const seen = new Map();
  for (const { id, type, isHiddenChoice, displayData } of Object.values(en.choices)) {
    if (id === 'choice_leave' || isHiddenChoice) continue;
    const key = id.replace(/^choice_ro6_/, '');
    const event = families.get(key.slice(0, key.lastIndexOf('_')));
    if (!event) throw Error('Unmatched IS7 choice ' + id);
    const artifactIds = (extraRelics[key] ?? []).map(suffix => 'rogue_6_relic_' + suffix);
    if (artifacts.has(displayData?.itemId)) artifactIds.push(displayData.itemId);
    if (artifactIds.some(item => !artifacts.has(item))) throw Error('Missing IS7 collectible for ' + id);
    const links = routes[key];
    if (links?.some(link => !endings.get(link.endingId)?.steps[link.step])) throw Error('Invalid IS7 route for ' + id);
    const effect = choiceText(read('choices', id, 'description'));
    const condition = effect.requirement ? 'conditional' : availability(key, type);
    const row = {
      title: read('choices', id, 'title'), ...effect,
      ...(condition && { availability: condition }),
      ...(artifactIds.length && { artifactIds }), ...(links && { routes: links }),
    };
    const signature = JSON.stringify([event.id, row]);
    const previous = seen.get(signature);
    if (previous) (previous.variantIds ??= []).push(id);
    else {
      const choice = { id, ...row };
      event.choices.push(choice);
      seen.set(signature, choice);
    }
  }
  if (!encounters.size || [...encounters.values()].some(event => !event.choices.length)) throw Error('Incomplete IS7 encounters');
  return { season: 7, beginner, nodes, bosses, encounters: [...encounters.values()] };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  // official-names prepares the other clients at the same pin as upstream-en.
  const regional = process.env.ARKPEDIA_REGIONAL || '.cache/upstream/regional-gamedata';
  const folder = new URL('../../../source/data/is-planner/', import.meta.url);
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  let scrap;
  const details = localized(lang => {
    const base = lang === 'en' ? process.env.ARKPEDIA_EN || '.cache/upstream/en-gamedata/en' : path.join(regional, lang);
    const file = process.argv[languages.indexOf(lang) + 2] ?? path.join(base, 'gamedata/excel/roguelike_topic_table.json');
    const table = read(file);
    if (lang === 'en') scrap = table.modules.rogue_6.scrap;
    return table.details.rogue_6;
  });
  const guide = buildIS7Guide(details, read(new URL('runs-7.json', folder)), read(new URL('stages-7.json', folder)));
  const files = new Set(read(new URL('../assets/public-asset-index.json', folder)).files);
  guide.floor2 = buildFloor2(scrap, details.en.items, files);
  Object.assign(guide, buildMainAreas(details.en));
  fs.writeFileSync(new URL('guide-7.json', folder), JSON.stringify(guide) + '\n');
  console.log('IS7 guide:', guide.encounters.length, 'encounters,', guide.bosses.length, 'boss stages');
}
