import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { regionalBannerNotices } from '../sync/regional-banner-notices.mjs';

const saved = JSON.parse(fs.readFileSync(new URL('../../config/regional-banner-notices.json', import.meta.url), 'utf8'));
const jp = {
  url: 'https://www.arknights.jp/news/5335', publishTime: Date.parse('2026-12-15T00:00Z'),
  lines: ['◆イベントスカウト「確定せし混沌」', '▼ピックアップ対象', '★6 アフリッサ',
    '★5 ペドロ', '★5 ケルン', '▼開催期間', '2026年12月17日（木）16:00 ～ 2026年12月31日（木）3:59',
    '◆新着オペレーター', '★6 景品'],
};
const kr = {
  url: 'https://cafe.naver.com/f-e/cafes/29703924/articles/1013261', title: '이벤트 헤드헌팅 [네버 바우드] 개방 안내',
  publishTime: Date.parse('2023-03-29T05:00Z'),
  lines: ['3월 31일 16:00 ~ 4월 14일 3:59', '★★★★★★: 무에나', '★★★★★ : 프로바이조 / 프란카'],
};
const roster = names => Object.fromEntries(names.map((name, i) => ['char_' + i, { name, rarity: i ? 'TIER_5' : 'TIER_6' }]));
const jpInputs = {
  server: 'jp', archive: {}, notices: [jp], characters: roster(['アフリッサ', 'ペドロ', 'ケルン']),
  banners: [{ name: 'test', pull_type: 'featured', six_stars: ['Global-only operator'] }],
  windows: { test: { poolId: 'SINGLE_JP_43_0_1', localName: '確定せし混沌', startAt: '2026-12-17T02:00:00Z', endAt: '2026-12-30T19:00:00Z' } },
};
const parse = extra => regionalBannerNotices({ ...jpInputs, ...extra }).get('SINGLE_JP_43_0_1');

test('Japan takes only the pickup section and its own exact maintenance opening', () => {
  assert.deepEqual(parse(), {
    startAt: '2026-12-17T07:00:00.000Z', endAt: '2026-12-30T19:00:00.000Z', source: jp.url,
    six_stars: ['char_0'], five_stars: ['char_1', 'char_2'], four_stars: [], rate_up_six_stars: [],
  });
  assert.equal(parse({ notices: [{ ...jp, url: kr.url }] }), undefined);
  assert.equal(parse({ notices: [{ ...jp, lines: jp.lines.map(l => l.replace('31日', '30日')) }] }), undefined);
  assert.equal(parse({ notices: [{ ...jp, lines: jp.lines.map(l => l.replace('混沌', '別名')) }] }), undefined);
});

test('unknowns, duplicated names, and a conflicting same-run record require review', () => {
  for (const replacement of ['景品', 'ペドロ']) {
    assert.match(parse({ notices: [{ ...jp, lines: jp.lines.map(l => l.replace('ケルン', replacement)) }] }).problem, /duplicate/);
  }
  const dated = { ...parse(), start: '2026-12-17', end: '2026-12-31', six_stars: ['char_other'] };
  const archive = { SINGLE_JP_43_0_1: dated };
  assert.match(parse({ archive }).problem, /Conflicting/);
  assert.equal(parse({ notices: [], liveArchive: archive }).six_stars[0], 'char_other');
  assert.equal(parse({ notices: [], archive: { SINGLE_JP_43_0_1: { ...dated, end: '2027-01-01' } } }), undefined);
});

test('Korea resolves yearless dates and rejects teaser prose without a tier list', () => {
  const inputs = {
    server: 'kr', archive: {}, notices: [kr], characters: roster(['무에나', '프로바이조', '프란카']),
    banners: [{ name: 'run', pull_type: 'featured' }],
    windows: { run: { localName: '네버 바우드', startAt: '2023-03-31T02:00:00Z', endAt: '2023-04-13T19:00:00Z' } },
  };
  const read = notice => regionalBannerNotices({ ...inputs, notices: [notice] }).get('run');
  assert.deepEqual(read(kr), {
    startAt: '2023-03-31T07:00:00.000Z', endAt: '2023-04-13T19:00:00.000Z', source: kr.url,
    six_stars: ['char_0'], five_stars: ['char_1', 'char_2'], four_stars: [], rate_up_six_stars: [],
  });
  assert.equal(read({ ...kr, lines: [kr.lines[0], '★6/가드/무에나'] }), undefined);
  assert.equal(read({ ...kr, publishTime: Date.parse('2024-03-29T05:00Z') }), undefined);
});

test('regional history preserves local clocks, 4★ slots and returning limited operators', () => {
  for (const server of ['jp', 'kr']) {
    const tag = server.toUpperCase(), data = saved[server];
    assert.equal(data['NORM_' + tag + '_20_2_1'].startAt, '2023-03-31T07:00:00.000Z');
    assert.equal(data['NORM_' + tag + '_6_0_6'].startAt, '2020-07-29T07:00:00.000Z');
    assert.ok(data['NORM_' + tag + '_13_1_1'].five_stars.includes('char_107_liskam'));
    assert.deepEqual(data['SINGLE_' + tag + '_35_0_5'].four_stars, ['char_445_wscoot']);
    assert.equal(data['LIMITED_' + tag + '_42_0_1'].rate_up_six_stars.length, 3);
    for (const [pool, entry] of Object.entries(data)) {
      assert.ok(pool.includes('_' + tag + '_'));
      assert.ok(entry.start < entry.end);
      const ids = [...entry.six_stars, ...entry.five_stars, ...entry.four_stars, ...entry.rate_up_six_stars];
      assert.ok(ids.length && ids.every(id => /^char_/.test(id)));
      assert.equal(new Set(ids).size, ids.length);
    }
  }
});

test('a revised announcement cannot retain its original text receipt silently', () => {
  const savedRow = { ...parse(), start: '2026-12-17', end: '2026-12-31', fromText: true };
  const archive = { SINGLE_JP_43_0_1: savedRow };
  assert.deepEqual(parse({ archive, notices: [] }), parse());
  assert.deepEqual(parse({ archive }), parse());
  assert.match(parse({ archive, notices: [{ ...jp, lines: [] }] }).problem, /no longer/);
  const moved = { ...jp, lines: jp.lines.map(l => l.replace('16:00', '17:00')) };
  assert.match(parse({ archive, notices: [moved] }).problem, /times/);
});
