import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { parseSelectorTickets } from '../build/official-news.mjs';
import { cnOperatorTranslator, cnSelectorTickets, cnPackGroups, cnFreeTicketGroups, applyCnFreeTickets } from '../build/cn-packs.mjs';
import { buildEventRewards, checkTicketOperators } from '../build/build-event-rewards.mjs';

const DATA_ROOT = path.resolve(import.meta.dirname, '../../../source/data');

test('parseSelectorTickets parses Global bracketed, inline, and free parenthetical permits', () => {
  const inlineSection = {
    title: 'LIMITED-TIME PACKS AVAILABLE',
    lines: [
      'Rhodes Island Headhunting Pack',
      'DURATION: April 14, 2026, 08:00 - May 12, 2026, 03:59 (UTC-7)',
      'CONTENTS: Thank-You Celebration Operator Permit * 1, Ten-roll Headhunting Permit * 1',
      "Thank-You Celebration Operator Permit: Allows you to select a 6-star Operator from all past Standard Headhunting Pool, up to and including 'Command: Reconstruction':",
      'Lee, Goldenglow, Fiammetta, Horn, Mon3tr.',
      'NOTE:',
      'Thank-You Celebration Operator Permit expires at: June 22, 2026, 03:59 (UTC-7)',
    ],
  };
  const paid = parseSelectorTickets(inlineSection, 'https://www.arknights.global/news/2926');
  assert.deepEqual(paid['Thank-You Celebration Operator Permit']?.operators, ['Lee', 'Goldenglow', 'Fiammetta', 'Horn', 'Mon3tr']);
  assert.match(paid['Thank-You Celebration Operator Permit']?.note ?? '', /June 22, 2026/);

  const freeSection = {
    title: 'TO LOOK BACK ON TERRA LIMITED LOGIN EVENT',
    lines: [
      'DURATION: October 8, 2026, 04:00 - November 16, 2026, 03:59 (UTC-7)',
      "DETAILS: During the event, players can log in for 3 days to receive abundant rewards, including: Special Event Transfer Permit * 1 (Upon use, you may select one 6★ Operator from Saileach, Surtr, Pozëmka, Mudrock, Reed the Flame Shadow, Suzuran, Passenger, and Mizuki), Interactable Furniture - 'Echoes of Recollection'.",
    ],
  };
  const free = parseSelectorTickets(freeSection, 'https://www.arknights.global/news/4797');
  assert.deepEqual(free['Special Event Transfer Permit']?.operators, [
    'Saileach', 'Surtr', 'Pozëmka', 'Mudrock', 'Reed the Flame Shadow', 'Suzuran', 'Passenger', 'Mizuki',
  ]);
});

test('buildEventRewards attaches Global free selector tickets from login and special sections automatically', () => {
  const events = [
    { name: '[Side Story – Carnival] Ato', global: { dateRange: '2026/01/16–2026/02/06' } },
  ];
  const emptyTables = {
    activity: { basicInfo: {}, activity: {}, missionData: [], zoneToActivity: {}, dynActs: {} },
    stages: { stages: {} },
    items: { items: {} },
    building: { customData: { furnitures: {}, themes: {} } },
    characters: {},
    skins: { charSkins: {} },
  };
  const posts = [{
    id: 2371,
    title: 'SIDESTORY: ATO OPEN',
    publishTime: Date.parse('2026-01-14T00:00:00Z'),
    url: 'https://www.arknights.global/news/2371',
    lines: [
      '01 SIDESTORY: ATO OPEN',
      'DURATION: January 16, 2026, 08:00 - February 6, 2026, 03:59 (UTC-7)',
      '06 SPECIAL EVENT OPEN',
      'DURATION: January 16, 2026, 08:00 - March 2, 2026, 03:59 (UTC-7)',
      'DETAILS: Players can log in during the event to claim Top Operator Activity Transfer Permit * 1 (can be used to select one 6★ operator from Saria, Bagpipe, Eyjafjalla, or Surtr).',
    ],
  }];
  const rewards = buildEventRewards(events, emptyTables, posts, null);
  const ticketGroup = rewards['[Side Story – Carnival] Ato']?.groups.find(g => g.tickets?.['Top Operator Activity Transfer Permit']);
  assert.ok(ticketGroup, 'expected free selector ticket to be attached to a non-pack group');
  assert.deepEqual(ticketGroup.tickets['Top Operator Activity Transfer Permit'].operators, ['Saria', 'Bagpipe', 'Eyjafjalla', 'Surtr']);
});

test('cnSelectorTickets parses Talulah event (0787.json) paid 6★ standard and kernel tickets with English operator names', () => {
  const post = JSON.parse(fs.readFileSync(path.join(DATA_ROOT, 'official-news/cn/0787.json'), 'utf8'));
  const operators = fs.readdirSync(DATA_ROOT)
    .filter(d => /^operators-[1-6]star$/.test(d))
    .flatMap(d => fs.readdirSync(path.join(DATA_ROOT, d))
      .filter(f => f.endsWith('.json'))
      .map(f => JSON.parse(fs.readFileSync(path.join(DATA_ROOT, d, f), 'utf8'))));
  const translateOperator = cnOperatorTranslator(operators, null);
  const events = [
    { name: "[Side Story – Celebration] Vremya, v Put'!", activityId: 'act55side', cn: { dateRange: '2026/11/01–2026/11/22' } },
  ];
  const cnStub = {
    activity: {
      basicInfo: {
        act55side: { id: 'act55side', name: '时间啊，向前！', startTime: Date.parse('2026-11-01T04:00:00Z') / 1000 },
      },
    },
  };
  const groups = cnPackGroups(events, [post], cnStub, name => ({ name, kind: 'other' }), translateOperator);
  const packsGroup = groups["[Side Story – Celebration] Vremya, v Put'!"]?.[0];
  assert.ok(packsGroup?.tickets);
  const standard = packsGroup.tickets['感谢庆典干员凭证'];
  const kernel = packsGroup.tickets['中坚高级干员调用凭证'];
  assert.equal(standard.operators.length, 41);
  assert.equal(kernel.operators.length, 48);
  assert.ok(standard.operators.includes('Pozëmka'));
  assert.ok(standard.operators.includes('Młynar'));
  assert.ok(standard.operators.includes('Mon3tr'));
  assert.ok(kernel.operators.includes('Exusiai'));
  assert.ok(kernel.operators.includes('Dorothy'));
  assert.equal(standard.operators.some(n => /\p{Script=Han}/u.test(n)), false, 'standard ticket must not contain untranslated Han names');
  assert.equal(kernel.operators.some(n => /\p{Script=Han}/u.test(n)), false, 'kernel ticket must not contain untranslated Han names');
  assert.match(standard.note, /2027-01-01 03:59/);
});

test('cnSelectorTickets and applyCnFreeTickets parse CN free selector tickets from login/special sections', () => {
  const post = JSON.parse(fs.readFileSync(path.join(DATA_ROOT, 'official-news/cn/8571.json'), 'utf8'));
  const translateOperator = cnOperatorTranslator([
    { name: 'Mountain', otherLanguages: { 'Simplified Chinese': '山' } },
    { name: 'Bagpipe', otherLanguages: { 'Simplified Chinese': '风笛' } },
    { name: 'Fiammetta', otherLanguages: { 'Simplified Chinese': '菲亚梅塔' } },
    { name: 'Nightingale', otherLanguages: { 'Simplified Chinese': '夜莺' } },
  ]);
  const events = [
    { name: '[Side Story – Carnival] Till the Lands Become an Orange', activityId: 'act53side', cn: { dateRange: '2026/08/01–2026/08/22' } },
  ];
  const cnStub = {
    activity: {
      basicInfo: {
        act53side: { id: 'act53side', name: '直到大地变成一颗酸橙', startTime: Date.parse('2026-08-01T04:00:00Z') / 1000 },
      },
    },
  };
  const freeTickets = cnFreeTicketGroups(events, [post], cnStub, name => ({ name, kind: 'other' }), translateOperator);
  const rewards = { '[Side Story – Carnival] Till the Lands Become an Orange': { activity: 'act53side', region: 'CN', groups: [] } };
  applyCnFreeTickets(rewards, freeTickets);
  const group = rewards['[Side Story – Carnival] Till the Lands Become an Orange'].groups.find(g => g.tickets?.['高级干员活动调用凭证']);
  assert.ok(group);
  assert.deepEqual(group.tickets['高级干员活动调用凭证'].operators, ['Mountain', 'Bagpipe', 'Fiammetta', 'Nightingale']);
});

test('a selector clause with a lead-in and bracketed names yields the bare operator names (news 299)', () => {
  const section = {
    title: 'NEW DOCTOR BENEFITS',
    lines: ["DETAILS: After the event begins, a mail containing the following rewards will be sent to Doctors who register and create an account before December 3, 10:00 (UTC-7): Top Operator Transfer Permit - Starter *1 (choose from one of the following 6-star Operators: [SilverAsh], [Exusiai], [Mountain], [Thorns], [Saria], [Blaze]), Ten-roll Kernel Headhunting Permit *1"],
  };
  const tickets = parseSelectorTickets(section, 'https://www.arknights.global/news/299');
  assert.deepEqual(tickets['Top Operator Transfer Permit - Starter']?.operators, ['SilverAsh', 'Exusiai', 'Mountain', 'Thorns', 'Saria', 'Blaze']);
  const listed = parseSelectorTickets({ title: 'PACKS', lines: [
    '[Top Operator Transfer Permit]',
    'You can select one of the following Operators:',
    "(Ch'en, Blaze, Reed the Flame Shadow, Młynar, Blemishine)",
  ] }, 'https://www.arknights.global/news/1');
  assert.deepEqual(listed['Top Operator Transfer Permit']?.operators, ["Ch'en", 'Blaze', 'Reed the Flame Shadow', 'Młynar', 'Blemishine']);
});

test('checkTicketOperators names tickets by record and holds back one naming an unknown operator', () => {
  const operators = [{ name: 'SilverAsh' }, { name: "Ch'en", aliases: ['Chen'] }, { name: 'Młynar' }];
  const rewards = {
    'Event A': { groups: [{ kind: 'notice', title: 'Gifts', tickets: {
      Good: { source: 'https://www.arknights.global/news/1', operators: ['Silverash', 'Chen', 'Młynar'] },
      Bad: { source: 'https://www.arknights.global/news/299', operators: ['one of the following 6-star Operators: [SilverAsh]', 'Młynar'] },
    } }] },
    'Event B': { groups: [{ kind: 'packs', title: 'Packs', tickets: { Empty: { operators: [] } } }] },
  };
  const held = [];
  const dropped = checkTicketOperators(rewards, operators, { add: entry => held.push(entry) });
  assert.deepEqual(rewards['Event A'].groups[0].tickets, { Good: { source: 'https://www.arknights.global/news/1', operators: ['SilverAsh', "Ch'en", 'Młynar'] } });
  assert.equal('tickets' in rewards['Event B'].groups[0], false, 'a group left with no tickets drops the key');
  assert.deepEqual(dropped.map(([event, ticket]) => `${event}/${ticket}`), ['Event A/Bad', 'Event B/Empty']);
  assert.deepEqual(held.map(entry => [entry.key, entry.action]), [['ticket:Event A:Bad', 'published-partial'], ['ticket:Event B:Empty', 'published-partial']]);
  assert.equal(held[0].sourceRef, 'https://www.arknights.global/news/299');
});

test('every selector ticket in the published event rewards names operators that records match', () => {
  const operators = fs.readdirSync(DATA_ROOT).filter(d => /^operators-[1-6]star$/.test(d))
    .flatMap(d => fs.readdirSync(path.join(DATA_ROOT, d)).filter(f => f.endsWith('.json'))
      .map(f => JSON.parse(fs.readFileSync(path.join(DATA_ROOT, d, f), 'utf8'))));
  const rewards = JSON.parse(fs.readFileSync(path.join(DATA_ROOT, 'event-rewards.json'), 'utf8')).events;
  assert.deepEqual(checkTicketOperators(structuredClone(rewards), operators), []);
});
