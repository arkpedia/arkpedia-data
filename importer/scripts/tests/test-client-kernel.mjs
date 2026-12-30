import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { reviewCompleteness } from '../content/check-completeness.mjs';
import { readOperatorRecords } from '../sync/sync-kernel-pool.mjs';
import { checkBannerRecords, validateBannerLineups } from '../content/banner-integrity.mjs';
import { stageSelection } from '../content/run-stage.mjs';
import { syncClientKernel } from '../sync/sync-client-kernel.mjs';
import { ADDED, KERNEL, STANDARD } from '../sync/kernel-pool.mjs';
import { REMOVED, planClientKernel } from '../sync/client-kernel.mjs';

const departure = '2027-01-15T04:00:00-07:00';
const arrival = '2027-01-26T04:00:00-07:00';
const wiki = (tiers = '|6star = Six\n|5star = Five') => `==Updates (Global)==
From Standard #184, the following Operators are removed from Standard Headhunting and added to Kernel Headhunting: {{Operator list
${tiers}}}
==List==
{{Banners_cell
|type = standard
|no = 184
|start = 2027/01/15 04:00:00}}`;

const six = 'char_101_six', five = 'char_201_five', four = 'char_301_four', old = 'char_999_old';
const clientPath = '.cache/upstream/en-gamedata/en/gamedata/excel/';
const notice = { url: 'https://www.arknights.global/news/9999', id: 9999,
  lines: ['After January 26, 2027, 04:00 (UTC-7), certain Operators will be added in [Kernel Headhunting].', '★★★★: Four'] };

async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kernel-stage-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const importer = path.join(root, 'importer');
  fs.mkdirSync(importer);
  fs.mkdirSync(path.join(root, 'source/data'), { recursive: true });
  fs.symlinkSync('../source/data', path.join(importer, 'data'));
  const save = (file, value) => {
    fs.mkdirSync(path.dirname(path.join(importer, file)), { recursive: true });
    fs.writeFileSync(path.join(importer, file), JSON.stringify(value));
  };
  const read = file => JSON.parse(fs.readFileSync(path.join(importer, file)));
  const files = {}, items = {}, characters = {}, gachaPoolClient = [], banners = [];
  for (const [id, name, rarity] of [[old, 'Old', 3], [six, 'Six', 6], [five, 'Five', 5], [four, 'Four', 4]]) {
    files[id] = 'data/operators-' + rarity + 'star/' + name + '.json';
    save(files[id], { internalName: id, name, rarity, characterInfo: { 'Release Date': '2024/01/03', [ADDED]: 'N/A' },
      howToObtain: { [KERNEL]: id === old ? 'Yes' : 'No', [STANDARD]: 'Yes', 'Standard Addition Date': '2024-01-17T04:00:00-07:00' } });
    characters[id] = { name, rarity: 'TIER_' + rarity };
  }
  function token(id) {
    const itemId = characters[id].classicPotentialItemId = 'class_p_' + id;
    items[itemId] = { name: characters[id].name + "'s Kernel Token", itemId, rarity: characters[id].rarity };
  }
  function pool(id, type, start, dynMeta = null) {
    const openTime = Date.parse(start) / 1000;
    gachaPoolClient.push({ gachaPoolId: id, gachaRuleType: type, openTime, endTime: openTime + 14 * 86400 - 1, dynMeta });
    banners.push({ globalPoolId: id, name: type === 'DOUBLE' ? (id.endsWith('_8') ? 'Standard Pool #183 (Global)' : 'Standard Pool #184 (Global)') : 'Kernel ' + id,
      global_window: { startAt: start }, lineupSource: 'pending', pull_type: type === 'DOUBLE' ? 'standard' : 'kernel',
      six_stars: [], five_stars: [], four_stars: [], rate_up_six_stars: [] });
  }
  const regions = {};
  const run = async (text = '', date = '2027-01-13') => {
    save(clientPath + 'character_table.json', characters);
    save(clientPath + 'item_table.json', { items });
    save(clientPath + 'gacha_table.json', { gachaPoolClient });
    save('data/headhunting_banners.json', banners);
    for (const [region, local] of Object.entries(regions)) {
      const prefix = clientPath.replace('/en/', '/' + region + '/');
      save(prefix + 'character_table.json', local.characters);
      save(prefix + 'item_table.json', { items: local.items });
      save(prefix + 'gacha_table.json', { gachaPoolClient: local.pools });
    }
    const readNotices = async ({ region }) => regions[region].notices;
    return syncClientKernel(importer, { now: new Date(date), readNotices, readText: async page => page.endsWith('2027') ? text : '' });
  };
  const pin = key => save('data/upstream.lock.json', { version: 1, repositories: { 'ArknightsAssets/ArknightsGamedata': { commit: key.repeat(40) } } });
  const selected = ['official-news', 'recurring-banners', 'kernel-pool', 'upstream-en', 'pin-upstream'];
  save('data/stage-report.json', { selected, stages: selected.map(stage => ({ stage, status: 'ok' })) });
  save('data/quarantine.json', { version: 1, entries: [] });
  fs.mkdirSync(path.join(importer, 'data/official-news/global'), { recursive: true });
  token(old);
  pool('CLASSIC_DOUBLE_EN_43_0_2', 'CLASSIC_DOUBLE', '2027-01-12T04:00:00-07:00');
  pool('DOUBLE_EN_43_0_9', 'DOUBLE', departure);
  for (const region of ['jp', 'kr']) {
    const local = regions[region] = { notices: { moves: [], problems: [] }, characters: structuredClone(characters), items: {}, pools: [] };
    const code = region.toUpperCase();
    for (const character of Object.values(local.characters)) character.name = code + character.name;
    local.token = id => {
      const character = local.characters[id];
      const itemId = character.classicPotentialItemId = 'class_p_' + id;
      local.items[itemId] = { itemId, rarity: character.rarity,
        name: character.name + (region === 'jp' ? 'の印（中堅）' : '의 커널 증표') };
    };
    local.pool = (type, date, n = 1, dynMeta = null) => {
      const openTime = Date.parse(date + 'T04:00:00+09:00') / 1000;
      local.pools.push({ gachaPoolId: type + '_' + code + '_44_0_' + n, gachaRuleType: type,
        openTime, endTime: openTime + 14 * 86400 - 1, dynMeta });
    };
    local.move = (type, date, ...ids) => local.notices.moves.push({ banner: { type }, day: date.replaceAll('-', '/'),
      source: region === 'jp' ? 'https://www.arknights.jp/news/9999' : 'https://cafe.naver.com/f-e/cafes/29703924/articles/9999',
      operators: ids.map(id => ({ name: local.characters[id].name, rarity: read(files[id]).rarity })) });
    local.token(old);
    local.pool('CLASSIC_DOUBLE', '2027-01-12');
  }
  pin('a');
  assert.deepEqual(await run(), { moved: [], held: [] });
  pin('b');
  return { root, regions, save, read, pin, run, pool, items, token, files, gachaPoolClient, op: id => read(files[id]),
    receipt: () => read('data/kernel-pool.json'), validate: () => checkBannerRecords(root, { importing: true }) };
}

test('banner selections include pin, EN client and Kernel reconciliation without expanding unrelated runs', () => {
  for (const stage of ['official-news', 'recurring-banners', 'kernel-pool', 'catalogue', 'announced-windows']) {
    const selected = stageSelection(process.cwd(), stage);
    for (const name of ['pin-upstream', 'upstream-en', 'official-news', 'recurring-banners', 'kernel-pool']) assert.ok(selected.has(name));
  }
  assert.equal(stageSelection(process.cwd(), 'lyrics').has('kernel-pool'), false);
});

test('one client delta, different departure and arrival, 4★ remains Standard and replay writes nothing', async t => {
  const f = await fixture(t);
  const oldRecord = f.op(old), before = f.op(four);
  [six, five, four].forEach(f.token);
  f.pool('FESCLASSIC_EN_44_0_1', 'FESCLASSIC', arrival, { rarityPickCharDict: { TIER_6: [six], TIER_5: [five] } });
  assert.deepEqual(await f.run(wiki()), { moved: [six, five, four].map(id => f.op(id).name), held: [] });
  assert.deepEqual(f.op(old), oldRecord);
  assert.deepEqual(f.op(four), { ...before, howToObtain: { ...before.howToObtain, [ADDED]: arrival, [KERNEL]: 'Yes',
    'JP Kernel Headhunting': 'No', 'JP Standard Headhunting': 'Yes', 'KR Kernel Headhunting': 'No', 'KR Standard Headhunting': 'Yes' } });
  for (const id of [five, six]) {
    const record = f.op(id);
    assert.equal(record.howToObtain[STANDARD], 'No');
    assert.equal(record.howToObtain[REMOVED], departure);
    assert.equal(record.howToObtain[ADDED], arrival);
    assert.equal(record.characterInfo[ADDED], '2027/01/15');
  }
  const receipt = f.receipt();
  assert.deepEqual(receipt.adopted[four].cohort, [six, five]);
  f.pin('c');
  assert.deepEqual(await f.run(wiki(), '2027-02-01'), { moved: [], held: [] });
  assert.deepEqual(f.receipt(), receipt);
  f.validate();
  checkBannerRecords(f.root);
  const changed = f.op(four);
  delete changed.howToObtain[ADDED];
  f.save(f.files[four], changed);
  assert.throws(f.validate, /transfer fields/);
  assert.throws(() => checkBannerRecords(f.root), /transfer fields/);
});

test('preloaded standalone token stays pending across rotations and the offline publish gate, then dated EN evidence resolves it', async t => {
  const f = await fixture(t);
  f.token(four);
  assert.match((await f.run()).held[0].reason, /verified Kernel opening/);
  f.validate();
  f.pin('c');
  f.pool('CLASSIC_DOUBLE_EN_44_0_1', 'CLASSIC_DOUBLE', arrival);
  assert.equal((await f.run()).moved.length, 0);
  assert.equal(f.op(four).howToObtain[KERNEL], 'No');
  f.validate();
  f.save('data/official-news/global/9999.json', notice);
  assert.deepEqual(await f.run('', '2027-02-13'), { moved: ['Four'], held: [] });
  assert.equal(f.op(four).howToObtain[ADDED], arrival);
  assert.deepEqual(f.receipt().pending, {});
  assert.deepEqual(f.read('data/quarantine.json').entries, []);
  f.validate();
});

test('a later unrelated 6★ token and its rotation cannot adopt an older 4★ token', async t => {
  const f = await fixture(t);
  f.token(four);
  await f.run();
  f.pin('c');
  f.token(six);
  f.pool('CLASSIC_DOUBLE_EN_44_0_1', 'CLASSIC_DOUBLE', arrival, { main6RarityCharId: six });
  assert.deepEqual((await f.run(wiki('|6star = Six'))).moved, ['Six']);
  assert.equal(f.op(four).howToObtain[KERNEL], 'No');
  f.validate();
});

test('missing Standard evidence retries without losing the batch, blocks on deadline and recovers after a late wiki update', async t => {
  const f = await fixture(t);
  [six, five, four].forEach(f.token);
  f.pool('CLASSIC_DOUBLE_EN_44_0_1', 'CLASSIC_DOUBLE', arrival, { main6RarityCharId: six });
  const result = await f.run(wiki('|6star = Six'));
  assert.deepEqual(result.moved, ['Six', 'Four']);
  assert.match(result.held[0].reason, /dated Standard removal/);
  assert.equal(f.op(five).howToObtain[STANDARD], 'Yes');
  f.validate();
  f.pin('c');
  await f.run('', '2027-01-27');
  assert.throws(f.validate, /dated Standard removal/);
  assert.deepEqual(await f.run(wiki(), '2027-01-28'), { moved: ['Five'], held: [] });
  assert.equal(f.op(five).howToObtain[ADDED], arrival);
  f.validate();
});

test('an announced departure can precede client shipment, but a broken token never changes records', async t => {
  const f = await fixture(t);
  const before = f.receipt();
  const text = wiki('|6star = Six');
  assert.match((await f.run(text)).held[0].reason, /missing matching EN Kernel token/);
  f.validate();
  f.token(six);
  f.items['class_p_' + six].itemId = 'class_p_' + old;
  f.pool('CLASSIC_DOUBLE_EN_44_0_1', 'CLASSIC_DOUBLE', arrival, { main6RarityCharId: six });
  assert.match((await f.run(text)).held[0].reason, /disagree/);
  assert.deepEqual(f.receipt(), before);
  assert.throws(f.validate, /disagree/);
  assert.equal(f.op(six).howToObtain[KERNEL], 'No');
  f.token(six);
  assert.deepEqual((await f.run(text)).moved, ['Six']);
  f.validate();
});

test('two explicitly dated notices can resolve a first run with no previous client snapshot', async t => {
  const f = await fixture(t);
  fs.unlinkSync(path.join(f.root, 'source/data/kernel-pool.json'));
  f.token(six);
  f.pool('CLASSIC_DOUBLE_EN_44_0_1', 'CLASSIC_DOUBLE', arrival, { main6RarityCharId: six });
  assert.equal((await f.run()).moved.length, 0);
  f.save('data/official-news/global/9999.json', { ...notice, lines: [
    'From January 15, 2027, 04:00 (UTC-7), the following Operators will be removed from [Standard Headhunting].',
    '★★★★★★: Six', notice.lines[0], '★★★★★★: Six',
  ] });
  assert.deepEqual((await f.run()).moved, ['Six']);
  assert.equal(f.op(six).howToObtain[ADDED], arrival);
  assert.equal(f.op(six).howToObtain[REMOVED], departure);
  f.validate();
});

test('a late multi-patch delta does not backdate a 4★ token to the oldest available rotation', async t => {
  const f = await fixture(t);
  [six, four].forEach(f.token);
  f.pool('CLASSIC_DOUBLE_EN_44_0_1', 'CLASSIC_DOUBLE', arrival, { main6RarityCharId: six });
  f.pool('CLASSIC_DOUBLE_EN_45_0_1', 'CLASSIC_DOUBLE', '2027-02-09T04:00:00-07:00');
  const result = await f.run(wiki('|6star = Six'), '2027-02-10');
  assert.deepEqual(result.moved, []);
  assert.equal(f.op(four).howToObtain[KERNEL], 'No');
  assert.throws(f.validate, /verified Kernel opening/);
});

test('a dated 4★ adjustment outranks a cohort, including before its client window ships', async t => {
  const f = await fixture(t);
  [six, four].forEach(f.token);
  f.pool('CLASSIC_DOUBLE_EN_44_0_1', 'CLASSIC_DOUBLE', arrival, { main6RarityCharId: six });
  f.save('data/official-news/global/9999.json', { ...notice, lines: [notice.lines[0].replace('January 26', 'February 9'), '★★★★: Four'] });
  assert.deepEqual((await f.run(wiki('|6star = Six'))).moved, ['Six']);
  assert.equal(f.op(four).howToObtain[KERNEL], 'No');
  f.validate();
  fs.unlinkSync(path.join(f.root, 'source/data/official-news/global/9999.json'));
  assert.deepEqual((await f.run()).moved, []);
  const later = '2027-02-09T04:00:00-07:00';
  f.pool('CLASSIC_DOUBLE_EN_44_0_2', 'CLASSIC_DOUBLE', later);
  assert.deepEqual((await f.run()).moved, ['Four']);
  assert.equal(f.op(four).howToObtain[ADDED], later);
  f.validate();
  f.save('data/official-news/global/9999.json', { ...notice, lines: [notice.lines[0].replace('January 26', 'February 23'), '★★★★: Four'] });
  assert.match((await f.run()).held[0].reason, /conflicts with reviewed/);
  assert.throws(f.validate, /conflicts with reviewed/);
});

test('all featured operators must have matching Kernel tokens and an admission no later than their first feature', async t => {
  const f = await fixture(t);
  f.pool('CLASSIC_DOUBLE_EN_44_0_1', 'CLASSIC_DOUBLE', arrival, { main6RarityCharId: six });
  assert.match((await f.run()).held[0].reason, /featured operator has no Kernel token/);
  assert.throws(f.validate, /no Kernel token/);
  f.token(six);
  f.save('data/official-news/global/9999.json', { ...notice, lines: [notice.lines[0].replace('January 26', 'February 9'), '★★★★★★: Six'] });
  await f.run(wiki('|6star = Six'));
  assert.throws(f.validate, /Kernel rotation and dated transfer disagree|featured before Kernel admission/);
});

test('October 2026 permit and Locating in post 4814 check independently of the two simulator instants', () => {
  const root = new URL('../../', import.meta.url).pathname;
  const read = file => JSON.parse(fs.readFileSync(path.join(root, 'data', file)));
  const posts = [read('official-news/global/4814.json')];
  const banners = read('headhunting_banners.json');
  const operators = readOperatorRecords(root).map(f => f.record);
  const oldPool = 'CLASSIC_DOUBLE_EN_41_0_4', newPool = 'FESCLASSIC_EN_42_0_1';
  const pool = (gachaPoolId, gachaRuleType) => {
    const b = banners.find(row => row.globalPoolId === gachaPoolId);
    return { gachaPoolId, gachaRuleType, openTime: Date.parse(b.global_window.startAt) / 1000,
      endTime: Date.parse(b.global_window.endAt) / 1000 - 1 };
  };
  const lookup = name => operators.find(op => op.name === name).internalName;
  const locating = banners.find(b => b.globalPoolId === newPool);
  const gachaTable = { gachaPoolClient: [pool(oldPool, 'CLASSIC_DOUBLE'), pool('DOUBLE_EN_41_0_9', 'DOUBLE'),
    { ...pool(newPool, 'FESCLASSIC'), dynMeta: { rarityPickCharDict: {
      TIER_6: locating.six_stars.map(lookup), TIER_5: locating.five_stars.map(lookup) } } }] };
  const previous = { version: 1, through: oldPool, tokens: [], pending: {}, adopted: {} };
  const characters = {}, items = {}, transfer = [];
  for (const op of operators.filter(op => op.howToObtain?.[KERNEL] === 'Yes')) {
    const id = op.internalName, token = 'class_p_' + id;
    characters[id] = { classicPotentialItemId: token, rarity: 'TIER_' + op.rarity };
    items[token] = { itemId: token, name: op.name + "'s Kernel Token", rarity: characters[id].rarity };
    if (op.characterInfo[ADDED] !== '2026/10/09') { previous.tokens.push(id); continue; }
    transfer.push({ name: op.name, rarity: op.rarity });
    op.howToObtain[STANDARD] = 'Yes';
    op.howToObtain[KERNEL] = 'No';
    op.characterInfo[ADDED] = 'N/A';
  }
  assert.equal(transfer.length, 14);
  const moves = [{ day: '2026/10/09', banner: { type: 'standard', label: 'Standard Pool #177' },
    operators: transfer, source: 'Headhunting/Banners/2026' }];
  const plan = planClientKernel({ operators, characters, items, gachaTable, moves, previous, banners, posts,
    pin: 'a'.repeat(40), now: new Date('2026-10-14T20:00Z') });
  assert.deepEqual(plan.errors, []);
  assert.equal(plan.changes.length, 14);
  for (const { op, next } of plan.changes) {
    Object.assign(op, next);
    assert.equal(op.howToObtain[REMOVED], '2026-10-09T04:00:00-07:00');
    assert.equal(op.howToObtain[ADDED], '2026-10-20T04:00:00-07:00');
  }
  assert.deepEqual(validateBannerLineups({ operators, banners, posts }), []);
  const completeness = () => reviewCompleteness({ now: new Date('2026-10-14T20:00Z'), operators, officialNews: posts, inventory: { operators: [], skins: [] },
    skins: [], banners: [], events: [], eventStores: { events: {} }, eventRewards: { events: {} }, assets: new Set(),
    skinWindows: [], stageEnemies: new Map(), enemyRecords: new Map(), enemyIndex: new Set(), materials: { order: [] },
    mappedStages: [], palettes: new Set() }).quarantine.filter(q => /Transfer Permit|Kernel Locating/.test(q.reason));
  assert.deepEqual(completeness(), []);
  plan.changes.find(({ op }) => op.name === 'Goldenglow').op.characterInfo[ADDED] = '2026/10/21';
  assert.ok(completeness().length);
});

test('a late Standard transfer outside the verified cohort window fails identically after the pending receipt is saved', async t => {
  const f = await fixture(t);
  [six, five, four].forEach(f.token);
  f.pool('DOUBLE_EN_43_0_8', 'DOUBLE', '2027-01-01T04:00:00-07:00');
  f.pool('CLASSIC_DOUBLE_EN_44_0_1', 'CLASSIC_DOUBLE', arrival, { main6RarityCharId: six });
  const text = wiki().replaceAll('184', '183').replace('01/15', '01/01');
  const first = await f.run(text);
  assert.equal(first.held.filter(issue => /dated transfer disagree/.test(issue.reason)).length, 2);
  assert.deepEqual((await f.run()).moved, ['Four']);
  const delayed = await f.run(text);
  assert.deepEqual(delayed.held, first.held);
  assert.throws(f.validate, /dated transfer disagree/);
});

test('JP notice before preload, KR first live, then different JP and EN resets without regional fallback', async t => {
  const f = await fixture(t);
  const { jp, kr } = f.regions;
  const before = f.op(four);
  jp.move('kernel', '2027-02-09', four, six);
  jp.move('standard', '2027-01-29', six);
  assert.equal((await f.run()).held.length, 3);
  assert.deepEqual(f.op(four), before);
  f.validate();
  jp.notices.moves = []; // Evidence survives its disappearance from a rolling list.
  [six, four].forEach(kr.token);
  kr.pool('CLASSIC_DOUBLE', '2027-01-26', 2, { main6RarityCharId: six });
  kr.move('kernel', '2027-01-26', four, six);
  assert.deepEqual((await f.run()).moved, ['Four', 'Six']);
  const krOnly = f.op(six).howToObtain;
  assert.equal(krOnly['KR Kernel Headhunting'], 'Yes');
  assert.equal(krOnly['KR Standard Headhunting'], 'Yes');
  assert.equal(krOnly['KR Kernel Addition Date'], '2027-01-26T04:00:00+09:00');
  assert.equal(krOnly['JP Kernel Headhunting'], 'No');
  assert.equal(krOnly['JP Kernel Addition Date'], undefined);
  assert.equal(krOnly[KERNEL], 'No');
  assert.equal(krOnly[STANDARD], 'Yes');
  f.validate();
  kr.pool('DOUBLE', '2027-01-15');
  kr.move('standard', '2027-01-15', six);
  jp.pool('DOUBLE', '2027-01-29');
  await f.run();
  const departures = f.op(six).howToObtain;
  assert.equal(departures['JP Standard Removal Date'], '2027-01-29T04:00:00+09:00');
  assert.equal(departures['KR Standard Removal Date'], '2027-01-15T04:00:00+09:00');
  assert.equal(departures['JP Standard Headhunting'], 'No');
  assert.equal(departures['KR Standard Headhunting'], 'No');
  assert.equal(departures['JP Kernel Headhunting'], 'No');
  f.validate();
  jp.pool('FESCLASSIC', '2027-02-09');
  [six, four].forEach(jp.token);
  assert.deepEqual((await f.run()).held, []);
  [six, four].forEach(f.token);
  f.pool('CLASSIC_DOUBLE_EN_44_0_1', 'CLASSIC_DOUBLE', arrival, { main6RarityCharId: six });
  await f.run(wiki('|6star = Six'));
  for (const id of [six, four]) {
    const row = f.op(id).howToObtain;
    assert.equal(row[ADDED], arrival);
    assert.equal(row['KR Kernel Addition Date'], '2027-01-26T04:00:00+09:00');
    assert.equal(row['JP Kernel Addition Date'], '2027-02-09T04:00:00+09:00');
    for (const prefix of ['', 'JP ', 'KR ']) {
      assert.equal(row[prefix + KERNEL], 'Yes');
      assert.equal(row[prefix + STANDARD], id === four ? 'Yes' : 'No');
      if (id === four) assert.equal(row[prefix + REMOVED], undefined);
    }
  }
  f.validate();
  checkBannerRecords(f.root);
  const receipt = f.receipt();
  f.pin('c');
  assert.deepEqual(await f.run('', '2027-02-10'), { moved: [], held: [] });
  assert.deepEqual(f.receipt(), receipt);
  const changed = f.op(four);
  changed.howToObtain['KR Kernel Addition Date'] = arrival;
  f.save(f.files[four], changed);
  assert.throws(f.validate, /KR Kernel Addition Date/);
  assert.throws(() => checkBannerRecords(f.root), /KR Kernel Addition Date/);
});

test('EN-first transfer cannot supply a regional entry, and JP can confirm during a KR outage', async t => {
  const f = await fixture(t);
  const { jp, kr } = f.regions;
  [four, six].forEach(f.token);
  f.pool('CLASSIC_DOUBLE_EN_44_0_1', 'CLASSIC_DOUBLE', arrival, { main6RarityCharId: six });
  await f.run(wiki('|6star = Six'));
  kr.notices.unavailable = true;
  jp.token(four);
  jp.pool('CLASSIC_DOUBLE', '2027-01-26', 2);
  assert.equal((await f.run()).held.length, 2);
  assert.equal(f.op(four).howToObtain['JP Kernel Headhunting'], 'No');
  jp.move('kernel', '2027-01-26', four);
  assert.deepEqual((await f.run()).moved, ['Four']);
  assert.equal(f.op(four).howToObtain['JP Kernel Headhunting'], 'Yes');
  assert.equal(f.op(four).howToObtain['KR Kernel Headhunting'], 'No');
  f.validate();
  kr.notices.unavailable = false;
  kr.move('kernel', '2027-02-09', four);
  kr.token(four);
  kr.pool('CLASSIC_DOUBLE', '2027-02-09', 2);
  assert.deepEqual((await f.run()).held, []);
  assert.equal(f.op(four).howToObtain['KR Kernel Addition Date'], '2027-02-09T04:00:00+09:00');
  f.validate();
});

test('unknown, contradictory or cross-server regional evidence never publishes, and correcting it retries', async t => {
  const f = await fixture(t);
  const { jp, kr } = f.regions;
  const prior = f.receipt();
  kr.token(four);
  kr.pool('CLASSIC_DOUBLE', '2027-01-26', 2);
  kr.move('kernel', '2027-01-26', four);
  const notice = kr.notices.moves[0];
  const original = structuredClone(notice);
  for (const bad of [{ source: 'https://www.arknights.jp/news/9999' },
    { operators: [{ name: jp.characters[four].name, rarity: 4 }] },
    { operators: [{ name: kr.characters[four].name, rarity: 6 }] },
    { banner: { type: 'standard' } }]) {
    kr.notices.moves[0] = { ...original, ...bad };
    assert.deepEqual((await f.run()).moved, []);
    assert.deepEqual(f.receipt(), prior);
    assert.throws(f.validate, /Banner lineup validation failed/);
  }
  kr.notices.moves[0] = original;
  kr.items['class_p_' + four].itemId = 'class_p_' + old;
  assert.match((await f.run()).held[0].reason, /disagree/);
  kr.token(four);
  assert.deepEqual((await f.run()).moved, ['Four']);
  f.validate();
  kr.move('kernel', '2027-02-09', four);
  assert.match((await f.run()).held[0].reason, /conflicting/);
  assert.throws(f.validate, /conflicting/);
  assert.equal(f.op(four).howToObtain['KR Kernel Addition Date'], '2027-01-26T04:00:00+09:00');
});

test('featured JP preload without a dated local notice blocks only at opening and recovers on a late notice', async t => {
  const f = await fixture(t);
  const { jp } = f.regions;
  jp.token(six);
  jp.pool('CLASSIC_DOUBLE', '2027-01-26', 2, { main6RarityCharId: six });
  assert.match((await f.run()).held[0].reason, /awaiting a dated regional/);
  f.validate();
  await f.run('', '2027-01-25T19:00Z');
  assert.throws(f.validate, /already featured/);
  jp.move('kernel', '2027-01-26', six);
  assert.deepEqual((await f.run('', '2027-01-29')).moved, ['Six']);
  f.validate();
  const bad = f.receipt();
  bad.regions.jp.records[six].kernel.pool = 'CLASSIC_DOUBLE_KR_44_0_2';
  f.save('data/kernel-pool.json', bad);
  assert.throws(() => checkBannerRecords(f.root), /mismatched kernel/);
  fs.unlinkSync(path.join(f.root, 'source/data/kernel-pool.json'));
  assert.throws(() => checkBannerRecords(f.root), /Missing or invalid regional Kernel receipt/);
});

test('a rechecked source cannot silently drop a pending or accepted operator while leaving another tier intact', async t => {
  const f = await fixture(t);
  const { kr } = f.regions;
  kr.move('kernel', '2027-01-26', four, five);
  const full = structuredClone(kr.notices.moves[0]);
  await f.run();
  kr.pool('CLASSIC_DOUBLE', '2027-01-26', 2);
  [four, five].forEach(kr.token);
  kr.notices.moves[0].operators.pop();
  assert.match((await f.run()).held[0].reason, /missing from rechecked/);
  assert.throws(f.validate, /missing from rechecked/);
  kr.notices.moves[0] = full;
  assert.equal((await f.run()).moved.length, 2);
  kr.notices.checkedSources = [full.source];
  kr.notices.moves = [];
  assert.match((await f.run()).held[0].reason, /missing from rechecked/);
  assert.throws(f.validate, /missing from rechecked/);
});
