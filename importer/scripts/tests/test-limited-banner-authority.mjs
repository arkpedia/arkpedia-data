import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileCalendars } from '../sync/catalogue-model.mjs';

const start = Date.parse('2025-01-22T08:00:00Z') / 1000;
const end = Date.parse('2025-02-04T20:00:00Z') / 1000;
const pool = { gachaPoolId: 'LIMITED_58_0_1', gachaPoolName: '炽吾生平', gachaRuleType: 'LIMITED',
  openTime: start, endTime: end, limitParam: { limitedCharId: 'char_2026_yu' } };
const operators = [
  { name: 'Makoto Yuki', internalName: 'char_4217_makoto', rarity: 6 },
  { name: 'Yu', internalName: 'char_2026_yu', rarity: 6 },
  { name: 'Blaze the Igniting Spark', internalName: 'char_1040_blaze2', rarity: 6 },
  { name: 'Chongyue', internalName: 'char_2024_chyue', rarity: 6 },
  { name: 'Surfer', internalName: 'char_4052_surfer', rarity: 5 },
  { name: 'Shu', internalName: 'char_2025_shu', rarity: 6 },
  { name: 'Ling', internalName: 'char_2023_ling', rarity: 6 },
];
const wiki = { name: 'An Eternity Aflame', type: 'festival', cnstart: '2025/01/22',
  operators: 'Yu,Blaze the Igniting Spark,Chongyue,Surfer', limited: '2,0,1,0' };
const notice = { name: pool.gachaPoolName, kind: 'limited', start, end, six: ['Yu', 'Blaze the Igniting Spark'],
  rateUpSix: ['Shu', 'Chongyue', 'Ling'], five: ['Surfer'], source: 'https://ak.hypergryph.com/news/fixture' };
const empty = { activity: { basicInfo: {} }, gacha: { gachaPoolClient: [] } };
function run({ banners = [], notices = [], rows = [wiki], clientPool = pool } = {}) {
  return reconcileCalendars({ events: [], banners, operators, cn: { ...empty, gacha: { gachaPoolClient: [clientPool] } }, en: empty,
    eventRows: [], bannerRows: rows, announced: { events: [], banners: notices }, now: start * 1000 });
}

test('a wiki row boosting the client-confirmed Yu as a returner cannot publish a guessed six-star pair', () => {
  const { banners: [banner], quarantine } = run();
  assert.deepEqual(banner.six_stars, ['Yu']);
  assert.deepEqual(banner.rate_up_six_stars, []);
  assert.deepEqual(banner.five_stars, ['Surfer']);
  assert.equal(banner.lineupSource, 'client');
  assert.ok(quarantine.some(entry => entry.key === 'banner:LIMITED_58_0_1' && entry.reason.includes('limited headliner Yu')));
  const good = { ...wiki, limited: '1,0,2,0' };
  const { banners } = run({ banners: [banner], rows: [good] });
  assert.deepEqual(banners[0].six_stars, notice.six);
  assert.deepEqual(banners[0].rate_up_six_stars, ['Chongyue']);
  assert.deepEqual(run({ banners }).banners[0], banners[0]);
});

test('a resolved notice corrects existing wiki groups and survives subsequent wiki refreshes', () => {
  const old = { ...run().banners[0], lineupSource: 'wiki', six_stars: ['Yu','Chongyue'], rate_up_six_stars: ['Blaze the Igniting Spark'] };
  const { banners } = run({ banners: [old], notices: [notice] });
  const [banner] = banners;
  assert.equal(banner.lineupSource, 'announcement');
  assert.deepEqual(banner.six_stars, notice.six);
  assert.deepEqual(banner.rate_up_six_stars, notice.rateUpSix);
  assert.deepEqual(run({ banners }).banners[0], banner);
  assert.deepEqual(run({ notices: [notice] }).banners[0].rate_up_six_stars, notice.rateUpSix);
});

test('wiki enrichment fills a missing rarity and a notice with unresolved groups cannot erase a confirmed lineup', () => {
  const partial = { ...notice, five: [] };
  const { banners: [banner] } = run({ notices: [partial] });
  assert.deepEqual(banner.six_stars, notice.six);
  assert.deepEqual(banner.rate_up_six_stars, notice.rateUpSix);
  assert.deepEqual(banner.five_stars, ['Surfer']);
  const unknown = { ...notice, rateUpSix: ['Unresolved name'] };
  assert.deepEqual(run({ banners: [banner], notices: [unknown] }).banners[0], banner);
  const incomplete = { ...notice, six: ['Yu'], rateUpSix: [] };
  const good = { ...wiki, limited: '1,0,2,0' };
  const { banners: [filled] } = run({ notices: [incomplete], rows: [good] });
  assert.deepEqual(filled.six_stars, notice.six);
  assert.deepEqual(filled.rate_up_six_stars, ['Chongyue']);
});

test('a crossover six-star named by the client cannot also appear in the boosted group', () => {
  const clientPool = { ...pool, gachaPoolId: 'LINKAGE_77_0_1', gachaRuleType: 'LINKAGE',
    linkageParam: { guaranteeTarget6Char: 'char_4217_makoto' } };
  const { banners: [banner] } = run({ clientPool, rows: [{ ...wiki, type: 'crossover', operators: 'Makoto Yuki,Surfer', limited: '2,0' }] });
  assert.deepEqual(banner.six_stars, ['Makoto Yuki']);
  assert.ok(!banner.rate_up_six_stars.some(name => banner.six_stars.includes(name)));
});
