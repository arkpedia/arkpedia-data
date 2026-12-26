#!/usr/bin/env node
/**
 * Rebuilds the Stronghold Protocol records from a client's activity_table: alliances,
 * operators, items, strategies, decisions, enemy groups, bosses, the tier price list and
 * the modes, for the season that client is playing.
 *
 *   node scripts/build/build-stronghold-season.mjs            Global, into data/gamemodes/stronghold
 *   node scripts/build/build-stronghold-season.mjs --client cn  CN, into data/gamemodes/stronghold-next
 *
 * Moved here from the application's scripts/build/build-stronghold-data.mjs, which had to be
 * run by hand; its history and reasons are kept in the comments below.
 *
 * GLOBAL (the default) writes the records readers see. It takes the season that has STARTED
 * on Global (scripts/lib/stronghold-season.mjs), never one the client announces early, so the
 * records move to a new season on the day it opens and not before.
 *
 * CN writes the same records for the season CN plays now, beside Global's, so the site is
 * ready before Global gets it. Names come by game id wherever Global
 * has the thing (operators by charId, alliances by bond id, enemies by handbook id); every CN
 * line is put into English through importer/config/stronghold-provisional-en.json, whose
 * `official` lines are Global's own wording for the same CN line in an earlier season and
 * whose `lines` are provisional translations. A row that uses a provisional line says so
 * (`provisional: true`); a CN line with no English stays CN and is reported. When Global
 * opens the season, the Global build writes the client's own text over all of it.
 *
 * WHY THIS EXISTS. These files were hand-compiled off arknights.wiki.gg, whose tables
 * belonged to "Stronghold Protocol: Alliance" -- the part BEFORE the one running then.
 * Measured against the live gamedata, the wiki-sourced files were wrong in every direction:
 * seven strategies missing and twenty with the previous part's numbers (Warfarin at 27 Life
 * Points instead of 28); alliance bonuses without their new clauses; operator alliances and
 * attributes drifted; item effects and prices a balance pass behind. activity_table.json has
 * none of that lag.
 *
 * WHAT THE GAMEDATA DOES NOT HAVE, and is therefore carried over from the existing files by
 * name (from Global's records when building CN, so the two agree):
 *
 *   - `role` on an operator. kukki's editorial judgement of what a unit is FOR, which the
 *     game never states. A new operator gets an empty list to be filled in.
 *   - `initiator` on a strategy. The wiki's note on who actually fronts it -- the Sarkaz
 *     Greatswordsman for Goliath.
 *   - an item's flavour text.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newestSeason, seasonLabel, startedSeason } from '../lib/stronghold-season.mjs';
import { cnTableUrl, rawUrl } from '../content/pin-upstream.mjs';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
// Regulation portraits in arkpedia-image-assets/sources/stronghold-art.json.
// Keep the keys stable across translations until the Global index catches up.
const REGULATION_PORTRAITS = new Map([
  ['enemy_9029_acfnc', '/enemies-icons/OpFor Mech.webp'],
  ['enemy_9030_acpara', '/enemies-icons/Sarkaz Scion Parasite.webp'],
  ['enemy_9031_acrefd', '/enemies-icons/OpFor Mirror Wave.webp'],
  ['enemy_9034_acblk', '/enemies-icons/OpFor Shadow Servant.webp'],
  ['enemy_9035_acspider', '/enemies-icons/OpFor Cocoon.webp'],
  ['enemy_9037_aceel', '/enemies-icons/OpFor Fin.webp'],
  ['enemy_9039_acrefm', '/enemies-icons/OpFor Mirror Eye.webp'],
  ['enemy_9040_accrit', '/enemies-icons/OpFor Overgrowth.webp'],
]);
export const GLOBAL_DIR = 'data/gamemodes/stronghold';
export const NEXT_DIR = 'data/gamemodes/stronghold-next';
export const PROVISIONAL = 'config/stronghold-provisional-en.json';

/** A table or level the run's checkout lacks, at the run's pinned commit: CN from the mirror
 *  upstream-cn settled on, Global from its pinned mirror. */
const rawFile = (client, rel) => (client === 'cn'
  ? cnTableUrl(rel)
  : rawUrl(process.cwd(), 'ArknightsAssets/ArknightsGamedata', `en/gamedata/${rel}`));

/** Where a client's tables are: the run's own checkout first, so a full refresh and this agree. */
const tableRoot = client => (client === 'cn'
  ? path.join(process.env.ARKPEDIA_CN || '.cache/upstream/cn-resource', 'gamedata')
  : path.join(process.env.ARKPEDIA_EN || '.cache/upstream/en-gamedata/en', 'gamedata'));

function gamedata(client, rel) {
  const cached = path.join(tableRoot(client), rel);
  if (existsSync(cached)) return cached;
  // The pipeline's sparse checkout is far bigger than the few tables this wants, and a level
  // it did not take is fetched alone.
  const loose = path.join('.cache/upstream/stronghold-tables', client, rel);
  if (!existsSync(loose)) {
    console.log(`  fetching ${client} ${rel}`);
    mkdirSync(path.dirname(loose), { recursive: true });
    execFileSync('curl', ['-sSL', '--fail', '-A', 'ArkpediaBot/1.0', '-o', loose, rawFile(client, rel)]);
  }
  return loose;
}
const excel = (client, name) => JSON.parse(readFileSync(gamedata(client, `excel/${name}.json`), 'utf8'));

/** Colour and emphasis markup only. Angle brackets are also literal game text here --
 *  <In battle>, <When obtained>, <Sargon> -- so this cannot strip every <...>. The CN
 *  client writes some line breaks as the two characters \n. */
export const strip = text => String(text ?? '')
  .replace(/\\n/g, '\n')
  .replace(/<@[^>]*>|<\$[^>]*>|<\/>/g, '')
  .trim();

/** A trailing coloured line is the caveat the game prints in red under an effect:
 *  "Strategy may be flawed when some Yan Operators are missing". */
export function splitWarning(desc) {
  const raw = String(desc ?? '').replace(/\\n/g, '\n');
  const m = /\n<@ba\.vdown>([\s\S]*?)<\/>\s*$/.exec(raw);
  if (!m) return { effect: strip(raw), warning: null };
  return { effect: strip(raw.slice(0, m.index)), warning: strip(m[1]) };
}

/** A list field. Some dumps write an empty list as {} or null. */
const list = value => (Array.isArray(value) ? value : []);

const bare = name => String(name).replace(/["'‘’“”]/g, '');

/** For carrying hand-written fields across a spelling correction: the gamedata says Młynar
 *  where the wiki-sourced files said Mlynar. Same fold as build-operator-deploy.mjs. */
const LETTERS = { 'ł': 'l', 'đ': 'd', 'ƀ': 'b', 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss', 'ð': 'd', 'þ': 'th' };
export const fold = name => String(name)
  .toLowerCase()
  .replace(/['\u2019\u02bc.]/g, '')
  .replace(/[łđƀøæœßðþ]/g, c => LETTERS[c] || c)
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

/** The enum as a name. Kengxxiao names them; yuanyan numbers them, which this cannot read. */
function named(value, what) {
  if (typeof value === 'number') throw new Error(`${what} is numbered (${value}): these tables need named enums`);
  return value;
}

/**
 * Says what moved. A silent rebuild of hand-compiled data is how a regression gets committed.
 *
 * `key` may be a field name or a function of the row, and bosses.json needs the function:
 * three OpFor bosses appear at BOTH round 14 and round 15 with different HP, weight and
 * hidden flags, so keying by name alone compared each round-14 boss against its round-15
 * twin and reported a change on every run, with the file byte-identical.
 */
function report(log, file, rows, previous, key, compare) {
  const id = typeof key === 'function' ? key : r => r[key];
  const had = new Map(previous.map(r => [bare(id(r)), r]));
  const now = new Map(rows.map(r => [bare(id(r)), r]));
  const added = rows.filter(r => !had.has(bare(id(r))));
  const dropped = previous.filter(r => !now.has(bare(id(r))));
  const changed = rows.filter(r => {
    const old = had.get(bare(id(r)));
    return old && compare.some(f => JSON.stringify(old[f]) !== JSON.stringify(r[f]));
  });
  log(`\n${rows.length} -> ${file}`);
  if (added.length) log(`  added:   ${added.map(id).join(', ')}`);
  if (dropped.length) log(`  dropped: ${dropped.map(id).join(', ')}`);
  if (changed.length) log(`  changed: ${changed.map(id).join(', ')}`);
  if (!added.length && !dropped.length && !changed.length) log('  no change');
}

/**
 * English for a client's text. Global's is English already. CN's goes line by line through
 * the provisional table: its `official` lines first (Global's words for the same CN line),
 * then its provisional `lines`. Each call records which kind it used, so the row can say so.
 */
export function englishFor(client, provisional = {}) {
  const official = provisional.official ?? {};
  const lines = provisional.lines ?? {};
  const missing = new Set();
  const say = (text, used) => {
    const value = String(text ?? '').trim();
    if (client !== 'cn' || !value) return value;
    return value.split('\n').map(line => {
      const key = line.trim();
      if (!key) return key;
      if (official[key] != null) return official[key];
      if (lines[key] != null) { used.provisional = true; return lines[key]; }
      missing.add(key);
      used.untranslated = true;
      return key;
    }).join('\n');
  };
  return { say, missing };
}

/** The flags a row carries for the English it used. */
const marks = used => ({ ...(used.provisional ? { provisional: true } : {}), ...(used.untranslated ? { untranslated: true } : {}) });

/**
 * Whether every word of `a` appears in `b`, in order. Upstream repeats an effect with a
 * clause spliced into the middle, or with the capitalisation moved; comparing normalised
 * words as a subsequence catches those and cannot fire on two lines that genuinely differ.
 */
const words = s => s.toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim().split(' ').filter(Boolean);
function saidWithin(a, b) {
  const A = words(a);
  let i = 0;
  for (const w of words(b)) if (i < A.length && A[i] === w) i += 1;
  return i === A.length;
}

/* Archetypes whose ranged attack cannot be aimed upwards. A Fortress Defender lobs its shots
   at the ground -- Ashlock and Horn both reach five tiles and neither can touch a flier. */
const GROUND_ONLY = new Set(['fortress']);

/**
 * Whether this operator can put damage on something flying over it. NOT `position: RANGED`:
 * a Medic is ranged and heals, a Lord Guard is melee and shoots three tiles. Range grids are
 * stored facing right, so the largest column is the reach; everything that genuinely shoots
 * reaches column 2 or more.
 */
function hitsAir(char, ranges) {
  if (!char || char.profession === 'MEDIC' || char.profession === 'TRAP') return false;
  if (GROUND_ONLY.has(char.subProfessionId)) return false;
  const rangeId = char.phases?.[char.phases.length - 1]?.rangeId;
  const grids = ranges[rangeId]?.grids ?? [];
  return Math.max(...grids.map(g => g.col), 0) >= 2;
}

/**
 * The mode marks every tactical decision with one of five glyphs: a single rook for
 * something that only helps YOU, a group of them for something that helps the whole team.
 * effectDecoIconId is that mark, and it agrees with the effect text exactly.
 */
const AFFECTS = {
  icon_player_buff: 'You',
  icon_team_buff: 'Team',
  icon_stage_buff: 'Stage',
  icon_enemy_debuff: 'Enemies',
  icon_boss_debuff: 'Boss',
};

/* --- what an operator adds to an alliance ----------------------------------------------- */

/**
 * The planner's arithmetic rests on this: which alliance an operator feeds, how much, and how
 * often. None of it is a field -- it is in the (English) attribute sentence. PRODUCER vs
 * CONSUMER: only a phrase that adds a number of stacks counts. Cadence comes from the trigger:
 *   once    <When obtained>, <When sold>
 *   round   <When Rest Phase ends>, <When entering Rest Phase>
 *   battle  <In battle>, <On deployment>, ... -- a ceiling rather than a promise
 */
const TRIGGERS = [
  ['<When obtained>', 'obtained', 'once'],
  ['<When sold>', 'sold', 'once'],
  ['<When Rest Phase ends>', 'rest-end', 'round'],
  ['<When entering Rest Phase>', 'rest-start', 'round'],
  ['<On the first manual refresh of a round>', 'refresh', 'round'],
  ['<At the start of battle>', 'battle-start', 'battle'],
  ['<When battle ends>', 'battle-end', 'battle'],
  ['<On skill activation>', 'skill', 'battle'],
  ['<On deployment>', 'deploy', 'battle'],
  ['<When defeated>', 'defeated', 'battle'],
  ['<In battle>', 'battle', 'battle'],
];

/** Where the stacks land. A bracketed name is an alliance; the rest are the phrases the game
 *  uses when it will not name one, and the planner resolves them at read time. */
function stackTargets(text, fallback) {
  // The "for every ..." tail counts something; it does not receive anything.
  const head = text.split(/\bfor every\b/i)[0];
  const found = [...new Set([...head.matchAll(/\[([^\]]+)\]/g)].map(m => m[1]))];
  if (found.length) return found;
  if (/of self and (?:of )?the summoned Operator/.test(text)) return ['own', 'summoned'];
  if (/of self and of the Operator 1 tile behind/.test(text)) return ['own', 'behind'];
  if (/of self and of the Operator/.test(text)) return ['own', 'ahead'];
  if (/that Operator's active Alliance/.test(text)) return ['ahead'];
  if (/of all Operators on Bench/.test(text)) return ['bench'];
  // The operator's OWN alliances, checked before the looser phrase below.
  if (/own\s+(?:active\s+)?Alliance/.test(text)) return ['own'];
  if (/most stacked/.test(text)) return ['most-stacked'];
  if (/Core Alliances/.test(text)) return ['core'];
  if (/Add-on Alliances/.test(text)) return ['add-on'];
  if (/active Alliances?/.test(text)) return ['all-active'];
  return [fallback];
}

/** What a contribution is counted PER, when it is not a flat number ("for every Operator
 *  obtained this round"). Carried as text: the number it qualifies is a floor. */
function scaledBy(text) {
  const m = /for every ([^.;,\n(]*)/i.exec(text);
  if (!m) return null;
  const phrase = m[1].trim();
  if (/^\d+\s+stacks?\s+added/i.test(phrase)) return null;
  return phrase || null;
}

export function parseStacks(text) {
  const out = [];
  if (!text) return out;
  for (const part of String(text).split(/(?=<[A-Z])/)) {
    let trigger = 'unknown';
    let cadence = 'battle';
    for (const [mark, t, c] of TRIGGERS) {
      if (part.includes(mark)) { trigger = t; cadence = c; break; }
    }
    const per = scaledBy(part);
    const push = (n, targets) => out.push({ n, trigger, cadence, targets, ...(per ? { per } : {}) });

    // "+3/+2 stacks respectively to active [Victoria]/[Marvel] Alliances"
    const split = /\+(\d+)\/\+(\d+)\s+stacks?[^.;\n]*/.exec(part);
    if (split) {
      const names = [...new Set([...split[0].matchAll(/\[([^\]]+)\]/g)].map(m => m[1]))];
      if (names.length === 2) { push(Number(split[1]), [names[0]]); push(Number(split[2]), [names[1]]); continue; }
    }
    // "+7 [Laterano] and +3 [Foresight] stacks"
    const paired = [...part.matchAll(/\+(\d+)\s+\[([^\]]+)\]/g)];
    if (paired.length && /stacks?/.test(part)) {
      for (const m of paired) push(Number(m[1]), [m[2]]);
    }
    // "+2 stacks to own Alliance(s)"; the tail stops at the next "+".
    for (const m of part.matchAll(/\+(\d+)\s+(?:additional\s+)?stacks?\s+(?:each\s+)?to\s+([^+.;\n]*)/g)) {
      push(Number(m[1]), stackTargets(m[2], 'other'));
    }
    // "+1 additional stack", with no alliance after it: whatever the Operator ahead added to.
    for (const m of part.matchAll(/\+(\d+)\s+additional\s+stacks?(?!\s+to\b)/g)) {
      push(Number(m[1]), ['ahead']);
    }
    // "Gain [Yan] Alliance stacks equivalent to Dispatch Center level"
    if (/stacks? equivalent to Dispatch Center level/.test(part)) {
      push('dispatch', stackTargets(part, 'other'));
    }
  }
  const seen = new Set();
  return out.filter(h => {
    const key = `${h.n}|${h.trigger}|${h.targets.join(',')}|${h.per ?? ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Who SPENDS stacks: "For every 3 stacks added to [Sargon] ..., this Operator gains +2% ATK". */
export function spendsFrom(text) {
  const m = /for every (?:\d+ )?stacks? added to ([^,]*)/i.exec(text || '');
  if (!m) return [];
  const found = [...m[1].matchAll(/\[([^\]]+)\]/g)].map(x => x[1]);
  if (found.length) return found;
  return /Core Alliances/i.test(m[1]) ? ['core'] : [];
}

/* --- the build ---------------------------------------------------------------------------- */

/**
 * Every record of the season, as rows. Pure: tables and earlier records in, rows out.
 *
 *   season        the block to build (from strongholdSeasons)
 *   tables        { activity, characters, ranges, handbook, levelEnemies(levelId) } of the client
 *   english       { activity, characters, handbook } of Global, for names by id (CN only)
 *   accountMap    data/game-account-map.json's chars: the site's names of CN-only operators
 *   kept          the earlier records, for the hand-written fields
 *   provisional   the provisional-English table (CN only)
 *   enemiesIndex  public/enemies-index.json
 */
export function buildStrongholdSeason({ client = 'en', season, tables, english = {}, accountMap = {}, kept = {}, provisional = {}, enemiesIndex = [] }) {
  const data = season.data;
  const global = tables.activity.autoChessData ?? {};
  const { say, missing } = englishFor(client, provisional);
  const names = provisional.names ?? {};
  const unnamed = new Set();

  /* Names by id. Global's own where it has the thing; CN's through the table otherwise. */
  const englishBonds = new Map();
  for (const value of Object.values(english.activity?.activity ?? {}).flatMap(entries => Object.values(entries ?? {}))) {
    const blocks = value?.bondInfoDict ? [value] : Object.values(value ?? {}).filter(part => part?.bondInfoDict);
    for (const block of blocks) for (const [id, bond] of Object.entries(block.bondInfoDict)) englishBonds.set(id, bond.name);
  }
  const bondName = new Map(Object.entries(data.bondInfoDict).map(([id, b]) => {
    if (client !== 'cn') return [id, b.name];
    const name = englishBonds.get(id) ?? names.alliances?.[id];
    if (!name) unnamed.add(`alliance ${id} (${b.name})`);
    return [id, name ?? b.name];
  }));
  const cnCharByName = new Map(Object.entries(tables.characters).map(([id, c]) => [c.name, id]));
  const charName = (charId) => {
    if (client !== 'cn') return tables.characters[charId]?.name;
    const name = english.characters?.[charId]?.name ?? accountMap[charId]?.name;
    if (!name) unnamed.add(`operator ${charId} (${tables.characters[charId]?.name})`);
    return name ?? tables.characters[charId]?.name;
  };
  /** A strategy's leader. The band's name is an operator's name, or an NPC's. */
  const leaderName = (bandId, own) => {
    if (client !== 'cn') return own ?? bandId;
    // Global's name for the same CN name in an earlier season, then the operator of that
    // name, then whatever Global calls a band of the same id.
    const byChar = cnCharByName.get(own);
    const name = names.leaders?.[own] ?? provisional.official?.[own] ?? (byChar ? charName(byChar) : null)
      ?? english.activity?.autoChessData?.bandDataDict?.[bandId]?.bandName;
    if (!name) unnamed.add(`strategy leader ${bandId} (${own})`);
    return name ?? own ?? bandId;
  };
  const enemyName = (id) => {
    if (client !== 'cn') return tables.handbook[id]?.name ?? id;
    const name = english.handbook?.[id]?.name ?? names.enemies?.[tables.handbook[id]?.name];
    if (!name) unnamed.add(`enemy ${id} (${tables.handbook[id]?.name})`);
    return name ?? tables.handbook[id]?.name ?? id;
  };

  const out = {};

  /* --- alliances --- */
  out.alliances = Object.entries(data.bondInfoDict)
    .map(([id, bond]) => {
      const meta = global.bondInfoDict?.[id] ?? {};
      const used = {};
      const { effect, warning } = splitWarning(bond.desc);
      return {
        // SEASON bonds are the nations this season is built around; REGULAR ones are the
        // mode's own synergies, which the page calls Add-on.
        alliance_type: named(meta.bondType, 'bondType') === 'SEASON' ? 'Core' : 'Add-on',
        gameId: id,
        alliance: bondName.get(id),
        effect: say(effect, used),
        warning: warning ? say(warning, used) : null,
        operators_to_activate: bond.activeCount ?? null,
        ...(season.version && bond.noStack === true ? { noStack: true } : {}),
        ...marks(used),
      };
    })
    .sort((a, b) => (a.alliance_type === b.alliance_type ? 0 : a.alliance_type === 'Core' ? -1 : 1)
      || a.alliance.localeCompare(b.alliance));

  /* --- operators --- */
  const gar = data.garrisonDataDict;
  const chess = data.charChessDataDict;
  const keptRoles = new Map((kept.operators ?? []).map(o => [fold(o.operator), o.role]));
  const garrisons = chessId => list(chess[chessId]?.garrisonIds).filter(g => gar[g]);
  /**
   * An operator can carry several garrison entries that say overlapping things -- Vigil has
   * three -- and the game shows one line. Split on newlines FIRST (Degenbrecher carries two
   * clauses in one string), then identical lines collapse and a line wholly contained in a
   * fuller one is dropped. In English, so a CN line is put into English before comparing.
   */
  const attribute = (chessId, used) => {
    const lines = [...new Set(garrisons(chessId)
      .flatMap(g => strip(gar[g].garrisonDesc).split('\n'))
      // A translated compound effect can split into two clauses, one of
      // which the game also lists on its own (e.g. the Marvel refresh).
      .flatMap(line => say(line.trim(), used).split('\n'))
      .filter(Boolean))];
    const keep = lines.filter(line => !lines.some(other => other !== line
      && words(other).length > words(line).length
      && saidWithin(line, other)));
    return keep.join('\n') || null;
  };
  const operators = Object.entries(data.charShopChessDatas)
    // DIY slots are the 6-star seats the player fills from their own roster: no charId.
    .filter(([, s]) => !s.isHidden && s.charId && tables.characters[s.charId])
    .map(([chessId, s]) => {
      const char = tables.characters[s.charId];
      const name = charName(s.charId);
      const used = {};
      const base = attribute(chessId, used);
      const promoted = attribute(s.goldenChessId, used);
      const first = garrisons(chessId)[0];
      const op = {
        operator: name,
        tier: ROMAN[s.chessLevel - 1] ?? String(s.chessLevel),
        cls: char.profession ?? null,
        sub: char.subProfessionId ?? null,
        hits_air: hitsAir(char, tables.ranges),
        alliances: list(chess[chessId]?.bondIds).map(b => bondName.get(b) ?? b),
        role: keptRoles.get(fold(name)) ?? [],
        in_game_role: first ? say(gar[first].eventTypeDesc, used) : null,
        base_attribute: base,
        promoted_attribute: promoted && promoted !== base ? promoted : null,
      };
      return {
        ...op,
        stacks: parseStacks(op.base_attribute),
        stacks_promoted: parseStacks(op.promoted_attribute),
        spends: spendsFrom(op.base_attribute),
        ...marks(used),
      };
    })
    .sort((a, b) => ROMAN.indexOf(a.tier) - ROMAN.indexOf(b.tier) || a.operator.localeCompare(b.operator));
  out.stronghold_operators = operators;

  /* --- items --- */
  const traps = data.trapChessDataDict;
  const effects = data.effectInfoDataDict;
  const keptItem = new Map((kept.items ?? []).map(i => [fold(i.name), i]));
  // An item the client renames keeps its icon token (Tough Launcher became Resilient
  // Launcher, acarm056 both), so its flavour text follows the icon when the name misses.
  const keptIcon = new Map((kept.items ?? []).filter(i => i.icon && i.description).map(i => [i.icon, i]));
  out.items = Object.entries(data.trapShopChessDatas)
    .map(([itemId, shop]) => {
      const trap = traps[itemId];
      if (!trap) return null;
      const used = {};
      const base = effects[trap.effectId];
      const golden = traps[trap.upgradeChessId] ? effects[traps[trap.upgradeChessId].effectId] : null;
      const name = say(strip(base?.effectName) || itemId, used);
      // trap_1041_acarm041 -> acarm041, also the game's skill-token icon for the item.
      const token = /^trap_\d+_(.+)$/.exec(trap.charId || '')?.[1] ?? null;
      const was = (token ? keptIcon.get(`/stronghold-items/${token}.webp`) : null) ?? keptItem.get(fold(name)) ?? {};
      const advanced = golden ? say(strip(golden.effectDesc), used) : null;
      const baseText = say(strip(base?.effectDesc), used);
      const magic = named(shop.itemType, 'itemType') === 'MAGIC';
      return {
        name,
        type: magic ? 'Arts' : 'Equipment',
        // Arts come out of decisions and bounties, not a shop tier.
        tier: magic ? null : (ROMAN[shop.itemLevel - 1] ?? String(shop.itemLevel)),
        base_effect: baseText || null,
        advanced_effect: advanced && advanced !== baseText ? advanced : null,
        description: was.description ?? null,
        price: trap.purchasePrice ?? null,
        gameId: token,
        // Isomorph copies the other item's alliance, even when that
        // alliance does not appear in its description.
        ...(season.version && trap.canGiveBond ? { can_give_bond: true } : {}),
        ...(season.version && bondName.has(trap.giveBondId) ? { alliance: bondName.get(trap.giveBondId) } : {}),
        icon: token ? `/stronghold-items/${token}.webp` : null,
        ...marks(used),
      };
    })
    .filter(Boolean)
    .sort((a, b) => (a.type === b.type ? 0 : a.type === 'Equipment' ? -1 : 1)
      || ROMAN.indexOf(a.tier ?? '') - ROMAN.indexOf(b.tier ?? '')
      || a.name.localeCompare(b.name));

  /* --- strategies --- */
  const bands = global.bandDataDict ?? {};
  const keptInitiator = new Map((kept.strategies ?? [])
    .filter(s => s.initiator && s.initiator !== s.leader)
    .map(s => [fold(s.leader), s.initiator]));
  out.strategies = Object.entries(data.bandDataListDict)
    .sort((a, b) => a[1].sortId - b[1].sortId)
    .map(([bandId, band]) => {
      const used = {};
      const leader = leaderName(bandId, bands[bandId]?.bandName);
      // Regulation reuses portraits across differently named strategies.
      // Keep the strategy ID for joins even when its native icon differs.
      const artId = bands[bandId]?.bandIconId?.replace(/^icon_/, 'band_');
      // The versioned seasons print a strategy's upgrade steps as red lines too; only the
      // seasonal ones end on a caveat, so only they split one off.
      const { effect, warning } = season.version ? { effect: strip(band.bandDesc), warning: null } : splitWarning(band.bandDesc);
      const relates = list(band.relateBondList).map(b => bondName.get(b) ?? b);
      const inactive = list(band.inactiveModeIdList);
      return {
        gameId: bandId,
        ...(artId && artId !== bandId ? { artId } : {}),
        leader,
        initiator: keptInitiator.get(fold(leader)) ?? leader,
        life_points: band.totalHp ?? null,
        effect: say(effect, used),
        warning: warning ? say(warning, used) : null,
        how_to_unlock: say(strip(bands[bandId]?.unlockDesc), used) || 'Initially available',
        // Versioned seasons only: the alliance a strategy is built for, and the modes that
        // leave it out.
        ...(relates.length ? { alliances: relates } : {}),
        ...(inactive.length ? { inactive_modes: inactive } : {}),
        ...marks(used),
      };
    });

  /* --- what a tier costs: shopCharChessInfoData, keyed by tier; a promoted copy costs the same --- */
  out.tier_costs = Object.entries(data.shopCharChessInfoData)
    .map(([tier, rows]) => {
      const base = rows.find(r => !r.isGolden) ?? rows[0];
      return { tier: ROMAN[Number(tier) - 1] ?? tier, funds: base?.purchasePrice ?? null, sell: base?.chessSoldPrice ?? null };
    })
    .sort((a, b) => ROMAN.indexOf(a.tier) - ROMAN.indexOf(b.tier));

  /* --- enemy groups: the pools Tactical Training waves are drawn from --- */
  const indexed = new Map(enemiesIndex.map(e => [e.index, e]));
  // Hidden boss variants (_2) share their regular portraits.
  const portrait = (id, code) => indexed.get(code)?.icon
    ?? REGULATION_PORTRAITS.get(id?.replace(/_2$/, '')) ?? null;
  const types = global.enemyTypeDatas ?? {};
  const unknown = [];
  out.stronghold_enemies = Object.entries(data.enemyInfoDict)
    .sort((a, b) => (types[a[0]]?.sortId ?? 99) - (types[b[0]]?.sortId ?? 99))
    .map(([type, ids]) => {
      const used = {};
      const row = {
        gameId: type,
        group: say(types[type]?.name ?? type, used),
        description: types[type]?.description ? say(types[type].description, used) : null,
        enemies: list(ids).map(id => {
          const code = tables.handbook[id]?.enemyIndex ?? null;
          if (!indexed.has(code)) unknown.push(id);
          return { code, name: enemyName(id), icon: portrait(id, code) };
        }),
      };
      return { ...row, ...marks(used) };
    });

  /* --- bosses ---
     bossInfoDict gives HP and whether the boss is hidden, but not who it is: each points at a
     level, whose enemy list has exactly one BOSS-ranked entry. The seasonal shape gives HP
     per difficulty; the versioned one per mode (bloodDataDict), so the same four columns are
     read off the multiplayer modes by difficulty and every mode is kept beside them. */
  const modes = data.modeDataDict ?? {};
  const modeOf = difficulty => Object.values(modes).find(m => m.modeType === 'MULTI' && m.modeDifficulty === difficulty)?.modeId;
  const roundsMode = season.version ? modeOf('NORMAL') : 'mode_single_normal';
  const bossRounds = Object.entries(data.battleDataDict?.[roundsMode] ?? {})
    .filter(([, list]) => Array.isArray(list) && list.some(e => e.bossId));
  // A versioned boss can have HP for modes that do not offer it. Express
  // has a different final round and some difficulties omit hidden bosses.
  const roundsByBoss = new Map();
  if (season.version) {
    for (const [mode, rounds] of Object.entries(data.battleDataDict ?? {})) {
      for (const [round, battles] of Object.entries(rounds)) {
        for (const { bossId } of list(battles)) {
          if (!bossId) continue;
          if (!roundsByBoss.has(bossId)) roundsByBoss.set(bossId, {});
          roundsByBoss.get(bossId)[mode] = Number(round);
        }
      }
    }
  }
  out.bosses = [];
  for (const [round, list] of bossRounds) {
    for (const entry of list) {
      const info = data.bossInfoDict?.[entry.bossId];
      if (!info) continue;
      const boss = (tables.levelEnemies?.(entry.levelId) ?? []).find(id => tables.handbook[id]?.enemyLevel === 'BOSS');
      const code = boss ? tables.handbook[boss]?.enemyIndex ?? null : null;
      const blood = info.bloodDataDict;
      out.bosses.push({
        name: boss ? enemyName(boss) : entry.bossId,
        code,
        icon: portrait(boss, code),
        round: Number(round),
        hidden: !!info.isHidingBoss,
        /** Higher shows up more often. */
        weight: info.weight ?? null,
        hp: blood
          ? {
            standard: blood[modeOf('NORMAL')] ?? null,
            perilous: blood[modeOf('HARD')] ?? null,
            ultimate: blood[modeOf('ABYSS')] ?? null,
            training: blood[modeOf('FUNNY')] ?? null,
          }
          : {
            standard: info.bloodPointNormal ?? null,
            perilous: info.bloodPointHard ?? null,
            ultimate: info.bloodPointAbyss ?? null,
            training: info.bloodPoint ?? null,
          },
        ...(blood ? { hp_by_mode: blood } : {}),
        ...(roundsByBoss.has(entry.bossId) ? { round_by_mode: roundsByBoss.get(entry.bossId) } : {}),
      });
    }
  }
  out.bosses.sort((a, b) => Number(a.hidden) - Number(b.hidden) || a.round - b.round || a.name.localeCompare(b.name));

  /* --- decisions: BUFF_GAIN is the tactical panel, ENEMY_GAIN the bounty one ---
     effectId is the key, not the name: "Bounty/Flying I" is three different decisions. */
  const decisions = (type, extra) => Object.entries(effects ?? {})
    .filter(([, e]) => named(e.effectType, 'effectType') === type)
    .map(([effectId, e]) => {
      const used = {};
      const split = splitWarning(e.effectDesc);
      const effect = say(split.effect, used);
      return { effect_id: effectId, name: say(strip(e.effectName), used), effect, warning: split.warning ? say(split.warning, used) : null, ...extra(e, effect), ...marks(used) };
    });
  out.tactical_decisions = decisions('BUFF_GAIN', (e, effect) => ({
    affects: AFFECTS[e.effectDecoIconId] ?? (/affects Teammates/i.test(effect) ? 'Team' : null),
  }));
  /* "Pointing stick" is the risk-for-reward flavour: it pays only on a perfect clear. */
  out.bounty_decisions = decisions('ENEMY_GAIN', (e, effect) => ({ pointing_stick: /perfectly clear/i.test(effect) }));

  /* --- modes: which alliances each one plays with. Standard plays fewer. --- */
  const groupsOf = id => Object.values(data.modeGroupDataDict ?? {}).filter(g => list(g.modeIds).includes(id)).map(g => g.groupType);
  out.modes = Object.values(modes)
    .sort((a, b) => (a.sortId ?? 0) - (b.sortId ?? 0))
    .map((m) => {
      const used = {};
      const groups = groupsOf(m.modeId);
      const poolCount = m.modeType === 'SINGLE' ? global.constData?.specialEnemyNumSingle
        : m.modeType === 'MULTI' ? global.constData?.specialEnemyNum : null;
      return {
        id: m.modeId,
        name: say(m.name, used),
        code: m.code ?? null,
        type: m.modeType ?? null,
        difficulty: m.modeDifficulty ?? null,
        // Entry Protocol can still name a previous season's alliance.
        alliances: list(m.activeBondIdList).map(b => bondName.get(b) ?? englishBonds.get(b) ?? global.bondInfoDict?.[b]?.name ?? b),
        ...(season.version && poolCount != null ? { pool_count: poolCount } : {}),
        ...(groups.length ? { groups } : {}),
        ...marks(used),
      };
    });

  out.season = {
    client,
    id: season.id,
    version: season.version,
    name: client === 'cn' ? (names.season?.[season.name] ?? season.name) : season.name,
    start: new Date(season.start * 1000).toISOString(),
    ...(season.version && Number.isInteger(data.constData?.borrowCount) ? { borrowCount: data.constData.borrowCount } : {}),
    ...(client === 'cn' ? { provisional: true } : {}),
  };

  return { records: out, missing: [...missing], unnamed: [...unnamed], unknownEnemies: unknown };
}

/** The files, the key each is reported by, and the fields compared. */
export const FILES = {
  alliances: ['alliance', ['alliance_type', 'effect', 'warning', 'operators_to_activate', 'noStack']],
  stronghold_operators: ['operator', ['tier', 'alliances', 'in_game_role', 'base_attribute', 'promoted_attribute', 'cls', 'sub', 'hits_air', 'stacks', 'stacks_promoted', 'spends']],
  items: ['name', ['type', 'tier', 'base_effect', 'advanced_effect', 'price', 'icon', 'alliance', 'can_give_bond']],
  strategies: ['leader', ['life_points', 'effect', 'warning', 'how_to_unlock', 'alliances', 'inactive_modes']],
  tier_costs: ['tier', ['funds', 'sell']],
  stronghold_enemies: ['group', ['description', 'enemies']],
  bosses: [b => `${b.name} r${b.round}`, ['hidden', 'weight', 'hp', 'code', 'icon', 'hp_by_mode', 'round_by_mode']],
  tactical_decisions: ['effect_id', ['name', 'effect', 'warning', 'affects']],
  bounty_decisions: ['effect_id', ['name', 'effect', 'warning', 'pointing_stick']],
  modes: ['id', ['name', 'alliances', 'difficulty', 'pool_count']],
};

function main(argv) {
  const arg = (flag, fallback) => {
    const at = argv.indexOf(flag);
    return at >= 0 ? argv[at + 1] : fallback;
  };
  const client = arg('--client', 'en');
  if (!['en', 'cn'].includes(client)) throw new Error(`--client is en or cn, not ${client}`);
  const dir = arg('--out', client === 'cn' ? NEXT_DIR : GLOBAL_DIR);
  const now = arg('--now') ? Math.floor(Date.parse(arg('--now')) / 1000) : Math.floor(Date.now() / 1000);
  const readJson = (file, fallback) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback);
  const readRows = name => readJson(path.join(dir, `${name}.json`), []);

  const activity = excel(client, 'activity_table');
  // Global: the season that has started there. CN: the newest it has, which is what Global
  // gets next.
  const season = client === 'cn' ? newestSeason(activity) : startedSeason(activity, now);
  if (!season) throw new Error(`${client}: activity_table has no Stronghold season${client === 'en' ? ' that has started' : ''}`);
  const day = t => new Date(t * 1000).toISOString().slice(0, 10);
  console.log(`  ${client} season ${seasonLabel(season)} -- ${season.name}, from ${day(season.start)}`);

  const handbook = excel(client, 'enemy_handbook_table').enemyData ?? {};
  const levelEnemies = (levelId) => {
    try {
      return (JSON.parse(readFileSync(gamedata(client, `levels/${levelId.toLowerCase()}.json`), 'utf8')).enemyDbRefs ?? []).map(r => r.id);
    } catch {
      return [];
    }
  };
  const tables = { activity, characters: excel(client, 'character_table'), ranges: excel(client, 'range_table'), handbook, levelEnemies };
  const english = client === 'cn'
    ? { activity: excel('en', 'activity_table'), characters: excel('en', 'character_table'), handbook: excel('en', 'enemy_handbook_table').enemyData ?? {} }
    : {};
  // Hand-written fields come from Global's records, so both sets carry the same ones; the
  // CN set's own earlier rows fill in what Global's lack (a new operator's role, once given).
  const keptFrom = name => {
    const own = readRows(name);
    if (client !== 'cn') return own;
    return [...readJson(path.join(GLOBAL_DIR, `${name}.json`), []), ...own];
  };
  const kept = { operators: keptFrom('stronghold_operators'), items: keptFrom('items'), strategies: keptFrom('strategies') };

  const { records, missing, unnamed, unknownEnemies } = buildStrongholdSeason({
    client,
    season,
    tables,
    english,
    accountMap: readJson('data/game-account-map.json', {}).chars ?? {},
    kept,
    provisional: client === 'cn' ? readJson(PROVISIONAL, {}) : {},
    enemiesIndex: readJson('public/enemies-index.json', []),
  });

  if (!records.items.length || !records.stronghold_operators.length || !records.alliances.length) {
    throw new Error('Incomplete Stronghold season ' + seasonLabel(season));
  }
  mkdirSync(dir, { recursive: true });
  for (const [name, [key, compare]] of Object.entries(FILES)) {
    const rows = records[name];
    report(console.log, `${dir}/${name}.json`, rows, readRows(name), key, compare);
    writeFileSync(path.join(dir, `${name}.json`), `${JSON.stringify(rows, null, 2)}\n`);
  }
  writeFileSync(path.join(dir, 'season.json'), `${JSON.stringify(records.season, null, 2)}\n`);

  const unroled = records.stronghold_operators.filter(o => !o.role.length);
  if (unroled.length) console.log(`\n  no editorial role yet: ${unroled.map(o => o.operator).join(', ')}`);
  const unpriced = records.items.filter(i => i.price == null);
  if (unpriced.length) console.log(`  no price: ${unpriced.map(i => i.name).join(', ')}`);
  const unmarked = records.tactical_decisions.filter(d => !d.affects);
  if (unmarked.length) console.log(`  no category: ${unmarked.map(d => d.name).join(', ')}`);
  if (unknownEnemies.length) console.log(`  no enemy index entry for: ${unknownEnemies.join(', ')}`);
  const noArt = records.bosses.filter(b => !b.icon);
  if (noArt.length) console.log(`  no boss portrait for: ${noArt.map(b => b.name).join(', ')}`);
  const ops = records.stronghold_operators;
  const producers = ops.filter(o => o.stacks.length);
  const consumers = ops.filter(o => !o.stacks.length && o.spends.length);
  const unread = ops.filter(o => !o.stacks.length && !consumers.includes(o) && /stack/i.test(o.base_attribute || ''));
  console.log(`  ${producers.length} add stacks, ${consumers.length} only spend them, ${ops.length - producers.length - consumers.length} neither`);
  if (unread.length) console.log(`  says "stack" but could not be read: ${unread.map(o => o.operator).join(', ')}`);
  if (client === 'cn') {
    const provisional = Object.values(records).filter(Array.isArray).flat().filter(r => r.provisional).length;
    console.log(`  ${provisional} rows use provisional English`);
    if (unnamed.length) console.log(`  no English name: ${unnamed.join('; ')}`);
    if (missing.length) console.log(`  ${missing.length} CN lines have no English in ${PROVISIONAL} (kept in CN)`);
  }
  return { missing, unnamed };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { missing } = main(process.argv.slice(2));
  if (process.env.STRONGHOLD_MISSING_OUT) writeFileSync(process.env.STRONGHOLD_MISSING_OUT, `${JSON.stringify(missing, null, 2)}\n`);
}
