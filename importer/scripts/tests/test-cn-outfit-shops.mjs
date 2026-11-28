import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { galleryPrice, outfitSales, syncCnOutfitShops } from '../sync/sync-cn-outfit-shops.mjs';

const post = {
  cid: '98765',
  title: '新活动预告',
  displayTime: Date.parse('2026-12-25T00:00:00Z') / 1000,
  url: 'https://ak.hypergryph.com/news/98765',
  lines: [
    '一、新装限时上架',
    '活动时间：12月31日 16:00 - 01月14日 03:59',
    '◆【系列甲】系列 - 测试甲 - 干员甲',
    '二、复刻时装限时上架，时装回顾展限时开启',
    '活动时间：01月03日 04:00 - 01月16日 03:59',
    '◆【系列乙】系列 - 测试乙 - 干员乙',
    '◆【时装回顾展 V】',
    '◆【系列丙】系列 - 测试丙 - 干员丙',
  ],
};

const priceRow = (price, currency = '图标_源石.png') =>
  `<tr><th>获取时限<div class="price-tag"><div><img src="${encodeURIComponent(currency)}"></div><div>${price}</div></div></th></tr>`;
const gallery = `<h2 id="测试甲">测试甲</h2>${priceRow(21)}${priceRow(21)}
<h2 id="测试丙">测试丙</h2>${priceRow(18, '图标_合成玉.png')}`;

test('each CN outfit lineup uses its own shop window and ends before the random draw', () => {
  assert.deepEqual(outfitSales(post), [
    { kind: 'new', start: '2026-12-31', end: '2027-01-14', outfits: [{ title: '测试甲', operator: '干员甲' }] },
    { kind: 'returning', start: '2027-01-03', end: '2027-01-16', outfits: [{ title: '测试乙', operator: '干员乙' }] },
  ]);
});

test('CN prices require the exact outfit section and an Originite Prime icon', () => {
  assert.equal(galleryPrice(gallery, '测试甲'), 21);
  assert.equal(galleryPrice(gallery, '测试丙'), null);
  assert.equal(galleryPrice(gallery, '测试'), null);
  assert.equal(galleryPrice(`<h2 id="测试甲">测试甲</h2>${priceRow(21)}${priceRow(18)}`, '测试甲'), null);
});

test('imports priced CN outfits and full rotations, preserving curated shops and known prices', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'arkpedia-cn-outfits-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const write = (file, value) => fs.writeFile(path.join(root, file), JSON.stringify(value));
  const read = async file => JSON.parse(await fs.readFile(path.join(root, file), 'utf8'));
  await fs.mkdir(path.join(root, 'data/official-news/cn'), { recursive: true });
  await fs.mkdir(path.join(root, 'data/events'), { recursive: true });

  const starters = [
    { skinId: 'char_a@1', model: 'A', name: 'New outfit', sourceRegion: 'CN', howToObtain: 'Outfit Store', release: '[CN] Main event' },
    { skinId: 'char_b@1', model: 'B', name: 'Returning outfit', sourceRegion: 'Global', howToObtain: 'Outfit Store ( 18 Originite Prime )' },
    { skinId: 'char_c@1', model: 'C', name: 'Lottery outfit', sourceRegion: 'CN', howToObtain: 'Outfit Store' },
  ];
  const oldEntry = { event: 'Old event', eventStart: '2026-09-04', sourceRegion: 'cn', rotations: [] };
  await Promise.all([
    write('data/skins.json', starters),
    write('data/skin-shop-rotations.json', { entries: [oldEntry] }),
    write('data/official-news/cn/98765.json', post),
    write('data/events/events_2026.json', [{
      name: '[Side Story] Main event',
      cn: { dateRange: '2026/12/31–2027/01/09' },
    }, {
      name: '[Event] Side event',
      cn: { dateRange: '2027/01/03–2027/01/09', timingSource: post.url },
    }]),
    write('skin_table.json', { charSkins: Object.fromEntries(starters.map((skin, index) => [
      skin.skinId, { charId: skin.skinId.split('@')[0], displaySkin: { skinName: `测试${'甲乙丙'[index]}` } },
    ])) }),
    write('character_table.json', { char_a: { name: '干员甲' }, char_b: { name: '干员乙' }, char_c: { name: '干员丙' } }),
  ]);

  const source = 'https://prts.wiki/w/时装回廊';
  const options = {
    tableRoot: root,
    fetcher: async url => new Response(url === source
      ? '<a href="/w/时装回廊/测试#测试甲"></a><a href="/w/时装回廊/测试#测试丙"></a>'
      : gallery),
  };
  const first = await syncCnOutfitShops(root, options);
  assert.deepEqual(first, { priced: 1, changed: 1, holds: [] });

  const skins = await read('data/skins.json');
  assert.equal(skins[0].howToObtain, 'Outfit Store ( 21 Originite Prime )');
  assert.equal(decodeURIComponent(skins[0].cnPriceSource), `${source}/测试#测试甲`);
  assert.deepEqual(skins.slice(1), starters.slice(1));

  const rotations = await read('data/skin-shop-rotations.json');
  assert.deepEqual(rotations.entries[0], oldEntry);
  assert.equal(rotations.entries[1].event, '[Side Story] Main event');
  assert.equal(rotations.entries[1].source, post.url);
  assert.deepEqual(rotations.entries[1].rotations, [
    { label: 'New outfits', start: '2026-12-31', end: '2027-01-14', dateBasis: 'shop', new: ['A / New outfit'], returning: [] },
    { label: 'Returning outfits', start: '2027-01-03', end: '2027-01-16', dateBasis: 'shop', new: [], returning: ['B / Returning outfit'] },
  ]);

  assert.deepEqual(await syncCnOutfitShops(root, options), { priced: 0, changed: 0, holds: [] });
  const offline = await syncCnOutfitShops(root, { ...options, fetcher: async () => new Response('', { status: 503 }) });
  assert.equal(offline.priced, 0);
  assert.equal(offline.holds[0].key, 'price-gallery:index');
  assert.deepEqual(await read('data/skins.json'), skins);
  assert.deepEqual(await read('data/skin-shop-rotations.json'), rotations);
});
