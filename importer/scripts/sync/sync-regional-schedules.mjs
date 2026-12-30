#!/usr/bin/env node
/** Regional client facts, joined by client IDs, never by a timezone shift of Global.
 * Same immutable mirror pin as the rest of a refresh. A failed region retains its last
 * snapshot and is quarantined; an unknown regional window never borrows Global's. One the
 * client does not list yet comes from the server's own notices (regional-announcements.mjs).
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { applyAnnouncedENWindows, applyReviewedEventNotices } from './global-event-notices.mjs';
import { cnTableUrl, cnTables, pinnedRef } from '../content/pin-upstream.mjs';
import { beginStage, defaultNow } from '../lib/quarantine.mjs';
import { buildEventFarming } from './sync-event-farming.mjs';
import { cafeApi, cafeArticles, cafeSource } from './official-cafe.mjs';
import { SOCIAL_FILE } from './global-social-news.mjs';
import { regionalNewsSources } from './regional-social-news.mjs';
import { newsLines, newsSections, parseDuration, parseNoticeWindow } from '../build/official-news.mjs';
import { OFFICIAL_BULLETINS, readOfficialBulletins } from './sync-official-bulletins.mjs';
import { addBannerArt, announcedWindows, keepNoticeWindows, missingWindows, pictureReader } from './regional-announcements.mjs';
import { boardBannerItems, withBoardArt } from './regional-board.mjs';
import { archiveUrls, readRegionalArchive } from './regional-banner-archive.mjs';
import { regionalBannerNotices } from './regional-banner-notices.mjs';
import { applyRegionalBanners, localBannerId, standardAdmissions } from './regional-banners.mjs';
import { readOperatorRecords } from './sync-kernel-pool.mjs';
import { serverDay, SERVER_TIME, serverInstant } from '../../lib/time/servers.mjs';

export const OUTPUT = 'data/regional-schedules.json';
const TABLES = ['activity', 'gacha', 'stage', 'zone', 'skin', 'campaign', 'climb_tower', 'crisis_v2', 'checkin', 'item', 'sandbox_perm', 'medal', 'uniequip'];
/** The China tables moduleShowcaseWindow names an event by. */
const CHINA_TABLES = ['activity', 'uniequip'];
const fold = text => String(text ?? '').normalize('NFKC').toLowerCase().replace(/\[[^\]]*\]|\brerun\b/gi, '').replace(/[^\p{L}\p{N}]/gu, '');
const end = seconds => seconds + (seconds % 60 === 59 ? 1 : 0);
const iso = seconds => new Date(seconds * 1000).toISOString();
const window = (start, close, source) => {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(close) || start <= 0 || close <= start) return null;
  return { startAt: iso(start), endAt: iso(end(close)), timingSource: source };
};

/** A notice may move a maintenance opening, never its regional closing date. Require
 * a named record, the same regional calendar day, one unambiguous later time (<=12h).
 * Ambiguous/unreadable notices leave the client fact and its provisional provenance.
 */
export function noticeOpening(record, notices, server) {
  const original = Date.parse(record.startAt);
  const day = serverDay(original / 1000, SERVER_TIME[server].offset).split('/').map(Number);
  const times = [];
  for (const post of notices) {
    const text = `${post.title ?? ''}\n${post.lines.join('\n')}`;
    if (!fold(text).includes(fold(record.localName)) || fold(record.localName).length < 2) continue;
    const pattern = /(?:(\d{4})\s*[年년]\s*)?(\d{1,2})\s*[月월]\s*(\d{1,2})\s*[日일](?:\s*\([^)]*\)|\s*（[^）]*）)?\s*(\d{1,2}):([0-5]\d)/gu;
    const candidates = new Set();
    if (server === 'en') {
      for (const line of post.lines) {
        const parsed = parseDuration(line, post.publishTime);
        for (const stamp of parsed ? [parsed.start, parsed.end].filter(Boolean) : []) {
          const instant = Date.parse(stamp);
          if (serverDay(instant / 1000, SERVER_TIME.en.offset) !== day.map(n => String(n).padStart(2, '0')).join('/')) continue;
          if (instant >= original && instant <= original + 12 * 3600000 && instant < Date.parse(record.endAt)) candidates.add(instant);
        }
      }
    }
    for (const m of text.matchAll(pattern)) {
      const year = m[1] ? +m[1] : new Date(post.publishTime).getUTCFullYear();
      if (year !== day[0] || +m[2] !== day[1] || +m[3] !== day[2]) continue;
      const instant = serverInstant(year, +m[2], +m[3], +m[4], server) + +m[5] * 60000;
      if (instant >= original && instant <= original + 12 * 3600000 && instant < Date.parse(record.endAt)) candidates.add(instant);
    }
    if (candidates.size === 1) times.push({ startAt: new Date([...candidates][0]).toISOString(), timingSource: post.url });
  }
  // Conflicting notices need review, not whichever feed happens to sort last.
  const starts = new Set(times.map(time => time.startAt));
  return starts.size === 1 ? { ...record, ...times[0], status: 'announced' } : record;
}

/** The in-game notice board as first-party confirmation that a banner opened (data/official-
 * bulletins.json, sync-official-bulletins.mjs): its banner item links to the pool by the
 * gacha_table id. One board date for the pool, on the regional calendar day the client opens it,
 * marks the window announced. The board gives a day and no time, so it never moves an opening
 * or a closing; a notice's exact time (noticeOpening) stands, and a board date on another day is
 * left for review. The source is the announcement page of the same title and date when there is
 * exactly one, else the board item itself.
 */
export function boardOpening(record, board, server) {
  if (record.status === 'announced' || !record.poolId) return record;
  const items = boardBannerItems(board, record.poolId);
  const dates = new Set(items.map(item => item.displayDate));
  if (dates.size !== 1) return record;
  const [date] = dates;
  if (serverDay(Date.parse(record.startAt) / 1000, SERVER_TIME[server].offset).replaceAll('/', '-') !== date) return record;
  const item = items[0];
  const pages = (board.notices ?? []).filter(notice => notice.url && notice.title === item.title && notice.date === date);
  return { ...record, timingSource: pages.length === 1 ? pages[0].url : `ingame-board:${server}/${item.id}`, status: 'announced' };
}

/**
 * Global's official posts list a sale as a numbered section:
 *   "10 ... NEW ARRIVALS AT THE OUTFIT STORE" (or "RE-EDITION ... AT THE OUTFIT STORE"),
 *   "DURATION: October 14, 2026, 08:00 - November 11, 2026, 03:59 (UTC-7)",
 *   then one line per outfit, "<Series> - <Outfit> for <Operator>", up to the next section.
 * An outfit is the store outfit of that operator with that name (letters and digits only, so
 * "The Spirit Farer" is "The Spirit-Farer"), else the operator's only store outfit of that series
 * (the post calls Archetto's "Glory to the Devout" "Glory of the Devout", 2026-10-14).
 */
export function englishNoticeSkinWindows(notices, skins, { onProblem = () => {} } = {}) {
  const store = skins.filter(skin => /Outfit Store.*Originite/i.test(skin.howToObtain ?? ''));
  const groups = new Map();
  for (const post of notices) for (const section of newsSections(post.lines ?? [])) {
    const header = section.title;
    const collab = /\bCOLLAB OUTFITS NOW AVAILABLE$/i.test(header);
    if (!collab && !/AT (?:THE )?OUTFIT STORE/i.test(header)) continue;
    const problem = reason => onProblem({ post, section: section.number, reason });
    if (!collab && !/NEW ARRIVALS?|RE-EDITION/i.test(header)) { problem('Unrecognised outfit-shop heading'); continue; }
    const time = parseNoticeWindow(section.lines.find(line => /^DURATION:/i.test(line)), post.publishTime);
    if (!time || Date.parse(time.endAt) - Date.parse(time.startAt) > 60 * 86400000) { problem('Unreadable outfit-shop duration'); continue; }
    const fresh = collab ? !/RE-EDITION/i.test(header) : /NEW ARRIVALS?/i.test(header);
    const skinIds = [];
    let unresolved = false;
    for (const line of section.lines) {
      const m = line.match(/^([^:]+?)\s+[-–—]\s+(.+)\s+for\s+(.+)$/);
      if (!m) continue;
      const [, series, outfit, operator] = m.map(fold);
      // Global notice 5436 names the base form "Amiya (Caster)". Require the
      // named outfit on her base client ID so her Guard and Medic sales stay separate.
      const caster = operator === 'amiyacaster';
      const theirs = store.filter(skin => caster ? skin.skinId?.startsWith('char_002_amiya@') : fold(skin.model) === operator);
      let matches = theirs.filter(row => fold(row.name) === outfit);
      if (!matches.length && !caster) matches = theirs.filter(row => row.series && (series.startsWith(fold(row.series)) || fold(row.series).startsWith(series)));
      if (matches.length !== 1) { problem(`Unresolved outfit: ${line}`); unresolved = true; continue; }
      skinIds.push(`${matches[0].model} / ${matches[0].name}`);
    }
    if (unresolved || !skinIds.length) { if (!unresolved) problem('No outfit inventory found'); continue; }
    const key = `${post.url}/${time.startAt}/${time.endAt}/${fresh}`;
    const record = groups.get(key) ?? { event: post.title, kind: 'shop', label: fresh ? 'New outfits' : 'Returning outfits', ...time,
      skinIds: [], source: post.url, inventorySource: post.url, estimated: false, newRelease: fresh };
    record.skinIds.push(...skinIds);
    groups.set(key, record);
  }
  return [...groups.values()].map(record => ({ ...record, skinIds: [...new Set(record.skinIds)].sort() }));
}

/** Published Japanese sale paragraphs name the exact outfit. Read the following
 * explicit sale interval, never a release association or another region's shop. Global's
 * English posts read by englishNoticeSkinWindows. */
export function noticeSkinWindows(notices, tables, skins, server, options = {}) {
  if (server === 'en') return englishNoticeSkinWindows(notices, skins, options);
  const dates = /(?:(\d{4})[年년]\s*)?(\d{1,2})[月월]\s*(\d{1,2})[日일](?:[（(][^）)]*[）)])?\s*(\d{1,2}):([0-5]\d)/gu;
  const groups = new Map();
  for (const post of notices) for (const skin of skins) {
    const local = tables.skin.charSkins?.[skin.skinId];
    const name = local?.displaySkin?.skinName;
    if (!local?.isBuySkin || !name || !/Outfit Store.*Originite/i.test(skin.howToObtain ?? '')) continue;
    const index = post.lines.findIndex(line => line.startsWith(`「${name}」`));
    if (index < 0) continue;
    const after = post.lines.slice(index, index + 28).join('\n');
    if (!/販売期間|販売内容/.test(after)) continue;
    const stamp = [...after.matchAll(dates)].slice(0, 2).map(match => {
      const year = match[1] ? +match[1] : new Date(post.publishTime).getUTCFullYear();
      return serverInstant(year, +match[2], +match[3], +match[4], server) + +match[5] * 60000;
    });
    if (stamp.length !== 2 || stamp[1] <= stamp[0] || stamp[1] - stamp[0] > 60 * 86400000) continue;
    // Notices print the last minute, unlike client timestamps' last second.
    const startAt = new Date(stamp[0]).toISOString(), endAt = new Date(stamp[1] + 60000).toISOString();
    const debut = local.displaySkin.getTime * 1000;
    const fresh = Math.abs(debut - stamp[0]) < 12 * 3600000;
    const key = `${post.url}/${startAt}/${endAt}/${fresh}`;
    const record = groups.get(key) ?? { event: post.title, kind: 'shop', label: fresh ? 'New outfits' : 'Returning outfits', startAt, endAt,
      skinIds: [], source: post.url, inventorySource: post.url, estimated: false, newRelease: false };
    record.skinIds.push(`${skin.model} / ${skin.name}`);
    record.newRelease = fresh;
    groups.set(key, record);
  }
  return [...groups.values()].map(record => ({ ...record, skinIds: [...new Set(record.skinIds)].sort() }));
}

/** How far a client activity's close may sit from the event's Global close and still be its run. */
const SAME_RUN_DAYS = 60;
export function eventActivity(event, english) {
  if (event.activityId && english[event.activityId]) return event.activityId;
  const name = fold(event.name);
  const close = Date.parse(event.global?.endAt ?? String(event.global?.dateRange ?? '').split(/[–—]/)[1]?.trim().replaceAll('/', '-'));
  // A rerun reuses its original's activity, and the client table holds one run of it: the
  // run it last had. Folding drops "Rerun", so "[Rerun] The Masses' Travels Rerun" (Global,
  // estimated for 2026-11) took the original's 2025 window, and JP/KR listed the rerun as over
  // (2026-10-21). The activity must be this run: closing near the event's own Global close, or,
  // for a rerun without one, not taken at all.
  const sameRun = ([, row]) => Number.isFinite(close) ? Math.abs(end(row.endTime) * 1000 - close) <= SAME_RUN_DAYS * 86400000 : !/\brerun\b/i.test(event.name);
  const rows = Object.entries(english).filter(([, row]) => fold(row.name) === name).filter(sameRun);
  if (rows.length === 1) return rows[0][0];
  const near = rows.filter(([, row]) => Number.isFinite(close) && Math.abs(end(row.endTime) * 1000 - close) < 3 * 86400000);
  return near.length === 1 ? near[0][0] : null;
}

/** JP and KR's Contingency Contract seasons are keyed in crisis_v2_table, outside activity_table. */
export function regionalCrisisEvent(event, seasons, notices, server, source) {
  const season = event.crisisSeasonId ? seasons?.[event.crisisSeasonId] : null;
  if (!season?.name) return null;
  const span = window(season.startTs, season.endTs, source);
  if (!span) return null;
  const name = fold(season.name);
  // The KR site brackets the season name and lists the banner and shop in the same heading.
  const titled = notices.flatMap(post => {
    const displayTitle = post.title?.split(' / ')[0].trim();
    if (!displayTitle) return [];
    const title = displayTitle.replaceAll('[', '').replaceAll(']', '');
    return fold(title).includes(name) ? [{ ...post, title, displayTitle }] : [];
  });
  const record = noticeOpening({ ...span, localName: season.name }, titled, server);
  const notice = titled.find(post => post.url === record.timingSource);
  // The in-game KR board omits 시즌; match its heading using the exact client season name.
  return { ...record, ...(notice ? { localName: notice.displayTitle } : {}), ...(server === 'kr' ? { boardName: season.name } : {}) };
}

/** How long a rerun's shop stays open after its stages close, in every server's client. */
const RERUN_SHOP_HOURS = 96;

/**
 * A rerun's window, read from its original's event medals weeks before the client lists the
 * rerun's own activity. While a rerun is scheduled, each of the original's medals
 * (medal_activity_<n>side_*, medal_hidden_<n>side_*) holds a TEMP expire window that ends the
 * second before the rerun opens, then a PERM window that starts when the rerun's shop closes;
 * the stages close RERUN_SHOP_HOURS before the shop. Checked 2026-12-14 against every rerun the
 * EN, JP and KR clients list: the opening held for 28 of 29 in each server (the 29th within the
 * same minute), the shop close for all 28 with a PERM window, and the 96 hours for all 37
 * rerun activities. Joined by the event's own activity id (act<n>sre), never by name. Marked
 * datamined: read from the client, not announced. Null when the medals carry no such window.
 */
export function rerunMedalWindow(event, medals, source) {
  const number = /^act(\d+)sre$/.exec(event.activityId ?? '')?.[1];
  if (!number || !Array.isArray(medals?.medalList)) return null;
  const own = new RegExp(`^medal_(?:activity|hidden)_${number}side_`);
  const times = medals.medalList.filter(medal => own.test(medal.medalId ?? '')).flatMap(medal => medal.expireTimes ?? []);
  const openings = times.filter(row => row.type === 'TEMP' && Number.isSafeInteger(row.end) && row.end > 0).map(row => end(row.end));
  if (!openings.length) return null;
  const opening = Math.max(...openings);
  const shops = times.filter(row => row.type === 'PERM' && Number.isSafeInteger(row.start) && end(row.start) > opening).map(row => end(row.start));
  if (!shops.length) return null;
  const shopClose = Math.min(...shops);
  const close = shopClose - RERUN_SHOP_HOURS * 3600;
  if (close <= opening) return null;
  return { startAt: iso(opening), endAt: iso(close), shopEndAt: iso(shopClose), timingSource: source, status: 'datamined', activityId: event.activityId, signal: 'medal-expiry' };
}

/** The windows read from a client before it lists the event: anything that lists or announces it replaces them. */
export const DATAMINED_SIGNALS = ['medal-expiry', 'module-showcase'];

/** How far back an event only China ran still counts as to come: one Global never runs must not end the dating for good. */
const SKIPPED_DAYS = 365;

/**
 * The next major event's window, read from the newest modules weeks before the client lists the
 * event. Each batch of modules is shown as new until the next side story, vignette or main-theme
 * event opens (uniequip_table uniEquipShowEnd). That gives a time but no event. The same modules in
 * China's table name it: their own showcase there ended the second that event opened in China
 * (activity_table), so the join is module id -> China's opening -> activity id, never a name or a
 * place in a list. The two showcases can span different events: in 2025-08 a batch ended here as See
 * You Soon opened, where China had shown it on to the event after, When Elegies Are Ashes. So an
 * event China opened earlier that this server has not run leaves the batch unnamed. The reverse,
 * China's showcase ending an event sooner than this server's, is not caught. Replayed 2026-12-17
 * on every copy of the tables since 2025-08 (docs/importer.md has the figures).
 *
 * The close is not in the client yet. It is China's: the same number of days on the server's own
 * calendar, at the same clock time, and the store as long after it (all 25 such events since 2025
 * in each of EN, JP and KR).
 *
 * { activityId, window }, or null when the batch's modules disagree, China lacks them, no single
 * event opened there at that second, or an earlier one is still to come here. A showcase already over still answers: the mirror can carry the
 * event's own tables hours after it opens, and the date must not fall back to the estimate meanwhile.
 */
export function moduleShowcaseWindow({ server, modules, activities, china, source }) {
  // A batch that ends as it arrives was never shown as new: its end is no event's opening.
  const rows = Object.entries(modules?.equipDict ?? {}).filter(([, row]) => Number.isSafeInteger(row.uniEquipShowEnd) && row.uniEquipShowEnd > row.uniEquipGetTime);
  const opening = end(rows.reduce((latest, [, row]) => Math.max(latest, row.uniEquipShowEnd), 0));
  const chinese = new Set(rows.filter(([, row]) => end(row.uniEquipShowEnd) === opening).map(([id]) => china?.uniequip?.equipDict?.[id]?.uniEquipShowEnd));
  const [chinaOpening] = chinese;
  if (chinese.size !== 1 || !(chinaOpening > 0)) return null;
  const major = Object.entries(china.activity?.basicInfo ?? {}).filter(([id]) => /^act\d+(?:side|mini|mainss)$/.test(id));
  const opened = major.filter(([, row]) => end(row.startTime) === end(chinaOpening));
  if (opened.length !== 1) return null;
  if (major.some(([id, row]) => row.startTime < chinaOpening && row.startTime > chinaOpening - SKIPPED_DAYS * 86400 && !(activities?.[id]?.startTime < opening))) return null;
  const [[activityId, run]] = opened;
  const local = (seconds, place) => seconds + SERVER_TIME[place].offset * 3600;
  const midnight = seconds => seconds - seconds % 86400;
  const close = midnight(local(opening, server)) + local(end(run.endTime), 'cn') - midnight(local(end(run.startTime), 'cn')) - SERVER_TIME[server].offset * 3600;
  if (!(close > opening)) return null;
  const store = end(run.rewardEndTime) - end(run.endTime);
  return { activityId, window: { startAt: iso(opening), endAt: iso(close), ...(store > 0 ? { shopEndAt: iso(close + store) } : {}), timingSource: source, status: 'datamined', activityId, signal: 'module-showcase' } };
}

export function buildRegionalSchedule({ server, tables, english, china, events, banners, skins, stages, contents, rewards = [], notices = [], board = null, shopOverrides = [], onProblem, base }) {
  const source = table => `${base}/${table}_table.json`;
  if (Object.keys(tables.activity?.basicInfo ?? {}).length < 100 || (tables.gacha?.gachaPoolClient?.length ?? 0) < 100
    || Object.keys(tables.zone?.weeklyAdditionInfo ?? {}).length < 9 || Object.keys(tables.stage?.stages ?? {}).length < 1000) throw new Error(`Incomplete ${server} client tables`);
  const activities = Object.fromEntries(Object.entries(tables.activity.basicInfo).flatMap(([id, row]) => {
    const span = window(row.startTime, row.endTime, source('activity'));
    if (!span) return [];
    const close = end(row.rewardEndTime);
    const record = { ...span, localName: row.name, ...(close > end(row.endTime) ? { shopEndAt: iso(close) } : {}) };
    return [[id, noticeOpening(record, notices, server)]];
  }));
  const eventWindows = Object.fromEntries(events.flatMap(event => {
    const id = eventActivity(event, english.activity.basicInfo);
    return id && activities[id] ? [[event.name, { ...activities[id], activityId: id }]] : [];
  }));
  if (server !== 'en') {
    for (const event of events) {
      const record = regionalCrisisEvent(event, tables.crisis_v2?.seasonInfoDataMap, notices, server, source('crisis_v2'));
      if (record) eventWindows[event.name] = record;
    }
  }
  // Permanent themes have an opening, not an invented event close. A single
  // calendar-day marker lets Schedule show launch day while the mode stays permanent.
  for (const event of events.filter(event => event.modeId)) {
    const topic = tables.sandbox_perm?.basicInfo?.[event.modeId];
    if (!topic?.topicStartTime) continue;
    const startAt = iso(topic.topicStartTime);
    eventWindows[event.name] = { startAt, endAt: iso(topic.topicStartTime + 86400),
      releaseDate: serverDay(topic.topicStartTime, SERVER_TIME[server].offset), localName: topic.topicName,
      timingSource: source('sandbox_perm'), modeId: event.modeId };
  }
  // A rerun the client has scheduled but not listed yet: its original's medals carry the window
  // (rerunMedalWindow). Only where nothing better exists: an activity row, a notice and an
  // announcement (applyAnnouncedENWindows, below) all replace it.
  for (const event of events) {
    if (eventWindows[event.name]) continue;
    const record = rerunMedalWindow(event, tables.medal, source('medal'));
    if (record) eventWindows[event.name] = record;
  }
  // The next major event, on the same terms (moduleShowcaseWindow).
  const next = moduleShowcaseWindow({ server, modules: tables.uniequip, activities: tables.activity.basicInfo, china, source: source('uniequip') });
  const upcoming = next ? events.filter(event => event.activityId === next.activityId) : [];
  if (upcoming.length === 1 && !eventWindows[upcoming[0].name]) eventWindows[upcoming[0].name] = next.window;
  const pools = new Map(tables.gacha.gachaPoolClient.map(pool => [pool.gachaPoolId, pool]));
  const bannerWindows = Object.fromEntries(banners.flatMap(banner => {
    const id = localBannerId(server, banner);
    const pool = pools.get(id);
    if (!pool) return [];
    const span = window(pool.openTime, pool.endTime, source('gacha'));
    return span ? [[banner.name, boardOpening(noticeOpening({ ...span, poolId: id, localName: pool.gachaPoolName, status: 'datamined' }, notices, server), board, server)]] : [];
  }));
  if (server === 'en') applyAnnouncedENWindows(eventWindows, bannerWindows, events, banners);
  const contentWindows = {};
  for (const id of Object.keys(contents)) {
    const activity = activities[id] ?? activities[id.replace(/_[^_]+$/, '')];
    if (activity) contentWindows[id] = [Date.parse(activity.startAt) / 1000, Date.parse(activity.endAt) / 1000];
  }
  for (const season of Object.values(tables.crisis_v2.seasonInfoDataMap ?? {})) {
    if (contents[season.seasonId]) contentWindows[season.seasonId] = [season.startTs, end(season.endTs)];
  }
  const byStage = new Map(stages.map(stage => [stage.id, stage]));
  const annihilation = (tables.campaign.campaignRotateStageOpenTimes ?? []).flatMap(row => {
    const stage = byStage.get(row.stageId);
    return stage ? [{ stageId: row.stageId, slug: stage.slug, contentId: stage.content?.id ?? null, start: row.startTs, end: end(row.endTs) }] : [];
  });
  const sss = Object.values(tables.climb_tower.seasonInfos ?? {}).map(row => ({ id: row.id, number: row.seasonNum, name: row.name, start: row.startTs, end: end(row.endTs), contentIds: row.towers ?? [], replicated: Array.isArray(row.replicatedTowers) ? row.replicatedTowers : [] }));
  const weekly = Object.fromEntries(Object.entries(tables.zone.weeklyAdditionInfo).map(([id, row]) => [id, row.daysOfWeek]));
  const forceOpen = Object.values(tables.stage.forceOpenTable ?? {}).flatMap(row => {
    const span = window(row.startTime, row.endTime, source('stage'));
    return span ? [{ ...span, contentIds: row.forceOpenList ?? [] }] : [];
  });
  const skinReleases = Object.fromEntries(skins.flatMap(skin => {
    const row = tables.skin.charSkins?.[skin.skinId];
    return row?.displaySkin?.getTime > 0 ? [[`${skin.model} / ${skin.name}`, { at: iso(row.displaySkin.getTime), localName: row.displaySkin.skinName, timingSource: source('skin') }]] : [];
  }));
  // stageValidInfo is sparse; zoneValidInfo covers permanent chapter/mode openings.
  const releases = Object.fromEntries(Object.entries(tables.zone.zoneValidInfo ?? {}).filter(([, row]) => row.startTs > 0).map(([id, row]) => [id, row.startTs]));
  const farming = buildEventFarming(tables.stage, english.item).map(drop => {
    const zone = tables.stage.stages[drop.stageId]?.zoneId;
    const activityId = tables.activity.zoneToActivity?.[zone];
    const opening = activities[activityId]?.startAt;
    return opening && opening > drop.startAt ? { ...drop, startAt: opening } : drop;
  });
  const rewardWindows = {};
  const sameItems = (reward, items) => {
    const keys = rows => JSON.stringify((Array.isArray(rows) ? rows : []).map(item => [item.id ?? item.itemId, item.count]).sort());
    return keys(reward.rewards) === keys(items ?? []);
  };
  for (const reward of rewards) {
    if (!reward.startAt && !reward.endAt) continue;
    const [, id, order] = reward.id.split(':');
    const month = tables.checkin.groups?.[id];
    if (month && sameItems(reward, [month.items[Number(order) - 1]].filter(Boolean))) {
      rewardWindows[reward.id] = window(month.signStartTime, month.signEndTime, source('checkin'));
      continue;
    }
    const act = activities[id];
    if (!act) continue;
    for (const type of ['CHECKIN_ONLY', 'CHECKIN_ALL_PLAYER', 'CHECKIN_VS', 'LOGIN_ONLY']) {
      const row = tables.activity.activity?.[type]?.[id];
      const day = Object.values(row?.checkInList ?? row?.checkInDict ?? {}).find(day => String(day.order) === order);
      const items = type === 'LOGIN_ONLY' ? row?.itemList : day?.itemList ?? day?.rewardList;
      if (sameItems(reward, items)) rewardWindows[reward.id] = { ...act, endAt: act.shopEndAt ?? act.endAt };
    }
  }
  const skinWindows = [...noticeSkinWindows(notices, tables, skins, server, { onProblem }), ...shopOverrides.filter(row => row.server === server).map(({ server: _server, ...row }) => row)];
  // JP's and KR's own key art for their events and banners, from their in-game boards and KR's
  // official site headline (regional-board.mjs): an address and a hash on the window, which the
  // page shows in place of Global's when the site is in that server's mode. Global's comes from
  // the image repository.
  const art = board ? withBoardArt({ events: eventWindows, banners: bannerWindows }, board) : { events: eventWindows, banners: bannerWindows };
  applyReviewedEventNotices(server, art.events, events, art.banners, banners);
  return { farming, rewardWindows, skinWindows, sources: Object.fromEntries(TABLES.map(table => [table, source(table)])), activities, events: art.events, banners: art.banners, contents: contentWindows, weekly, forceOpen, annihilation, sss, skinReleases, releases };
}

/**
 * The windows `next` (buildRegionalSchedule) gains from JP's and KR's notices before their clients
 * list them, with the art of both (regional-announcements.mjs). Reviewed rows still win. In place.
 */
export async function addAnnouncedWindows(next, { server, notices, events, banners, board, fetcher, reader, now, onProblem, review = applyReviewedEventNotices }) {
  // A reviewed row lists its event as a client row does, so no notice is joined to it or past it.
  // A datamined window does not list it: the notice replaces that one.
  const known = { events: Object.fromEntries(Object.entries(next.events).filter(([, window]) => !(window.status === 'datamined' && DATAMINED_SIGNALS.includes(window.signal)))), banners: { ...next.banners } };
  review(server, known.events, events, known.banners, banners);
  const found = await announcedWindows({ server, notices, windows: known, events, banners, board, fetcher, reader, now, onProblem });
  const windows = { events: { ...next.events, ...found.events }, banners: { ...next.banners, ...found.banners } };
  const art = withBoardArt(windows, board);
  review(server, art.events, events, art.banners, banners);
  // The board's own name for an event joins its notices, and finds the art nothing above did.
  for (const [name, boardName] of Object.entries(found.names)) art.events[name] = { boardName, ...art.events[name] };
  const named = withBoardArt(art, board).events;
  for (const name of Object.keys(found.names)) if (!art.events[name].art && named[name].art) art.events[name] = named[name];
  addBannerArt(art.banners, server, board, notices);
  next.events = art.events;
  next.banners = art.banners;
  return found;
}

async function json(url, fetcher) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(90000) });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
}

export async function regionalNotices(server, fetcher, now, headlines = [], report = console.warn) {
  if (server === 'en') return [];
  const recent = now - 60 * 86400000;
  if (server === 'jp') {
    const body = await json('https://www.arknights.jp/api/resource/news/list?index=1&size=30&type=latest', fetcher);
    if (!Array.isArray(body.data?.rows)) throw new Error('Invalid JP notice list');
    const rows = body.data.rows.filter(row => row.publishTime >= recent);
    const result = [];
    for (const row of rows) {
      const post = (await json(`https://www.arknights.jp/api/resource/news/detail?id=${row.id}`, fetcher)).data;
      if (typeof post?.content !== 'string') throw new Error('Invalid JP notice');
      result.push({ url: `https://www.arknights.jp/news/${row.id}`, title: post.title, publishTime: post.publishTime, lines: newsLines(post.content) });
    }
    return result;
  }
  const read = async url => {
    const response = await fetcher(url, { signal: AbortSignal.timeout(20_000), redirect: 'error',
      headers: { 'user-agent': 'Arkpedia-refresh/1.0 (+https://arkpedia.net)', accept: 'application/json' } });
    if (!response.ok) throw new Error(`${response.status} ${url}`);
    return response.json();
  };
  const articles = await cafeArticles({ read, now, report });
  const result = [];
  for (const [id, item] of articles) {
    if (item.writeDateTimestamp < recent) continue;
    const headline = { url: cafeSource(id), title: item.subject, publishTime: item.writeDateTimestamp };
    headlines.push(headline);
    // Banner notices also appear on the general announcement board.
    if (item.menuId !== 3 && !(item.menuId === 2 && /헤드\s*헌팅/.test(item.subject))) continue;
    try {
      const post = (await read(cafeApi(id))).result?.article;
      if (post?.menu?.id !== item.menuId || (post.id != null && post.id !== id) || typeof post.contentHtml !== 'string') throw new Error('Invalid KR notice');
      result.push({ ...headline, lines: newsLines(post.contentHtml) });
    } catch (error) { report(error, headline.url); }
  }
  return result;
}

/**
 * A JP or KR window keeps the art already copied into the image repository (`art.path`, stamped by
 * stamp-regional-art.mjs) once the board no longer shows it, so the site keeps the server's own art
 * after the notice is gone. The board still decides: a different picture replaces it (and is
 * stamped once copied), so a wrong join can heal. Art never copied is not kept, as before. Changes
 * `next` in place.
 */
export function keepMirroredArt(next, previous) {
  for (const kind of ['events', 'banners']) for (const [name, old] of Object.entries(previous?.[kind] ?? {})) {
    const row = next[kind]?.[name];
    if (!row || !old?.art?.path || kind === 'banners' && old.poolId && old.poolId !== row.poolId) continue;
    if (!row.art || row.art.sha1 === old.art.sha1) row.art = old.art;
  }
}

/** A run that could not read China's tables keeps the window an earlier one named. In place. */
export function keepShowcaseWindow(next, previous) {
  for (const [name, old] of Object.entries(previous?.events ?? {})) {
    if (old.signal === 'module-showcase' && old.status === 'datamined' && !next.events[name]) next.events[name] = old;
  }
}

const UNANNOUNCED = 'Global release unannounced';
// The notes that mark a calendar date as a guess (lib/time/releaseTiming.ts reads the same words).
const ESTIMATE = /estimat|predict|unannounced|withdrawn/i;
const fromSignal = window => /\/(?:medal|uniequip)_table\.json$/.test(window?.timingSource ?? '');

/**
 * The Global calendar record (data/events) for a window read before the client lists the event
 * (rerunMedalWindow, moduleShowcaseWindow), so every page that reads the record dates it, not only
 * Schedule. It fills only a record with no Global date of its own, and it gives the record back its
 * unannounced state when the client stops carrying the window and nothing else dates it. Once the
 * client lists the event, the event-windows stage copies its activity window over this one, and
 * an announcement replaces both. Returns the new `global`, or null when nothing changes.
 */
export function dataminedGlobal(global, time) {
  if (!global) return null;
  // No `status` on the record: the table's client URL already reads as datamined
  // (lib/time/releaseTiming.ts), and a status would outlive the window when another stage or an
  // announcement replaces it by spreading the record.
  const ours = fromSignal(global);
  // An announcement over such a window keeps its fields (applyAnnouncedENWindows spreads it):
  // only a window still datamined is the signal's.
  if (DATAMINED_SIGNALS.includes(time?.signal) && time.status === 'datamined') {
    // A date the calendars only estimated ("ESTIMATED Global date, ...") is no date: the signal
    // replaces it, and it is kept (priorEstimate) to come back if the client drops the window.
    const estimate = !global.startAt && (!global.dateRange || ESTIMATE.test(global.note ?? ''));
    if (!ours && !estimate) return null;
    const dateRange = `${serverDay(Date.parse(time.startAt) / 1000, SERVER_TIME.en.offset)}–${serverDay(Date.parse(time.endAt) / 1000, SERVER_TIME.en.offset)}`;
    if (ours && global.startAt === time.startAt && global.endAt === time.endAt && global.shopEndAt === time.shopEndAt) return null;
    const priorEstimate = ours ? global.priorEstimate : (global.dateRange ? { dateRange: global.dateRange, note: global.note } : undefined);
    return { ...global, dateRange, startAt: time.startAt, endAt: time.endAt, shopEndAt: time.shopEndAt, timingSource: time.timingSource, note: null, ...(priorEstimate ? { priorEstimate } : {}) };
  }
  if (!ours || time) return null;
  const { startAt: _start, endAt: _end, shopEndAt: _shop, timingSource: _source, priorEstimate, ...rest } = global;
  return { ...rest, dateRange: priorEstimate?.dateRange ?? null, note: priorEstimate?.note ?? UNANNOUNCED };
}

export async function reconcileRegionalBanners({ server, next, previous, banners, operators, tables, notices, board, now, onProblem, fetcher }) {
  const inputs = { server, windows: next.banners, banners, board, notices, characters: tables.character, gachaTable: tables.gacha };
  if (fetcher) {
    try { inputs.liveArchive = await readRegionalArchive(inputs, fetcher, now); }
    catch (error) {
      console.warn(server + ' banner archive: ' + error.message);
      onProblem({ key: server + ':banner-archive', action: 'kept-previous', sourceRef: archiveUrls[server],
        reason: 'Local roster archive unavailable. Keeping verified rosters for identical runs.' });
    }
  }
  const candidates = regionalBannerNotices(inputs);
  applyRegionalBanners({ ...inputs, operators, source: next.sources.gacha, candidates, previous: previous?.banners,
    checked: new Set(notices.map(post => post.url)), now, onProblem });
  Object.assign(next, standardAdmissions({ ...inputs, operators, previous, onProblem }));
  next.bannerVersion = 1;
}

export async function syncRegionalSchedules(root, { fetcher = globalThis.fetch, now = defaultNow().getTime() } = {}) {
  const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const at = path.join(root, OUTPUT);
  const previous = fs.existsSync(at) ? read(OUTPUT) : { version: 1, servers: {} };
  const stage = beginStage(root, 'regional-schedules', now);
  const events = fs.readdirSync(path.join(root, 'data/events')).filter(name => /^events_\d{4}.json$/.test(name)).flatMap(name => read(`data/events/${name}`));
  const rewards = read('data/free-rewards.json').rewards;
  const shopOverrides = read('config/regional-shop-windows.json').entries;
  const banners = read('data/headhunting_banners.json'), skins = read('data/skins.json'), contents = read('data/stages-content.json');
  const stages = fs.readdirSync(path.join(root, 'data/stages')).filter(name => name.endsWith('.json')).map(name => read(`data/stages/${name}`));
  const operators = readOperatorRecords(root).map(entry => entry.record);
  const pin = pinnedRef('ArknightsAssets/ArknightsGamedata');
  if (!/^[a-f0-9]{40}$/.test(pin)) throw new Error('Regional schedules require a pinned upstream commit');
  const load = async server => {
    const bases = {
      en: `https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/${pin}/en/gamedata/excel`,
      jp: `https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/${pin}/jp/gamedata/excel`,
      kr: `https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/${pin}/kr/gamedata/excel`,
    };
    const base = bases[server];
    if (!base) throw new Error('Unsupported regional client');
    const loadTable = async table => {
      // The selected and nightly paths both pin the regional client
      // checkouts. Reuse those exact bytes for the banner reconciliation.
      if (server !== 'en' && ['gacha', 'character'].includes(table)) {
        return read(`.cache/upstream/en-gamedata/${server}/gamedata/excel/${table}_table.json`);
      }
      const file = path.join(root, '.cache/regional-tables', pin, server, `${table}_table.json`);
      if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
      const value = await json(`${base}/${table}_table.json`, fetcher);
      fs.mkdirSync(path.dirname(file), { recursive: true });fs.writeFileSync(file, JSON.stringify(value));
      return value;
    };
    const tables = Object.fromEntries(await Promise.all(TABLES.map(async table => [table, await loadTable(table)])));
    if (server !== 'en') tables.character = await loadTable('character');
    // Optional launch identities must never block a server's normal schedule.
    if (server !== 'en' && events.some(event => /^rogue_\d+$/.test(event.modeId))) {
      try { tables.roguelike_topic = await loadTable('roguelike_topic'); }
      catch (error) { console.warn(`${server} theme names unavailable: ${error.message}`); }
    }
    return { base, tables };
  };
  const english = (await load('en')).tables;
  // China's tables only name the next major event. Without them it keeps the date it has.
  let china = null;
  try {
    const { repository, ref } = cnTables();
    china = Object.fromEntries(await Promise.all(CHINA_TABLES.map(async table => {
      const file = path.join(root, '.cache/regional-tables', ref, 'cn', repository.split('/')[1], `${table}_table.json`);
      if (fs.existsSync(file)) return [table, JSON.parse(fs.readFileSync(file, 'utf8'))];
      const value = await json(cnTableUrl(`excel/${table}_table.json`), fetcher);
      if (/^[a-f0-9]{40}$/.test(ref)) { fs.mkdirSync(path.dirname(file), { recursive: true });fs.writeFileSync(file, JSON.stringify(value)); }
      return [table, value];
    })));
  } catch (error) {
    console.warn(`China tables: ${error.message}`);
    stage.add({ key: 'cn:tables', reason: 'The China tables that name the next major event could not be read; a date it already has is kept.', action: 'kept-previous' });
  }
  const bulletins = readOfficialBulletins(root), boards = bulletins.regions;
  const boardsBefore = JSON.stringify(bulletins);
  let pictures = null;
  const reader = async () => (pictures ??= await pictureReader());
  const servers = { ...previous.servers };
  let freshGlobal = false;
  for (const server of ['en', 'jp', 'kr']) {
    try {
      const { base, tables } = server === 'en' ? { tables: english, base: `https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/${pin}/en/gamedata/excel` } : await load(server);
      let notices = [];
      const headlines = [];
      const report = (error, url) => {
        console.warn(error.message);
        stage.add({ key: `${server}:notices:${url}`, reason: 'A regional notice could not be read. Previous confirmations are retained.', action: 'kept-previous', sourceRef: url });
      };
      try {
        const news = path.join(root, 'data/official-news/global');
        notices = server === 'en' ? (fs.existsSync(news) ? fs.readdirSync(news).filter(file => /^\d+\.json$/.test(file)).map(file => JSON.parse(fs.readFileSync(path.join(news, file), 'utf8'))) : []) : await regionalNotices(server, fetcher, now, headlines, report);
      }
      catch (error) {
        console.warn(`${server} notices: ${error.message}`);
        stage.add({ key: `${server}:notices`, reason: 'Regional official notices could not be read; prior announcement overrides are retained.', action: 'kept-previous' });
      }
      const next = buildRegionalSchedule({ server, tables, english, china, events, banners, skins, stages, contents, rewards, notices, board: server === 'en' ? null : boards[server], shopOverrides, base, onProblem: ({ post, section, reason }) => {
        if (Number.isFinite(post.publishTime) && post.publishTime < now - 60 * 86400000) return;
        stage.add({ key: `${server}:shop:${post.id ?? post.url}:${section}`, reason, action: 'kept-previous', sourceRef: post.url });
      } });
      if (!china) keepShowcaseWindow(next, previous.servers?.[server]);
      if (server !== 'en') {
        const found = await addAnnouncedWindows(next, { server, notices, events, banners, board: boards[server] ?? {}, fetcher, reader, now,
          onProblem: problem => stage.add({ action: 'kept-previous', ...problem }) });
        keepNoticeWindows(next, previous.servers?.[server], found.settled);
      }
      // A notice-feed outage or old notice leaving the bounded list cannot undo its confirmed opening.
      for (const kind of ['activities', 'events', 'banners']) for (const [id, old] of Object.entries(previous.servers?.[server]?.[kind] ?? {})) {
        const row = next[kind][id];
        if (kind === 'banners' && old.poolId && old.poolId !== row?.poolId) continue;
        if (old.status === 'announced' && row && row.endAt === old.endAt && row.status !== 'announced') {
          const preserved = { ...row, startAt: old.startAt, timingSource: old.timingSource, status: old.status };
          if (kind === 'events' && row.timingSource === `${base}/crisis_v2_table.json`) preserved.localName = old.localName;
          next[kind][id] = preserved;
        }
      }
      if (server !== 'en') {
        await reconcileRegionalBanners({ server, next, previous: previous.servers?.[server], banners, operators, tables,
          notices, board: boards[server], now, fetcher, onProblem: problem => stage.add(problem) });
        const social = fs.existsSync(path.join(root, SOCIAL_FILE)) ? read(SOCIAL_FILE).regional?.[server] : null;
        const news = regionalNewsSources(server, { events, topics: tables.roguelike_topic?.topics, windows: next.events, posts: social?.posts ?? [],
          notices: server === 'kr' ? headlines : notices, previous: previous.servers?.[server]?.newsSource });
        if (Object.keys(news).length) next.newsSource = news;
      }
      keepMirroredArt(next, previous.servers?.[server]);
      if (server !== 'en') for (const problem of missingWindows({ server, windows: next, events, banners, now })) stage.add(problem);
      // Preserve confirmed historical shops after their notice leaves the bounded feed.
      const keys = new Set(next.skinWindows.map(row => `${row.source}/${row.startAt}/${row.endAt}`));
      next.skinWindows.push(...(previous.skinParserVersion === 2 ? previous.servers?.[server]?.skinWindows ?? [] : []).filter(row => !keys.has(`${row.source}/${row.startAt}/${row.endAt}`)));
      servers[server] = next;
      if (server === 'en') freshGlobal = true;
      console.log(`${server}: ${Object.keys(next.events).length} event windows, ${Object.keys(next.banners).length} banners, ${Object.keys(next.weekly).length} daily rotations`);
    } catch (error) {
      console.warn(`${server}: ${error.message}`);
      stage.add({ key: `${server}:tables`, reason: 'Regional client tables are unavailable or incomplete; no Global schedule was substituted.', action: servers[server] ? 'kept-previous' : 'omitted-new' });
    }
  }
  await pictures?.close();
  // A KR notice picture's own art, found above, joins the board's item for every reader of the file.
  if (JSON.stringify(bulletins) !== boardsBefore) fs.writeFileSync(path.join(root, OFFICIAL_BULLETINS), `${JSON.stringify(bulletins, null, 1)}\n`);
  if (!servers.jp || !servers.kr) throw new Error('Initial JP/KR schedules are required');
  // Preserve published EN notices too: the client opening can be maintenance
  // preloading. The existing reconciler will retain this first-party correction.
  for (const file of fs.readdirSync(path.join(root, 'data/events')).filter(file => /^events_\d{4}\.json$/.test(file))) {
    const records = read(`data/events/${file}`);let changed = false;
    for (const event of records) {
      const time = servers.en?.events?.[event.name];
      const datamined = dataminedGlobal(event.global, time);
      if (datamined) { event.global = datamined;changed = true;continue; }
      if (!time || time.status !== 'announced' || event.modeId || Date.parse(time.endAt) < now - 45 * 86400000 || !event.global) continue;
      if (/^https:\/\/(?:www\.)?arknights\.global\/news\//.test(event.global.timingSource ?? '')) continue;
      event.global = { ...event.global, startAt: time.startAt, endAt: time.endAt,
        dateRange: `${serverDay(Date.parse(time.startAt) / 1000, SERVER_TIME.en.offset)}–${serverDay(Date.parse(time.endAt) / 1000, SERVER_TIME.en.offset)}`,
        timingSource: time.timingSource, note: null };changed = true;
    }
    if (changed) fs.writeFileSync(path.join(root, 'data/events', file), `${JSON.stringify(records, null, 2)}\n`);
  }
  fs.writeFileSync(at, `${JSON.stringify({ version: 1, skinParserVersion: 2, servers })}\n`);
  const status = path.join(root, '.cache', 'prepared-inputs', 'global-timing', 'ready.json');
  fs.mkdirSync(path.dirname(status), { recursive: true });
  fs.writeFileSync(status, JSON.stringify(freshGlobal));
  stage.commit();
  return servers;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) syncRegionalSchedules(process.cwd()).catch(error => { console.error(error);process.exitCode = 1; });
