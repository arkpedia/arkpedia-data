import { cnEvents, cnSections } from './cn-news.mjs';
import { parseContents } from './official-news.mjs';
import { eventWindow } from '../lib/event-records.mjs';

const CN_MAIL = /邮件发放|邮件领取|邮箱内发送|游戏内邮件/;
const GLOBAL_MAIL = /\bin[- ]game mail\b|\bsent to (?:your|players['’]?) (?:in[- ]game )?mailbox|\bmail rewards\b/i;
const NON_EVENT_MAIL = /\b(?:PACKS?|OUTFITS?|MAINTENANCE|COMPENSATION|SURVEY|QUESTIONNAIRE)\b|组合包|时装|补偿|问卷/i;
const COLLAPSE = /\s+/g;
const key = value => value.normalize('NFKC').toLowerCase().replace(COLLAPSE, ' ').trim();

const aliases = new Map([
  ['一逢满月寻访凭证', { name: 'Full Moon Headhunting Permit', kind: 'permit' }],
  ['合成玉', { name: 'Orundum', kind: 'currency' }],
  ['龙门币', { name: 'LMD', kind: 'currency' }],
  ['暴行', { name: 'Savage', kind: 'operator' }],
  ['资深干员调用凭证', { name: 'Senior Operator Transfer Permit', kind: 'voucher' }],
]);

function mailItem(label, count, resolve) {
  if (!Number.isSafeInteger(count) || count <= 0) return null;
  const name = label.trim();
  const resolved = resolve(name);
  const alias = aliases.get(name);
  if (resolved || alias) return { ...resolved, ...alias, count, id: resolved?.id ?? `announcement:${name}` };
  if (/Headhunting Permit|寻访凭证/i.test(name)) {
    return { name, count, kind: 'permit', id: `announcement:${name}`,
      iconName: /ten[- ]roll|十连/i.test(name) ? 'Ten-roll Headhunting Permit' : 'Headhunting Permit' };
  }
  return null;
}

export function isEventMailSection(section, region) {
  const detected = region === 'CN' ? CN_MAIL : GLOBAL_MAIL;
  return !NON_EVENT_MAIL.test(section.title) && [section.title, ...section.lines].some(line => detected.test(line));
}

/** Only total quantities the notice explicitly publishes. Prose can still explain a mail
 * campaign whose item quantities, dates or eligibility were only shown in game. */
export function eventMailSection(section, post, region, resolve) {
  if (!isEventMailSection(section, region)) return null;
  const cn = region === 'CN';
  const detected = cn ? CN_MAIL : GLOBAL_MAIL;
  const title = section.title.endsWith('每日邮件发放') ? 'Daily mail rewards' : section.title;
  const totals = new Map();
  const add = item => {
    if (!item) return;
    const previous = totals.get(key(item.name));
    totals.set(key(item.name), { ...item, count: (previous?.count ?? 0) + item.count });
  };
  for (const line of section.lines) {
    if (cn) {
      // The total in the notice is authoritative. The daily quantity is explanatory.
      const daily = line.match(/发送(\d+)张\[([^\]]+)\][，,]\s*活动总计发放(\d+)张/);
      if (daily) {
        add(mailItem(daily[2], Number(daily[3]), resolve));
        continue;
      }
      const grant = detected.test(line) && line.match(/邮件含[^【]*【([^】]+)】\s*(?:[*×]\s*(\d+)|一张)/);
      if (grant) add(mailItem(grant[1], Number(grant[2] ?? 1), resolve));
      continue;
    }
    // Quantities structured as a Contents/Rewards list, or a single quantified gift
    // explicitly sent by mail. Eligibility and alternatives remain in the notice.
    const contents = line.match(/^(?:CONTENTS|REWARDS?):\s*(.*)$/i)?.[1];
    if (contents) {
      for (const { name, count } of parseContents(contents)) add(mailItem(name, count, resolve));
    } else if (detected.test(line)) {
      const daily = line.match(/(?:one|1)\s+\[([^\]]+)\].*\b(?:daily|each day|every day)\b.*\b(?:total(?: of)?|altogether)\s+(\d+)\b/i);
      if (daily) {
        add(mailItem(daily[1], Number(daily[2]), resolve));
        continue;
      }
      const grant = line.match(/(?:^DETAILS:\s*)?(?:After the event begins,\s*)?(.*?)\s*[*×]\s*(\d+)\s+will be sent/i);
      if (grant) add(mailItem(grant[1].replace(/^\s*\[?(?:[★*]+:|\d\* Operator)\s*/i, '').replace(/^\[|\]$/g, ''), Number(grant[2]), resolve));
    }
  }
  const persona = totals.get('full moon headhunting permit');
  const lines = persona
    ? [`One permit per day for ${persona.count} days. Each permit is valid only on Some Evening of White and Mystic Blue.`]
    : [...new Set(section.lines.filter(line => detected.test(line) || /^(?:DURATION|CONTENTS|REWARDS?|SENDING TIME|REQUIREMENT|EXPIRY DATE|邮件发放时间|邮件领取时间|邮件发放范围)[：:]/i.test(line)))].slice(0, 8);
  return { kind: 'mail', title, region, source: post.url, items: [...totals.values()], lines };
}

/** Reconcile the same region once, preferring confirmed Global mail over CN where available. */
export function applyEventMail(rewards, events, globalPosts, cnPosts, resolveGlobal, resolveCn) {
  const byEvent = new Map();
  for (const { event, post, sections } of globalPosts) {
    const mail = byEvent.get(event.name) ?? new Map();
    for (const section of sections) {
      const group = eventMailSection(section, post, 'Global', resolveGlobal);
      if (group) mail.set(group.title, group);
    }
    if (mail.size) byEvent.set(event.name, mail);
  }
  for (const post of cnPosts) {
    const sections = cnSections(post);
    const groups = sections.filter(section => sections.length === 1 || section.title !== post.title)
      .map(section => eventMailSection(section, post, 'CN', resolveCn)).filter(Boolean);
    if (!groups.length) continue;
    // One press release can announce several events. Mail is credited only to its
    // primary event, with the canonical source and the announced start both matching.
    const primary = cnEvents(post)[0];
    if (!primary) continue;
    const owners = events.filter(event => event.cn?.timingSource === post.url
      && eventWindow(event, 'CN')?.start === primary.start * 1000);
    if (owners.length === 1 && !byEvent.has(owners[0].name)) {
      byEvent.set(owners[0].name, new Map(groups.map(group => [group.title, group])));
    }
  }
  for (const [name, mail] of byEvent) {
    const entry = (rewards[name] ??= { activity: null, groups: [] });
    const otherGroups = entry.groups.filter(group => group.kind !== 'mail');
    const mailGroups = [...mail.values()].map(group => {
      // Exact inventory parity with a sign-in or banner gift indicates the same payout.
      const duplicate = /LOGIN|SIGN-IN|SIGN IN|签到/.test(group.title) && group.items.length && otherGroups.some(other =>
        ['login', 'banner-gift'].includes(other.kind) && (other.region ?? 'Global') === group.region &&
        other.items.length === group.items.length && group.items.every(item =>
          other.items.some(reward => key(reward.name) === key(item.name) && reward.count === item.count)));
      return duplicate ? { ...group, includedInLogin: true } : group;
    });
    entry.groups = [...otherGroups, ...mailGroups];
  }
  return rewards;
}
