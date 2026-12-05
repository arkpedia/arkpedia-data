import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileSkins } from '../sync/catalogue-model.mjs';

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
