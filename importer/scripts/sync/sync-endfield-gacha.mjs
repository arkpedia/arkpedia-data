// Arknights: Endfield's headhunting and weapon issue pools, with the game's own odds and guarantees.
//
// The gacha simulator (the app's /endfield/gacha-simulator) pulls from these. Everything here is
// read from the game's tables at the same EndfieldData commit as the roster; which banner is open,
// and when, is data/endfield-events.json. docs/importer.md ("Endfield gacha pools") has the rules.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { pinnedRef } from '../content/pin-upstream.mjs';
import { readTables, UPSTREAM_REPO } from './sync-endfield-tier-list.mjs';

export const FILE = 'data/endfield-gacha.json';
const TABLES = ['GachaCharPoolTypeTable', 'GachaCharPoolTable', 'GachaCharPoolContentTable',
  'GachaWeaponPoolTypeTable', 'GachaWeaponPoolTable', 'GachaWeaponPoolContentTable'];
// The game's type numbers, as the official notices name them. The beginner, Basic and one-time Special
// banners have rules of their own and are not simulated.
const HEADHUNTING = { 0: 'Chartered Headhunting', 4: 'RE-Factor Headhunting' };
const ISSUE = { 0: 'Arsenal Issue', 1: 'RE-Factor Issue' };
const STARS = { 6: 'six', 5: 'five', 4: 'four' };

const count = (value, name) => {
  if (!Number.isInteger(value) || value < 1) throw new Error(`Endfield gacha: ${name} is ${value}`);
  return value;
};
function rates(type) {
  const values = [type.star6BaseRate, type.star5BaseRate, type.star4BaseRate];
  if (values.reduce((sum, value) => sum + value, 0) !== 1_000_000) throw new Error(`Endfield gacha: rates of type ${type.type} do not add up: ${values}`);
  return { six: values[0] / 1e6, five: values[1] / 1e6, four: values[2] / 1e6 };
}

/** A pool's ids by rarity, each once. Its rate-up (`up`) is the first of the 6★ and the only one guaranteed. */
function pool(id, list, up, key, known) {
  const result = { six: [], five: [], four: [] };
  for (const item of list) {
    const stars = STARS[item.starLevel];
    if (!stars) throw new Error(`Endfield gacha: ${id} has a ${item.starLevel}★`);
    if (!known.has(item[key])) throw new Error(`Endfield gacha: ${id} has ${item[key]}, which is not in the records`);
    if (known.get(item[key]) !== item.starLevel) throw new Error(`Endfield gacha: ${item[key]} is not ${item.starLevel}★ in the records`);
    if (item.isHardGuaranteeItem !== (item[key] === up)) throw new Error(`Endfield gacha: ${id} guarantees ${item[key]}`);
    if (result[stars].includes(item[key])) throw new Error(`Endfield gacha: ${id} lists ${item[key]} twice`);
    result[stars].push(item[key]);
  }
  if (!result.six.includes(up) || Object.values(result).some(ids => !ids.length)) throw new Error(`Endfield gacha: ${id} is incomplete`);
  return result;
}

/** The weight of the rate-up among its 6★, where the table gives weights: 20 of 80 for a weapon. */
function upShare(id, list, up) {
  const six = list.filter(item => item.starLevel === 6);
  const others = list.filter(item => item.itemId !== up);
  if (new Set(others.map(item => item.randomWeight)).size !== 1) throw new Error(`Endfield gacha: ${id} weighs its weapons unevenly`);
  return six.find(item => item.itemId === up).randomWeight / six.reduce((sum, item) => sum + item.randomWeight, 0);
}

/** The version a dated banner opened in, as its ID says ("special_1_7_1"). A weapon can be raised in two
 *  versions with different others beside it. A RE-Factor pool is one for every run, and has none. */
function version(id, kind) {
  const found = id.match(/_(\d+)_(\d+)_\d+$/);
  if (!found && !kind.startsWith('RE-Factor')) throw new Error(`Endfield gacha: ${id} names no version`);
  return found && { version: `${found[1]}.${found[2]}` };
}

const entries = table => Object.values(table).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));

export function buildGacha(tables, { operators, weapons }) {
  const operatorStars = new Map(operators.map(({ id, rarity }) => [id, rarity]));
  const weaponStars = new Map(weapons.map(({ id, rarity }) => [id, rarity]));
  const headhunting = {}, issue = {}, pools = [];

  for (const [number, kind] of Object.entries(HEADHUNTING)) {
    const type = tables.GachaCharPoolTypeTable[number];
    if (!type) throw new Error(`Endfield gacha: no ${kind}`);
    if (type.star6RatePromotePullCount.length !== 1 || type.star6RatePromoteValue.length !== 1) throw new Error(`Endfield gacha: the 6★ rate of ${kind} rises in steps`);
    headhunting[kind] = {
      rates: rates(type),
      /** From this pull without a 6★, its rate climbs by `rise` a pull. */
      risesAt: count(type.star6RatePromotePullCount[0], 'the rising pull'), rise: type.star6RatePromoteValue[0] / 1e6,
      fiveWithin: count(type.star5SoftGuarantee, 'the 5★ guarantee'), sixWithin: count(type.softGuarantee, 'the 6★ guarantee'),
      upWithin: count(type.hardGuarantee, 'the rate-up guarantee'),
      urgentAt: type.freeTenPullRewardPullCount.filter(Boolean),
      ...(type.testimonialPullCount && { dossierAt: type.testimonialPullCount }),
      tokenEvery: count(type.intervalAutoRewardPerPullCount, 'the token reward'),
    };
  }
  for (const [number, kind] of Object.entries(ISSUE)) {
    const type = tables.GachaWeaponPoolTypeTable[number];
    if (!type) throw new Error(`Endfield gacha: no ${kind}`);
    // Guarantees and rewards are counted in issues of ten.
    const issues = (value, name) => { if (value % 10) throw new Error(`Endfield gacha: ${name} is ${value}`); return count(value / 10, name); };
    const first = issues(type.intervalAutoRewardStartPullCount + type.intervalAutoRewardPerPullCount, 'the first reward');
    issue[kind] = {
      rates: rates(type), fiveWithin: count(type.star5SoftGuarantee, 'the 5★ guarantee'),
      sixWithinIssues: issues(type.softGuarantee, 'the 6★ guarantee'), upWithinIssues: issues(type.hardGuarantee, 'the rate-up guarantee'),
      /** The crate at `rewardAt`, then the rate-up weapon and the crate in turn every `rewardEvery`. */
      rewardAt: first, rewardEvery: issues(type.intervalAutoRewardPerPullCount, 'the reward step'),
    };
  }
  for (const entry of entries(tables.GachaCharPoolTable)) {
    const kind = HEADHUNTING[entry.type];
    if (!kind) continue;
    if (entry.upCharIds.length !== 1) throw new Error(`Endfield gacha: ${entry.id} raises ${entry.upCharIds.length} operators`);
    const [up] = entry.upCharIds;
    pools.push({ id: entry.id, kind, ...version(entry.id, kind), up, ...pool(entry.id, tables.GachaCharPoolContentTable[entry.id]?.list ?? [], up, 'charId', operatorStars) });
  }
  for (const entry of entries(tables.GachaWeaponPoolTable)) {
    // The constant issues share a type number with the dated ones and are not banners.
    if (!ISSUE[entry.type] || entry.id.startsWith('weaponbox_constant')) continue;
    if (entry.upWeaponIds.length !== 1) throw new Error(`Endfield gacha: ${entry.id} raises ${entry.upWeaponIds.length} weapons`);
    const [up] = entry.upWeaponIds;
    const list = tables.GachaWeaponPoolContentTable[entry.id]?.list ?? [];
    const contents = pool(entry.id, list, up, 'itemId', weaponStars);
    pools.push({ id: entry.id, kind: ISSUE[entry.type], ...version(entry.id, ISSUE[entry.type]), up, upShare: upShare(entry.id, list, up), ...contents });
  }
  for (const kind of [...Object.values(HEADHUNTING), ...Object.values(ISSUE)]) {
    if (!pools.some(entry => entry.kind === kind)) throw new Error(`Endfield gacha: no ${kind} pool`);
  }
  return { headhunting, issue, pools };
}

export async function syncEndfieldGacha({ root = process.cwd(), fetcher = fetch, env = process.env, dryRun = false } = {}) {
  const read = name => JSON.parse(fs.readFileSync(path.join(root, 'data', name), 'utf8'));
  const tables = await readTables(fetcher, pinnedRef(UPSTREAM_REPO, env), TABLES);
  const record = buildGacha(tables, { operators: read('endfield-tier-list.json').operators, weapons: read('endfield-reference.json').weapons });
  const file = path.join(root, FILE);
  const previous = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const text = JSON.stringify(record, null, 1) + '\n';
  if (!dryRun && text !== previous) {
    const temporary = `${file}.${process.pid}.tmp`;
    try { fs.writeFileSync(temporary, text); fs.renameSync(temporary, file); }
    finally { fs.rmSync(temporary, { force: true }); }
  }
  return record;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { pools } = await syncEndfieldGacha({ dryRun: process.argv.includes('--dry-run') });
  for (const kind of new Set(pools.map(pool => pool.kind))) console.log(`Endfield gacha, ${kind}: ${pools.filter(pool => pool.kind === kind).length} pools`);
}
