/** CN paid offers remain a separate, source-scoped preview until Global announces its own list. */
import { cnSections, cnWindow } from './cn-news.mjs';
import { eventWindow } from '../lib/event-records.mjs';

const packHeading = line => String(line).match(/^\[([^\]]+)\]\s*(.*)$/);
const saleSection = section => /组合包|礼包/.test(section.title) && /限时|售卖|上架/.test(section.title);
const freeRollSection = section => /限定寻访每日赠送|每日免费寻访/.test(section.title);

/** Build a CN-name -> canonical English operator name translator from operator records and optional CN tables. */
export function cnOperatorTranslator(operators = [], cn = null) {
  const byCn = new Map();
  const byId = new Map();
  for (const op of operators) {
    if (!op?.name) continue;
    byCn.set(op.name, op.name);
    if (op.internalName) byId.set(op.internalName, op.name);
    for (const key of ['Simplified Chinese', 'Chinese', 'CN', 'zh']) {
      const value = op.otherLanguages?.[key];
      if (typeof value === 'string' && value.trim()) byCn.set(value.trim(), op.name);
    }
  }
  for (const [id, char] of Object.entries(cn?.characters ?? {})) {
    const english = byId.get(id);
    if (english && char?.name) byCn.set(char.name.trim(), english);
  }
  return name => byCn.get(String(name ?? '').trim()) ?? String(name ?? '').trim();
}

function formatCnTicketDescription(rawDesc) {
  const star = /6★|六星|6星/.test(rawDesc) ? '6★ ' : /5★|五星|5星/.test(rawDesc) ? '5★ ' : '';
  if (/中坚寻访/.test(rawDesc) && !/不包含.*中坚/.test(rawDesc)) {
    return `Select one ${star}Operator from the Kernel Headhunting pool.`;
  }
  if (/标准寻访/.test(rawDesc)) {
    const cutoff = rawDesc.match(/「([^」]+)」/)?.[1];
    const excludes = /不包含.*中坚/.test(rawDesc) ? ' (excluding Kernel Headhunting operators)' : '';
    return cutoff
      ? `Select one ${star}Operator from the Standard Headhunting pool up to '${cutoff}'${excludes}.`
      : `Select one ${star}Operator from the Standard Headhunting pool${excludes}.`;
  }
  return `Select one ${star}Operator from the featured pool.`;
}

function formatCnExpiry(line) {
  const m = String(line ?? '').match(/(\d{4})年(\d{1,2})月(\d{1,2})日\s*(\d{1,2}:\d{2})/);
  if (m) return `Expires: ${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')} ${m[4]} (UTC+8)`;
  return String(line ?? '').trim();
}

function parseCnOperatorList(text, translateOperator) {
  const bracketed = [...String(text ?? '').matchAll(/【([^】]+)】/g)].map(m => m[1].trim()).filter(Boolean);
  const raw = bracketed.length ? bracketed : String(text ?? '').replace(/[。.]\s*$/, '').split(/[、，,]/).map(s => s.trim()).filter(Boolean);
  return raw.map(translateOperator);
}

/** Parse CN paid (block format) and free (inline parenthetical) selector tickets from a CN notice section. */
export function cnSelectorTickets(section, source, { localize = name => ({ name, kind: 'other' }), translateOperator = name => name } = {}) {
  const tickets = {};
  const lines = section.lines ?? [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // 1. Block format in pack sections:
    //    "感谢庆典干员凭证： 使用后可在「辟路之人」及之前的标准寻访卡池范围内自选一位6★干员..."
    const blockMatch = line.match(/^([^：:\[\]\n]{2,30}(?:干员凭证|调用凭证|自选凭证|自选券))\s*[：:]\s*(.+自选一位.+)$/);
    if (blockMatch) {
      const rawName = blockMatch[1].trim();
      const rawDesc = blockMatch[2].trim();
      let operatorLine = null;
      let expiryLine = null;
      for (let j = i + 1; j < lines.length; j++) {
        const next = lines[j];
        if (packHeading(next) || /^(?:组合包|礼包)内容[：:]/.test(next)) break;
        if (!operatorLine && next.includes('、') && !/^(?:注意|◆)/.test(next) && !/过期时间/.test(next)) {
          operatorLine = next;
          continue;
        }
        if (/过期时间/.test(next)) {
          expiryLine = next;
          break;
        }
      }
      if (operatorLine) {
        const operators = parseCnOperatorList(operatorLine, translateOperator);
        if (operators.length) {
          const key = localize(rawName).name;
          tickets[key] = {
            source,
            description: formatCnTicketDescription(rawDesc),
            ...(expiryLine ? { note: formatCnExpiry(expiryLine) } : {}),
            operators,
          };
        }
      }
      continue;
    }

    // 2. Inline parenthetical free selector permit in login / gift / special event sections:
    //    "特殊活动调用凭证*1 （使用后可在琴柳、史尔特尔...中自选一位六星干员）"
    //    "高级干员活动调用凭证*1 （使用后可在【山】【风笛】【菲亚梅塔】【夜莺】中自选一位六星干员）"
    for (const match of line.matchAll(/([^\s：:，,、()（）【】]+(?:调用凭证|干员凭证|自选凭证|自选券))\s*[*×]\s*\d+\s*[（(]([^）)]*可在([^）)]+?)中自选一位([^）)]+))[）)]/g)) {
      const rawName = match[1].trim();
      const operators = parseCnOperatorList(match[3], translateOperator);
      if (operators.length) {
        const key = localize(rawName).name;
        if (!tickets[key]) {
          tickets[key] = {
            source,
            description: formatCnTicketDescription(match[2]),
            operators,
          };
        }
      }
    }
  }
  return tickets;
}
// Some sales spell out a year on either boundary (rename packs often span six months).
export function cnPackWindow(text, published) {
  const raw = String(text ?? '');
  const m = raw.match(/(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日\s*(\d{1,2}):(\d{2})\s*[-–~]\s*(?:(\d{4})年)?(\d{1,2})月(\d{1,2})日\s*(\d{1,2}):(\d{2})/);
  const inferred = cnWindow(raw.replace(/\d{4}年/g, ''), published);
  if (!m || !inferred) return null;
  if (!m[1] && !m[6]) return inferred;
  const year = m[1] ? +m[1] : new Date(inferred.start * 1000).getUTCFullYear();
  const start = Date.UTC(year, +m[2] - 1, +m[3], +m[4] - 8, +m[5]) / 1000;
  let endYear = m[6] ? +m[6] : year;
  let end = Date.UTC(endYear, +m[7] - 1, +m[8], +m[9] - 8, +m[10]) / 1000;
  if (!m[6] && end < start) end = Date.UTC(++endYear, +m[7] - 1, +m[8], +m[9] - 8, +m[10]) / 1000;
  return end > start ? { start, end: end + (+m[10] === 59 ? 60 : 0) } : null;
}
const isoWindow = window => window ? { start: new Date(window.start * 1000).toISOString(), end: new Date(window.end * 1000).toISOString() } : {};

/** Keep original line numbers so artwork is joined to this announcement's exact offers. */
export function cnPackSections(post, localize = name => ({ name, kind: 'other' }), translateOperator = name => name) {
  return cnSections(post).filter(saleSection).flatMap(section => {
    const sectionEnd = section.at + section.lines.length + 1;
    const firstHeading = section.lines.findIndex(line => packHeading(line));
    const sharedTime = section.lines.slice(0, firstHeading < 0 ? undefined : firstHeading).find(line => /^(?:售卖|贩售|活动)时间[：:]/.test(line));
    const common = cnPackWindow(sharedTime, post.displayTime);
    const headings = post.lines.flatMap((line, at) => {
      const match = at > section.at && at < sectionEnd && packHeading(line);
      return match ? [{ at, name: match[1].trim(), suffix: match[2] }] : [];
    });
    const packs = headings.flatMap((heading, index) => {
      // Free rename gifts are not paid packs, even when they share a sale heading.
      if (/免费/.test(heading.suffix)) return [];
      const lines = post.lines.slice(heading.at + 1, headings[index + 1]?.at ?? sectionEnd);
      const contentsAt = lines.findIndex(line => /^(?:组合包|礼包)内容[：:]/.test(line));
      if (contentsAt < 0) return [];
      const raw = lines[contentsAt].replace(/^(?:组合包|礼包)内容[：:]\s*/, '');
      const tokens = raw.split(/[、，,]/).map(s => s.trim()).filter(Boolean);
      const contents = tokens.map(token => {
        const m = token.match(/^(.+?)\s*[*×]\s*(\d+)\s*$/);
        return m && +m[2] > 0 && Number.isSafeInteger(+m[2]) ? { ...localize(m[1].trim()), count: +m[2] } : null;
      });
      // Do not invent missing quantities or publish a partially parsed contents list.
      if (!contents.length || contents.some(item => !item)) return [];
      const time = lines.find(line => /^(?:售卖|贩售|活动)时间[：:]/.test(line));
      const window = time ? cnPackWindow(time, post.displayTime) : common;
      if (!window) return [];
      return [{ name: heading.name, ...isoWindow(window), contents, at: heading.at }];
    });
    const tickets = cnSelectorTickets(section, post.url, { localize, translateOperator });
    return packs.length ? [{ ...section, endAt: sectionEnd, packs, tickets }] : [];
  });
}

/** Match a CN announcement post to its single owning event (by explicit timingSource or CN activity name + start day). */
export function matchCnPostEvent(events, post, cn) {
  const primary = cnSections(post).find(s => /关卡|主题曲|SideStory|故事集|限时活动(?:即将)?开启|合作活动开启/.test(s.title) && !/寻访|签到|家具|时装|组合包/.test(s.title) && s.lines.some(line => cnWindow(line, post.displayTime)));
  if (!primary) return null;
  const primaryWindow = primary.lines.map(line => cnWindow(line, post.displayTime)).find(Boolean);
  if (!primaryWindow) return null;
  // A festival post can also announce a museum/mode and packs opening earlier. The
  // primary event's own section/window owns its packs, never the earliest sale date.
  const sameStart = event => Math.abs((eventWindow(event, 'CN')?.start ?? Infinity) - primaryWindow.start * 1000) < 86400000;
  let candidates = events.filter(event => event.cn?.timingSource === post.url && sameStart(event));
  if (!candidates.length) candidates = events.filter(event => {
    if (!sameStart(event)) return false;
    const window = eventWindow(event, 'CN');
    return Object.values(cn?.activity?.basicInfo ?? {}).some(a => {
      if (Math.abs(a.startTime * 1000 - window.start) >= 86400000) return false;
      const name = String(a.name ?? '').replace(/\s*[-–]?\s*(?:复刻|Retrospection|Rerun)\s*$/i, '');
      return name && primary.title.includes(name);
    });
  });
  return candidates.length === 1 ? candidates[0] : null;
}

/** Match the post's explicit event source; older records need both a CN activity name and window.
 * Ambiguous posts never attach their paid offers to an arbitrary event with overlapping dates. */
export function cnPackGroups(events, posts, cn, localize, translateOperator = name => name) {
  const result = {};
  for (const post of [...posts].sort((a, b) => b.displayTime - a.displayTime)) {
    const sections = cnPackSections(post, localize, translateOperator);
    if (!sections.length) continue;
    const matched = matchCnPostEvent(events, post, cn);
    if (!matched || result[matched.name]) continue;
    result[matched.name] = sections.map(section => ({
      kind: 'packs',
      title: section.title,
      region: 'CN',
      source: post.url,
      items: [],
      packs: section.packs.map(({ at: _at, ...pack }) => pack),
      ...(Object.keys(section.tickets ?? {}).length ? { tickets: section.tickets } : {}),
    }));
  }
  return result;
}

/** Parse CN daily free headhunting pulls (`限定寻访每日赠送`) into `free-rolls` groups per matched event. */
export function cnFreeRollGroups(events, posts, cn) {
  const result = {};
  for (const post of [...posts].sort((a, b) => b.displayTime - a.displayTime)) {
    const sections = cnSections(post).filter(freeRollSection);
    if (!sections.length) continue;
    const matched = matchCnPostEvent(events, post, cn);
    if (!matched || result[matched.name]) continue;
    const groups = sections.flatMap(section => {
      const timeLine = section.lines.find(line => /^活动时间[：:]/.test(line)) ?? section.lines.find(line => cnWindow(line, post.displayTime));
      const window = cnWindow(timeLine, post.displayTime);
      if (!window) return [];
      const days = Math.round((window.end - window.start) / 86400);
      if (days <= 0) return [];
      return [{
        kind: 'free-rolls',
        title: section.title,
        source: post.url,
        region: 'CN',
        days,
        items: [{ name: 'Daily free headhunting roll', count: days, kind: 'free-roll', id: 'free-roll' }],
      }];
    });
    if (groups.length) result[matched.name] = groups;
  }
  return result;
}

/** Parse CN free selector tickets from non-pack (login / gift / special event) sections per matched event. */
export function cnFreeTicketGroups(events, posts, cn, localize = name => ({ name, kind: 'other' }), translateOperator = name => name) {
  const result = {};
  for (const post of [...posts].sort((a, b) => b.displayTime - a.displayTime)) {
    const sections = cnSections(post).filter(s => !saleSection(s));
    const parsed = sections.flatMap(section => {
      const tickets = cnSelectorTickets(section, post.url, { localize, translateOperator });
      return Object.keys(tickets).length ? [{ section, tickets, source: post.url }] : [];
    });
    if (!parsed.length) continue;
    const matched = matchCnPostEvent(events, post, cn);
    if (!matched || result[matched.name]) continue;
    result[matched.name] = parsed;
  }
  return result;
}

/** Replace the whole paid catalogue, rather than pairing translated names or retaining CN-only offers. */
export function applyCnPacks(rewards, cnGroups) {
  for (const name of new Set([...Object.keys(rewards), ...Object.keys(cnGroups)])) {
    const groups = cnGroups[name];
    const entry = rewards[name] ??= { activity: null, groups: [] };
    if (entry.groups.some(g => g.kind === 'packs' && g.region !== 'CN')) {
      entry.groups = entry.groups.filter(g => g.kind !== 'packs' || g.region !== 'CN');
      continue;
    }
    if (groups) entry.groups = [...entry.groups.filter(g => g.kind !== 'packs'), ...groups];
  }
  return rewards;
}

/** Apply CN daily free pulls when Global has not yet supplied its own `free-rolls` group. */
export function applyCnFreeRolls(rewards, cnFreeRolls) {
  for (const name of new Set([...Object.keys(rewards), ...Object.keys(cnFreeRolls)])) {
    const groups = cnFreeRolls[name];
    const entry = rewards[name] ??= { activity: null, groups: [] };
    if (entry.groups.some(g => g.kind === 'free-rolls' && g.region !== 'CN')) {
      entry.groups = entry.groups.filter(g => g.kind !== 'free-rolls' || g.region !== 'CN');
      continue;
    }
    if (groups) entry.groups = [...entry.groups.filter(g => g.kind !== 'free-rolls'), ...groups];
  }
  return rewards;
}

/** Attach CN free selector tickets (from login/gift/special sections) when Global has not supplied them. */
export function applyCnFreeTickets(rewards, cnFreeTickets) {
  for (const [name, entries] of Object.entries(cnFreeTickets)) {
    const entry = rewards[name] ??= { activity: null, groups: [] };
    const globalTicketNames = new Set(entry.groups.filter(g => g.region !== 'CN').flatMap(g => Object.keys(g.tickets ?? {})));
    for (const { section, tickets, source } of entries) {
      const remaining = Object.fromEntries(Object.entries(tickets).filter(([k]) => !globalTicketNames.has(k)));
      if (!Object.keys(remaining).length) continue;
      // Attach to an existing CN login/banner-gift/notice group if one already exists, else add a CN notice group.
      const target = entry.groups.find(g => g.region === 'CN' && (g.kind === 'login' || g.kind === 'banner-gift') && (
        g.title === section.title || Object.keys(remaining).some(k => g.items?.some(item => item.name === k))
      )) ?? entry.groups.find(g => g.kind === 'notice' && g.title === section.title);
      if (target) {
        target.tickets = { ...remaining, ...(target.tickets ?? {}) };
      } else {
        entry.groups.push({ kind: 'notice', title: section.title, source, region: 'CN', items: [], lines: section.lines.slice(0, 8), tickets: remaining });
      }
    }
  }
  return rewards;
}
