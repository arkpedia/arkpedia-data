import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { globalBannerPreview } from '../../lib/gacha/waitsForGlobal.mjs';
import { validateBannerLineups } from '../content/banner-integrity.mjs';
import { parseWikiRows, reconcileCalendars } from '../sync/catalogue-model.mjs';
import { globalBannerNotices, reconcileGlobalClientBanners } from '../sync/global-client-banners.mjs';
import { datedKernelMoves } from '../sync/kernel-pool.mjs';
import { readOperatorRecords } from '../sync/sync-kernel-pool.mjs';
import { readOfficialNews } from '../sync/sync-official-news.mjs';

const root = new URL('../../', import.meta.url).pathname;
const read = file => JSON.parse(fs.readFileSync(root + 'data/' + file));
const operators = readOperatorRecords(root).map(({ record }) => record);
const posts = readOfficialNews(root);
const records = read('headhunting_banners.json');
const fixture = globalPoolId => structuredClone(records.find(b => b.globalPoolId === globalPoolId));
const empty = { four_stars: [], five_stars: [], six_stars: [], rate_up_six_stars: [] };
const now = Date.parse('2026-12-29T19:00Z');

test('both banner templates parse and Standard moves with or without Pool resolve to the same date', () => {
  const page = `==Updates (Global)==
From Standard #177, the following Operators are removed from Standard Headhunting and added to Kernel Headhunting: {{Operator list
|6star = Lee
|5star = Blacknight}}
==List==
{{Banners_cell
|type = standard
|no = 177
|start = 2026/10/09 04:00:00}}`;
  const result = datedKernelMoves(page);
  assert.deepEqual(result.problems, []);
  assert.equal(result.moves[0].day, '2026/10/09');
  assert.equal(result.moves[0].operators.length, 2);
  assert.deepEqual(result, datedKernelMoves(page.replace('Standard #', 'Standard Pool #').replace('Banners_cell', 'Banners cell')));
});

test('EN notices repair exact historical runs, preserving disputed odds, dates and rerun identity', () => {
  const banners = ['LIMITED_EN_7_1_1', 'SINGLE_EN_27_0_1', 'NORM_EN_27_0_6', 'NORM_EN_13_1_1'].map(fixture);
  const [forget, gleams, joint, hill] = banners;
  forget.four_stars = ['Beehunter'];
  gleams.five_stars = ['Quercus', 'Vendela'];
  joint.five_stars = joint.five_stars.map(name => name === 'Aurora' ? 'Kafka' : name);
  const run = () => reconcileGlobalClientBanners({ banners, gachaTable: {}, posts, operators, now });
  assert.equal(run().changed, true);
  assert.deepEqual(forget.four_stars, ['Jackie']);
  assert.deepEqual(forget.rate_up_six_stars, []);
  assert.deepEqual(new Set(gleams.five_stars), new Set(['Kafka', 'Vendela']));
  assert.ok(joint.five_stars.includes('Aurora'));
  assert.deepEqual(hill.five_stars, ['Mulberry']);
  assert.equal(run().changed, false);
  assert.equal(globalBannerNotices(posts).find(n => n.source.endsWith('/5435')).name, 'DITHYRAMB UNENDING Rerun');
  gleams.six_stars = ['Aak'];
  assert.match(run().quarantine[0].reason, /headliner/);
  assert.deepEqual(gleams.six_stars, ['Aak']);
  assert.match(validateBannerLineups({ banners, operators, posts }).join(), /headliner/);
});

test('two successive CN + EN imports keep Joint Operation timing only, then an EN notice fills exactly one run', () => {
  const previous = fixture('NORM_EN_42_0_8');
  const cnDay = '2026/11/15';
  const cnPoolId = 'NORM_79_0_4';
  const row = parseWikiRows(`{{Banners_cell
|type = jo
|no = 24
|name = Joint Operation 4
|cnstart = ${cnDay}
|operators = Lin, Closure, Reed the Flame Shadow, Ch'en the Dawnstreak, Pedro, Vendela, Nowell, Wulfenite, Poncirus, Fang the Fire-Sharpened}}`, 'Banners cell');
  const pool = (number, date) => ({ gachaRuleType: 'NORMAL', gachaPoolName: 'Joint Operation', gachaPoolId: 'NORM_EN_TEST_' + number,
    openTime: Date.parse(date + 'T11:00Z') / 1000, endTime: Date.parse(date + 'T11:00Z') / 1000 + 14 * 86400 - 1 });
  const cn = { gacha: { gachaPoolClient: [{ ...pool(24, '2026-11-15'), gachaPoolId: cnPoolId, gachaPoolName: '适合多种场合的强力干员' }] } };
  const en = { gacha: { gachaPoolClient: [{ ...pool(22, '2026-12-10'), gachaPoolId: previous.globalPoolId }, pool(23, '2027-01-01'), pool(24, '2027-02-01')] } };
  let banners = [previous, { name: 'Joint Operation #23', pull_type: 'joint', cnPoolId: 'NORM_76_0_3', globalLineupPending: true },
    { name: 'Joint Operation 4', pull_type: 'joint', cnPoolId, cn_date: cnDay, globalLineupPending: true }];
  function run(announcements = []) {
    banners = reconcileCalendars({ banners, events: [], operators, cn, en, now, bannerRows: row, eventRows: [], announced: { events: [], banners: [] } }).banners;
    const result = reconcileGlobalClientBanners({ banners, gachaTable: en.gacha, operators, posts: announcements, now, clientSource: 'client' });
    assert.deepEqual(result.additions, []);
    assert.equal(banners.length, 3);
    return banners.find(b => b.cnPoolId === cnPoolId);
  }
  for (let i = 0; i < 2; i++) {
    const current = run();
    assert.equal(current.name, 'Joint Operation #24');
    assert.equal(current.globalPoolId, 'NORM_EN_TEST_24');
    assert.equal(current.lineupSource, 'pending');
    assert.equal(current.globalLineupPending, true);
    assert.deepEqual(current.six_stars, []);
    assert.deepEqual(current.five_stars, []);
    assert.equal(current.banner_image, null);
    assert.equal(globalBannerPreview(current).global_window.startAt, '2027-02-01T11:00:00.000Z');
  }
  // A wiki Global date also links the pool when only the catalogue stage
  // runs. Verify the intermediate result before recurring-banners can fix it.
  let dated = [];
  for (let i = 0; i < 2; i++) {
    const calendar = reconcileCalendars({ banners: dated, events: [], operators, cn, en, now,
      bannerRows: [{ ...row[0], start: '2027/02/01' }], eventRows: [], announced: { events: [], banners: [] } });
    dated = calendar.banners;
    const linked = dated.find(b => b.globalPoolId === 'NORM_EN_TEST_24');
    assert.equal(linked.globalLineupPending, true);
    assert.equal(linked.global_date_estimated, false);
    assert.equal(linked.lineupSource, 'pending');
    assert.deepEqual(linked.six_stars, []);
    assert.deepEqual(linked.five_stars, []);
    assert.equal(linked.banner_image, null);
    assert.deepEqual(calendar.media, []);
  }
  const notice = { url: 'https://www.arknights.global/news/99999', lines: [
    '02 TARGETED OPERATOR HEADHUNTING OPEN: JOINT OPERATION',
    'DURATION: February 1, 2027, 04:00 – February 15, 2027, 03:59 (UTC-7)',
    '★★★★★★: Surtr / Mizuki / Pozëmka / Saileach',
    '★★★★★: Wind Chimes / Hibiscus the Purifier / April / Iris / Aurora / Aosta',
  ] };
  const confirmed = run([notice]);
  assert.equal(confirmed.lineupSource, 'announcement');
  assert.equal(confirmed.globalLineupPending, undefined);
  assert.equal(confirmed.six_stars.length, 4);
  assert.ok(confirmed.five_stars.includes('Aurora'));
  assert.deepEqual(run(), confirmed, 'saved EN notice holds through a cache outage');
  assert.equal(banners.find(b => b.name === 'Joint Operation #23').globalLineupPending, true);
});

test('client-only discovery keeps Stronghold restricted and CN Kernel Celebration names out of Global', () => {
  const ids = operators.filter(op => op.rarity === 6).slice(0, 10).map(op => op.internalName);
  const window = { openTime: now / 1000, endTime: now / 1000 + 14 * 86400 - 1 };
  const cn = { gachaPoolClient: [
    { ...window, gachaRuleType: 'GACHAWITHSPECIFIED6', gachaPoolId: 'NORM_TEST', dynMeta: { charIdList: ids } },
    { ...window, gachaRuleType: 'CLASSIC_ATTAIN', gachaPoolId: 'CLASSIC_ATTAIN_TEST', dynMeta: { attainRare6CharList: ids } },
  ] };
  const { banners } = reconcileCalendars({ banners: [], events: [], operators, cn: { gacha: cn }, en: { gacha: {} },
    now, bannerRows: [], eventRows: [], announced: { events: [], banners: [] } });
  assert.equal(banners[0].pull_type, 'stronghold');
  assert.equal(banners[0].six_stars.length, 10);
  assert.equal(banners[1].cnSixStars.length, 10);
  assert.deepEqual(banners[1].six_stars, []);
  assert.equal(globalBannerPreview(banners[1]).cnSixStars, undefined);
  assert.deepEqual(validateBannerLineups({ banners, operators, posts: [], cn }), []);
  banners[0].six_stars.pop();
  assert.match(validateBannerLineups({ banners, operators, posts: [], cn }).join(), /restricted six-stars/);
});

test('a Kernel Celebration cannot use the derived lineup if even one EN client ID differs', () => {
  const op = { name: 'Six', internalName: 'six', rarity: 6, characterInfo: { 'Release Date': '2020/01/01', 'Kernel Addition Date': '2026/12/29' },
    howToObtain: { 'Kernel Headhunting': 'Yes', 'Standard Headhunting': 'No' } };
  const banner = { ...empty, name: 'Celebration - Kernel #4', pull_type: 'kernel', globalPoolId: 'CLASSIC_ATTAIN_EN_TEST' };
  const pool = { gachaRuleType: 'CLASSIC_ATTAIN', gachaPoolId: banner.globalPoolId, dynMeta: { attainRare6CharList: ['six'] },
    openTime: now / 1000 - 86400, endTime: Date.parse('2026-12-29T10:59:59Z') / 1000 };
  const check = () => validateBannerLineups({ banners: [banner], operators: [op], posts: [], en: { gachaPoolClient: [pool] } });
  assert.match(check().join(), /Kernel Celebration/);
  pool.endTime++;
  assert.deepEqual(check(), []);
  pool.dynMeta.attainRare6CharList = ['other'];
  assert.match(check().join(), /Kernel Celebration/);
});

test('release gate catches wrong tiers, duplicate candidates, unmasked forecasts and compiled substitutions', () => {
  const banners = [fixture('FESCLASSIC_EN_29_0_3'), { ...empty, name: 'Joint Operation #90', pull_type: 'joint',
    globalLineupPending: true, lineupSource: 'pending', globalPoolId: 'NORM_EN_TEST' }];
  const compiled = structuredClone(banners);
  const check = () => validateBannerLineups({ banners, operators, posts: [], compiled });
  assert.deepEqual(check(), []);
  compiled[1].banner_image = '/cn.webp';
  compiled[0].six_stars[0] = 'Aak';
  banners[0].five_stars[0] = 'Ceobe';
  const problems = check().join();
  assert.match(problems, /forecast unmasked/);
  assert.match(problems, /simulator six_stars differs/);
  assert.match(problems, /duplicate, unknown or wrong rarity/);
});

test('a pending CN catalogue can supply a simulator lineup only from a complete, matching announcement', () => {
  const source = { ...empty, name: 'CN notice', pull_type: 'featured', lineupSource: 'pending',
    cn_window: { timingSource: 'https://ak.hypergryph.com/news/5192' },
    announcedLineup: { six: ['埃芒加德'], five: ['埃塔', '空构'], four: ['猛钳'], rateUpSix: [] },
    announcedRates: { six: 0.5, five: 0.5, four: 0.2, focusedAfter: 150 },
    announcedOperators: [
      { acquisition: 'featured', rarity: 6, cnName: '埃芒加德', name: 'Ermengarde' },
      { acquisition: 'featured', rarity: 5, cnName: '埃塔', name: 'Etta' },
      { acquisition: 'featured', rarity: 5, cnName: '空构', name: 'Spuria', existing: true },
      { acquisition: 'featured', rarity: 4, cnName: '猛钳', name: 'Crushvise' },
      { acquisition: 'event', rarity: 5, cnName: '语迹', name: 'Trace' },
    ] };
  const compiled = { ...source, lineupSource: 'announcement', announcedOperators: source.announcedOperators.slice(0, 4),
    six_stars: ['Ermengarde'], five_stars: ['Etta', 'Spuria'], four_stars: ['Crushvise'] };
  const check = (row = {}, input = {}) => validateBannerLineups({
    banners: [{ ...source, ...input }], operators: [], posts: [], compiled: [{ ...compiled, ...row }],
  });
  assert.deepEqual(check(), []);
  assert.match(check({ five_stars: ['Spuria', 'Etta'] }).join(), /five_stars differs/);
  assert.match(check({ four_stars: [] }).join(), /four_stars differs/);
  assert.match(check({ lineupSource: 'client' }).join(), /announcement state differs/);
  assert.match(check({ announcedOperators: source.announcedOperators }).join(), /featured operators differ/);
  assert.match(check({ announcedRates: { ...source.announcedRates, four: 0.1 } }).join(), /rates differ/);
  assert.match(check({ announcedLineup: undefined }).join(), /announced lineup differs/);
  assert.match(check({ cn_window: {} }).join(), /announcement source differs/);
  assert.match(check({}, { announcedRates: undefined }).join(), /pending state differs/);
  assert.match(check({}, { globalLineupPending: true }).join(), /forecast unmasked/);
  assert.match(check({}, { six_stars: ['Ermengarde'] }).join(), /pending roster/);
  const legacy = { ...empty, lineupSource: 'pending', announcedOperators: undefined, announcedRates: undefined };
  assert.deepEqual(check(legacy), []);
  assert.match(check({ ...legacy, globalLineupPending: true }).join(), /announcement state differs/);
  assert.match(check({ ...legacy, six_stars: ['Ermengarde'] }).join(), /six_stars differs/);
});
