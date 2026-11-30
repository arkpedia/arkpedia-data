import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { applyEventMail, eventMailSection } from '../build/event-mail.mjs';

const post = JSON.parse(fs.readFileSync('data/official-news/cn/9681.json', 'utf8'));
const event = { name: 'Sur le lac lune vivante', cn: {
  timingSource: post.url,
  startAt: '2026-09-04T12:00:00+08:00',
  endAt: '2026-09-18T04:00:00+08:00',
} };
const login = { kind: 'login', title: 'Sign-in', region: 'CN', items: [{ name: 'Full Moon Headhunting Permit (ten-roll)', count: 2 }] };
const noItem = () => null;

test('Persona 3 CN mail adds ten single permits beside two sign-in ten-roll permits', () => {
  const rewards = { [event.name]: { groups: [login] } };
  const other = { name: 'Another event', cn: { ...event.cn, startAt: '2026-09-03T12:00:00+08:00' } };
  applyEventMail(rewards, [event, other], [], [post], noItem, noItem);
  assert.equal(rewards[other.name], undefined);
  applyEventMail(rewards, [event], [], [post], noItem, noItem);
  assert.equal(rewards[event.name].groups.length, 2);
  const [signIn, mail] = rewards[event.name].groups;
  assert.deepEqual(signIn, login);
  assert.equal(mail.region, 'CN');
  assert.equal(mail.source, post.url);
  assert.deepEqual(mail.items.map(item => [item.name, item.count, item.kind]), [
    ['Full Moon Headhunting Permit', 10, 'permit'],
  ]);
  assert.match(mail.lines[0], /valid only on Some Evening of White and Mystic Blue/);
});

test('confirmed Global mail replaces the CN fallback and refuses a second count from login', () => {
  const section = { title: 'SPECIAL LOGIN EVENT OPEN', lines: ['Contents: Orundum * 600', 'Rewards will be sent via in-game mail.'] };
  const globalPost = { url: 'https://www.arknights.global/news/1' };
  const globalLogin = { kind: 'login', title: 'Sign-in', items: [{ name: 'Orundum', count: 600 }] };
  const rewards = { [event.name]: { groups: [globalLogin] } };
  const resolve = name => ({ name, kind: 'currency' });
  applyEventMail(rewards, [event], [], [post], resolve, noItem);
  applyEventMail(rewards, [event], [{ event, post: globalPost, sections: [section] }], [post], resolve, noItem);
  assert.equal(rewards[event.name].groups.length, 2);
  const [, mail] = rewards[event.name].groups;
  assert.equal(mail.source, globalPost.url);
  assert.equal(mail.items[0].count, 600);
  assert.equal(mail.includedInLogin, true);
});

test('unknown quantities appear as notice details and paid outfit extras stay out', () => {
  const lines = ['A reward will be sent via in-game mail.'];
  const mail = eventMailSection({ title: 'Daily mail rewards', lines }, post, 'Global', noItem);
  assert.deepEqual(mail.items, []);
  assert.deepEqual(mail.lines, lines);
  assert.equal(eventMailSection({ title: 'OUTFIT SALE', lines }, post, 'Global', noItem), null);
});
