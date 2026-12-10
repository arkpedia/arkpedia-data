import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveEventVideos, videoKind, videoVoice } from '../sync/event-videos.mjs';
import { checkRegistry, checkCatalogue } from '../sync/sync-official-videos.mjs';

const OFFICIAL_BILIBILI_UID = '161775300';

test('checkRegistry and checkCatalogue accept Bilibili official channel 161775300 and BV ids', () => {
  const registry = checkRegistry({
    channels: [
      { id: 'UCR0J2NYGuC8epsa1O4DMmXQ', label: 'Arknights Official - Yostar', region: 'en', use: true },
      { id: OFFICIAL_BILIBILI_UID, label: '明日方舟 (Bilibili)', region: 'cn', platform: 'bilibili', use: false },
    ],
  });
  assert.equal(registry.length, 2);

  const catalogue = checkCatalogue({
    channels: {
      [OFFICIAL_BILIBILI_UID]: {
        platform: 'bilibili',
        uploads: [
          { videoId: 'BV1Ab411c7De', bvid: 'BV1Ab411c7De', title: '《明日方舟》SideStory「时间啊，向前！」活动PV（中文配音）', published: '2026-10-25T12:00:00Z', voice: 'cn' },
          { videoId: 'BV1Xy411z9Mn', bvid: 'BV1Xy411z9Mn', title: '《明日方舟》SideStory「时间啊，向前！」活动PV（日文配音）', published: '2026-10-25T12:05:00Z', voice: 'jp' },
        ],
      },
    },
  });
  assert.equal(catalogue.channels[OFFICIAL_BILIBILI_UID].uploads.length, 2);
});

test('resolveEventVideos keeps both CN-voice and JP-voice PVs for a CN-only event without deduplicating them', () => {
  const talulahEvent = "[Side Story – Celebration] Vremya, v Put'!";
  const cnStart = Date.parse('2026-11-01T04:00:00Z');
  const cnEnd = Date.parse('2026-11-22T03:59:00Z');

  const { events, rejected } = resolveEventVideos({
    channels: [
      { id: 'UCR0J2NYGuC8epsa1O4DMmXQ', region: 'en', platform: 'youtube', uploads: [] },
      {
        id: OFFICIAL_BILIBILI_UID,
        region: 'cn',
        platform: 'bilibili',
        uploads: [
          {
            videoId: 'BV1Ab411c7De',
            bvid: 'BV1Ab411c7De',
            title: '《明日方舟》SideStory「时间啊，向前！」活动PV（中文配音）',
            published: '2026-10-25T12:00:00Z',
          },
          {
            videoId: 'BV1Xy411z9Mn',
            bvid: 'BV1Xy411z9Mn',
            title: '《明日方舟》SideStory「时间啊，向前！」活动PV（日文配音）',
            published: '2026-10-25T12:00:00Z',
          },
        ],
      },
    ],
    events: [],
    cnEvents: [{ name: talulahEvent, cnName: '时间啊，向前！', start: cnStart, end: cnEnd }],
    pages: [talulahEvent],
    inherits: new Map(),
    featured: new Map(),
    albums: [],
    overrides: {},
  });

  assert.equal(rejected.length, 0);
  const list = events[talulahEvent];
  assert.equal(list?.length, 2);
  assert.deepEqual(list.map(v => v.voice), ['cn', 'jp']);
  assert.equal(list[0].platform, 'bilibili');
  assert.equal(list[0].bvid, 'BV1Ab411c7De');
  assert.equal(list[0].url, 'https://www.bilibili.com/video/BV1Ab411c7De');
  assert.equal(list[0].region, 'CN');
  assert.equal(list[0].kind, 'trailer');
  assert.equal(list[1].bvid, 'BV1Xy411z9Mn');
  assert.equal(list[1].url, 'https://www.bilibili.com/video/BV1Xy411z9Mn');
});

test('resolveEventVideos supports structured Bilibili overrides with CN and JP voices and rejects invalid entries', () => {
  const eventName = "[Side Story – Celebration] Vremya, v Put'!";
  const { events, rejected } = resolveEventVideos({
    channels: [{ id: 'UCR0J2NYGuC8epsa1O4DMmXQ', region: 'en', platform: 'youtube', uploads: [] }],
    events: [],
    cnEvents: [],
    pages: [eventName],
    inherits: new Map(),
    featured: new Map(),
    albums: [],
    overrides: {
      [eventName]: {
        add: [
          {
            bvid: 'BV1Ab411c7De',
            platform: 'bilibili',
            title: '《明日方舟》「时间啊，向前！」动画PV（中配）',
            published: '2026-10-26T12:00:00Z',
            voice: 'cn',
          },
          {
            bvid: 'BV1Xy411z9Mn',
            platform: 'bilibili',
            title: '《明日方舟》「时间啊，向前！」动画PV（日配）',
            published: '2026-10-26T12:00:00Z',
            voice: 'jp',
          },
          {
            bvid: 'INVALID',
            platform: 'bilibili',
            title: 'Bad video',
            published: '2026-10-26T12:00:00Z',
          },
        ],
      },
    },
  });

  assert.equal(events[eventName]?.length, 2);
  assert.deepEqual(events[eventName].map(v => v.voice), ['cn', 'jp']);
  assert.equal(events[eventName][0].kind, 'animation');
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].videoId, 'INVALID');
});

test('videoKind and videoVoice detect CN PV types and CN/JP voice tags', () => {
  assert.equal(videoKind('《明日方舟》SideStory「时间啊，向前！」活动PV（中文配音）'), 'trailer');
  assert.equal(videoKind('《明日方舟》「时间啊，向前！」动画PV（日配）'), 'animation');
  assert.equal(videoVoice('《明日方舟》活动PV（中文配音）'), 'cn');
  assert.equal(videoVoice('《明日方舟》活动PV（日文配音）'), 'jp');
  assert.equal(videoVoice('Arknights Official Trailer - Abnormal Spectrum'), undefined);
});

test('resolveEventVideos matches #ContingencyContract hashtag trailers while preserving numeric #N matching', () => {
  const ccb = 'Contingency Contract Obliteration';
  const vb2 = 'Vector Breakthrough #2: Trial from Misery';
  const { events, rejected } = resolveEventVideos({
    channels: [
      {
        id: 'UCR0J2NYGuC8epsa1O4DMmXQ',
        region: 'en',
        platform: 'youtube',
        uploads: [
          {
            videoId: 'vD0ghiulGaY',
            title: 'Arknights Official Trailer - #ContingencyContract Season #5 Battleplan Obliteration',
            published: '2026-12-09T09:00:19Z',
          },
          {
            videoId: 'vb2videoId11',
            title: 'Arknights Official Trailer - Vector Breakthrough #2: Trial from Misery',
            published: '2026-09-01T09:00:00Z',
          },
        ],
      },
    ],
    events: [
      {
        name: ccb,
        start: Date.parse('2026-12-10T15:00:00.000Z'),
        end: Date.parse('2026-12-24T11:00:00.000Z'),
      },
      {
        name: vb2,
        start: Date.parse('2026-09-02T15:00:00.000Z'),
        end: Date.parse('2026-09-16T11:00:00.000Z'),
      },
    ],
    pages: [ccb, vb2],
    inherits: new Map(),
    featured: new Map(),
    albums: [],
    overrides: {},
  });

  assert.equal(rejected.length, 0);
  assert.equal(events[ccb]?.[0]?.videoId, 'vD0ghiulGaY');
  assert.equal(events[ccb]?.[0]?.kind, 'trailer');
  assert.equal(events[vb2]?.[0]?.videoId, 'vb2videoId11');
});
