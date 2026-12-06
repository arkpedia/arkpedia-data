import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileSkins } from '../sync/catalogue-model.mjs';
import { reviewCompleteness } from '../content/check-completeness.mjs';
import { emptyCatalogue } from './fixtures/catalogue.ts';

const brandList = {
  brand_epoque: { brandCapitalName: 'EPOQUE', groupList: [{ skinGroupId: 'ILLUST_EPOQUE' }] },
  brand_race: { brandCapitalName: 'Whistlewind', groupList: [{ skinGroupId: 'ILLUST_RACE' }] },
};

const operators = [
  { internalName: 'char_4015_spuria', name: 'Spuria', rarity: 5 },
  { internalName: 'char_4178_alanna', name: 'Alanna', rarity: 5 },
  { internalName: 'char_4039_horn', name: 'Horn', rarity: 6 },
];

const events = [
  { name: '[Event] Vector Breakthrough Bio Mimicry', activityId: 'act1vecbreak', cn: { dateRange: '2026/09/30–2026/10/14' } },
];

const cnActivity = {
  basicInfo: {
    act1vecbreak: { id: 'act1vecbreak', name: '矢量突破', startTime: 1790668800, endTime: 1791878400 },
  },
};

test('CN skins with isBuySkin: true are never blindly stamped Outfit Store', () => {
  const cn = {
    activity: cnActivity,
    skins: {
      brandList,
      charSkins: {
        'char_4015_spuria@epoque#58': {
          charId: 'char_4015_spuria',
          isBuySkin: true,
          displaySkin: {
            skinName: '慵怠哼唱',
            skinGroupId: 'ILLUST_EPOQUE',
            getTime: 1790668800,
            obtainApproach: '活动获得',
            dialog: 'EPOQUE系列新款/慵怠哼唱。说明。',
          },
        },
        'char_4178_alanna@race#3': {
          charId: 'char_4178_alanna',
          isBuySkin: true,
          displaySkin: {
            skinName: '赤土拉力',
            skinGroupId: 'ILLUST_RACE',
            getTime: 1793908800,
            obtainApproach: '',
            dialog: '啸风系列/赤土拉力。说明。',
          },
        },
        'char_4039_horn@epoque#59': {
          charId: 'char_4039_horn',
          isBuySkin: true,
          displaySkin: {
            skinName: '锋光初现',
            skinGroupId: 'ILLUST_EPOQUE',
            getTime: 1793908800,
            obtainApproach: '采购中心',
            dialog: 'EPOQUE系列/锋光初现。说明。',
          },
        },
      },
    },
  };
  const en = { activity: { basicInfo: {} }, skins: { brandList, charSkins: {} } };

  const { skins } = reconcileSkins({ skins: [], operators, cn, en, events });
  const byId = new Map(skins.map(s => [s.skinId, s]));

  assert.equal(byId.get('char_4015_spuria@epoque#58')?.howToObtain, 'Event reward (Vector Breakthrough)');
  assert.equal(byId.get('char_4178_alanna@race#3')?.howToObtain, null);
  assert.equal(byId.get('char_4039_horn@epoque#59')?.howToObtain, 'Outfit Store');
});

test('eventRewards outfit items heal existing CN skins wrongly stamped bare Outfit Store', () => {
  const existing = [
    {
      skinId: 'char_4015_spuria@epoque#58',
      name: '慵怠哼唱',
      model: 'Spuria',
      series: 'EPOQUE',
      howToObtain: 'Outfit Store',
      sourceRegion: 'CN',
      cnReleaseAt: 1790668800,
      globalReleaseAt: null,
    },
    {
      skinId: 'char_4178_alanna@race#3',
      name: '赤土拉力',
      model: 'Alanna',
      series: 'Whistlewind',
      howToObtain: 'Outfit Store',
      sourceRegion: 'CN',
      cnReleaseAt: 1793908800,
      globalReleaseAt: null,
    },
    {
      skinId: 'char_4039_horn@epoque#59',
      name: '锋光初现',
      model: 'Horn',
      series: 'EPOQUE',
      howToObtain: 'Outfit Store ( 18 Originite Prime )',
      sourceRegion: 'CN',
      cnReleaseAt: 1793908800,
      globalReleaseAt: null,
    },
  ];
  const cn = {
    activity: cnActivity,
    skins: {
      brandList,
      charSkins: {
        'char_4015_spuria@epoque#58': { charId: 'char_4015_spuria', isBuySkin: true, displaySkin: { skinName: '慵怠哼唱', skinGroupId: 'ILLUST_EPOQUE', getTime: 1790668800 } },
        'char_4178_alanna@race#3': { charId: 'char_4178_alanna', isBuySkin: true, displaySkin: { skinName: '赤土拉力', skinGroupId: 'ILLUST_RACE', getTime: 1793908800 } },
        'char_4039_horn@epoque#59': { charId: 'char_4039_horn', isBuySkin: true, displaySkin: { skinName: '锋光初现', skinGroupId: 'ILLUST_EPOQUE', getTime: 1793908800 } },
      },
    },
  };
  const en = { activity: { basicInfo: {} }, skins: { brandList, charSkins: {} } };
  const eventRewards = {
    events: {
      '[Event] Vector Breakthrough Bio Mimicry': {
        groups: [{ kind: 'milestones', title: '突破里程碑', items: [{ kind: 'outfit', id: 'char_4015_spuria@epoque#58', count: 1 }] }],
      },
      "[Side Story – Celebration] Vremya, v Put'!": {
        groups: [{
          kind: 'login',
          title: '感谢庆典限时签到',
          items: [{ kind: 'outfit', id: 'char_4178_alanna@race#3', count: 1 }],
          daily: [[], [], [], [], [], [{ kind: 'outfit', id: 'char_4178_alanna@race#3', count: 1 }]],
        }],
      },
    },
  };

  const { skins } = reconcileSkins({ skins: existing, operators, cn, en, events, eventRewards });
  const byId = new Map(skins.map(s => [s.skinId, s]));

  assert.equal(byId.get('char_4015_spuria@epoque#58')?.howToObtain, 'Event reward (Vector Breakthrough)');
  assert.equal(byId.get('char_4178_alanna@race#3')?.howToObtain, 'Login Event (Day 6)');
  assert.equal(byId.get('char_4039_horn@epoque#59')?.howToObtain, 'Outfit Store ( 18 Originite Prime )');
});

test('Contingency Contract Battleplan reward skins resolve their CCB release event and survive refresh/promotion', () => {
  const ccbBrands = {
    ...brandList,
    brand_wild: { brandCapitalName: 'Vitafield', groupList: [{ skinGroupId: 'ILLUST_WILD' }] },
  };
  const ccbOperators = [
    ...operators,
    { internalName: 'char_336_folivo', name: 'Scene', rarity: 5 },
  ];
  const ccbEvents = [
    ...events,
    {
      name: 'Contingency Contract Obliteration',
      cn: { dateRange: '2026/06/26–2026/07/10' },
      global: { dateRange: '2026/12/10–2026/12/24' },
    },
  ];
  const cn = {
    activity: { basicInfo: {} },
    skins: {
      brandList: ccbBrands,
      charSkins: {
        'char_336_folivo@wild#11': {
          charId: 'char_336_folivo',
          isBuySkin: true,
          displaySkin: {
            skinName: '新地形',
            skinGroupId: 'ILLUST_WILD',
            getTime: 1782460800,
            obtainApproach: '结晶圣所',
            dialog: '生命之地[识荒者/Rewilder]系列经典款/新地形。说明。',
          },
        },
      },
    },
  };
  const enEmpty = { activity: { basicInfo: {} }, skins: { brandList: ccbBrands, charSkins: {} } };

  // Brand-new CN CCB reward skin resolves its Contingency Contract event even without activity_table entry.
  const fresh = reconcileSkins({ skins: [], operators: ccbOperators, cn, en: enEmpty, events: ccbEvents });
  const freshScene = fresh.skins.find(s => s.skinId === 'char_336_folivo@wild#11');
  assert.equal(freshScene?.release, '[CN] Contingency Contract Obliteration');
  assert.equal(freshScene?.howToObtain, 'Crystallization Sanctuary');

  // Reviewed CN record with explicit Crystal Contract Bounty price is preserved across CN refresh
  // and cleanly promoted to Global when EN tables ship.
  const reviewed = [{
    skinId: 'char_336_folivo@wild#11',
    name: 'Unseen Terrain',
    model: 'Scene',
    series: 'Vitafield',
    release: '[CN] Contingency Contract Obliteration',
    howToObtain: 'Crystallization Sanctuary ( 2000 Crystal Contract Bounty )',
    sourceRegion: 'CN',
    cnReleaseAt: 1782460800,
    globalReleaseAt: null,
  }];
  const cnRefresh = reconcileSkins({ skins: reviewed, operators: ccbOperators, cn, en: enEmpty, events: ccbEvents });
  const refreshedScene = cnRefresh.skins.find(s => s.skinId === 'char_336_folivo@wild#11');
  assert.equal(refreshedScene?.release, '[CN] Contingency Contract Obliteration');
  assert.equal(refreshedScene?.howToObtain, 'Crystallization Sanctuary ( 2000 Crystal Contract Bounty )');

  const enLive = {
    activity: { basicInfo: {} },
    skins: {
      brandList: ccbBrands,
      charSkins: {
        'char_336_folivo@wild#11': {
          charId: 'char_336_folivo',
          isBuySkin: true,
          displaySkin: {
            skinName: 'Unseen Terrain',
            skinGroupId: 'ILLUST_WILD',
            getTime: 1796918400,
            obtainApproach: 'Crystallization Sanctuary',
            dialog: 'Vitafield [Rewilder] Classics/Unseen Terrain. Description.',
          },
        },
      },
    },
  };
  const promoted = reconcileSkins({ skins: reviewed, operators: ccbOperators, cn, en: enLive, events: ccbEvents });
  const promotedScene = promoted.skins.find(s => s.skinId === 'char_336_folivo@wild#11');
  assert.equal(promotedScene?.sourceRegion, 'Global');
  assert.equal(promotedScene?.release, 'Contingency Contract Obliteration');
  assert.equal(promotedScene?.howToObtain, 'Crystallization Sanctuary ( 2000 Crystal Contract Bounty )');
});

test('CCB reward skins still resolve their CC event when an unrelated activity_table event opens the same day, and populate/heal bounty cost from event.rewards', () => {
  const ccbBrands = {
    ...brandList,
    brand_wild: { brandCapitalName: 'Vitafield', groupList: [{ skinGroupId: 'ILLUST_WILD' }] },
  };
  const ccbOperators = [
    ...operators,
    { internalName: 'char_336_folivo', name: 'Scene', rarity: 5 },
  ];
  const ccbEvents = [
    {
      name: '[Event] Unrelated Same-Day Mini Event',
      activityId: 'act99unrelated',
      cn: { dateRange: '2026/06/26–2026/07/03' },
      global: { dateRange: '2026/12/10–2026/12/17' },
    },
    {
      name: 'Contingency Contract Obliteration',
      cn: { dateRange: '2026/06/26–2026/07/10' },
      global: { dateRange: '2026/12/10–2026/12/24' },
      rewards: {
        type: 'Events Store',
        name: 'Crystallization Sanctuary',
        currency: 'Crystal Contract Bounty',
        items: [
          { name: 'Unseen Terrain', type: 'skin', reward_quantity: 1, stock: '1', price: 2000 },
        ],
      },
    },
  ];
  const cn = {
    activity: {
      basicInfo: {
        // Exact same startTime as Scene's skin getTime — must NOT hijack CCB skin resolution!
        act99unrelated: { id: 'act99unrelated', name: '无关活动', startTime: 1782460800, endTime: 1783065600 },
      },
    },
    skins: {
      brandList: ccbBrands,
      charSkins: {
        'char_336_folivo@wild#11': {
          charId: 'char_336_folivo',
          isBuySkin: true,
          displaySkin: {
            skinName: '新地形',
            skinGroupId: 'ILLUST_WILD',
            getTime: 1782460800,
            obtainApproach: '结晶圣所',
            dialog: '生命之地[识荒者/Rewilder]系列经典款/新地形。说明。',
          },
        },
      },
    },
  };
  const enEmpty = { activity: { basicInfo: {} }, skins: { brandList: ccbBrands, charSkins: {} } };

  // Fresh CN import resolves the CC event despite the same-day activity_table entry,
  // and pulls the 2000 Crystal Contract Bounty cost directly from event.rewards.
  const fresh = reconcileSkins({ skins: [], operators: ccbOperators, cn, en: enEmpty, events: ccbEvents });
  const freshScene = fresh.skins.find(s => s.skinId === 'char_336_folivo@wild#11');
  assert.equal(freshScene?.release, '[CN] Contingency Contract Obliteration');
  assert.equal(freshScene?.howToObtain, 'Crystallization Sanctuary ( 2000 Crystal Contract Bounty )');

  // An existing record with broken shop release and bare Crystallization Sanctuary heals on refresh.
  const broken = [{
    skinId: 'char_336_folivo@wild#11',
    name: 'Unseen Terrain',
    model: 'Scene',
    series: 'Vitafield',
    release: 'Crystallization Sanctuary',
    howToObtain: 'Crystallization Sanctuary',
    sourceRegion: 'CN',
    cnReleaseAt: 1782460800,
    globalReleaseAt: null,
  }];
  const healed = reconcileSkins({ skins: broken, operators: ccbOperators, cn, en: enEmpty, events: ccbEvents });
  const healedScene = healed.skins.find(s => s.skinId === 'char_336_folivo@wild#11');
  assert.equal(healedScene?.release, '[CN] Contingency Contract Obliteration');
  assert.equal(healedScene?.howToObtain, 'Crystallization Sanctuary ( 2000 Crystal Contract Bounty )');
});

test('reviewCompleteness blocks nightly publication if a skin uses a shop/sanctuary name as release or fails to link back to its CCB event', () => {
  const ccbEvent = {
    name: 'Contingency Contract Obliteration',
    cn: { dateRange: '2026/06/26–2026/07/10' },
    global: { dateRange: '2026/12/10–2026/12/24' },
    rewards: {
      type: 'Events Store',
      name: 'Crystallization Sanctuary',
      currency: 'Crystal Contract Bounty',
      items: [{ name: 'Unseen Terrain', type: 'skin', price: 2000, stock: '1' }],
    },
  };
  const badSkin = {
    skinId: 'char_336_folivo@wild#11',
    name: 'Unseen Terrain',
    model: 'Scene',
    series: 'Vitafield',
    release: 'Crystallization Sanctuary',
    howToObtain: 'Crystallization Sanctuary ( 2000 Crystal Contract Bounty )',
    sourceRegion: 'CN',
    cnReleaseAt: 1782460800,
    globalReleaseAt: null,
  };
  const badResult = reviewCompleteness(emptyCatalogue({
    skins: [badSkin],
    events: [ccbEvent],
  }));
  assert.ok(badResult.errors.length >= 2, `expected blocking invariant errors, got: ${JSON.stringify(badResult.errors)}`);
  assert.ok(badResult.errors.some(err => err.includes('char_336_folivo@wild#11') && err.includes('shop/sanctuary name')));
  assert.ok(badResult.errors.some(err => err.includes('char_336_folivo@wild#11') && err.includes('Contingency Contract Obliteration')));

  const fixedResult = reviewCompleteness(emptyCatalogue({
    skins: [{ ...badSkin, release: '[CN] Contingency Contract Obliteration' }],
    events: [ccbEvent],
  }));
  assert.deepEqual(fixedResult.errors, []);
});
