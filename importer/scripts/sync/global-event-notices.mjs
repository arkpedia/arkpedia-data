/** Official EN announcements can confirm dates before the client ships its tables. */
import { reviewedGlobalEvent, reviewed } from '../lib/regional-event-notices.mjs';
import { newsSections, parseNoticeWindow, postEventName } from '../build/official-news.mjs';
import { lineupNameLookup } from './catalogue-model.mjs';
import { globalBannerNotices } from './global-client-banners.mjs';
import { serverDay, SERVER_TIME } from '../../lib/time/servers.mjs';

const DAY = 86400000;
const bare = name => String(name ?? '').replace(/\[[^\]]*\]/g, '').replace(/\s+rerun\s*$/i, '')
  .normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
const jointOrdinal = banner => /^(?:\[jo\]\s*)?Joint Operation\s+#?(\d+)$/i.exec(banner.name)?.[1];
const sameSet = (a, b) => Array.isArray(a) && a.length === b.length && b.every(name => a.includes(name));
export const officialEN = source => /^https:\/\/(?:www\.)?arknights\.global\/news\/\d+\/?$/.test(source ?? '');
const days = span => `${serverDay(Date.parse(span.startAt) / 1000, SERVER_TIME.en.offset)}–${serverDay((Date.parse(span.endAt) - 1) / 1000, SERVER_TIME.en.offset)}`;
const valid = span => span && Date.parse(span.endAt) > Date.parse(span.startAt) && Date.parse(span.endAt) - Date.parse(span.startAt) <= 60 * DAY;

/** Read stage phases separately from the encompassing event/store duration. */
export function eventNoticeWindow(post) {
  const eventName = bare(postEventName(post.title));
  const section = newsSections(post.lines ?? []).find(({ title }) =>
    /(?:SIDESTORY|SIDE STORY|STORY COLLECTION|INTERMEZZI|COLLAB EVENT)/i.test(title)
    || (/^CONTINGENCY CONTRACT\b.*\bOPEN$/i.test(title) && bare(postEventName(title)) === eventName)
    || (/ LIMITED-TIME EVENT OPEN$/i.test(title) && bare(postEventName(title)) === eventName));
  if (!section) return null;
  // Story Collections put the interval on the heading itself. A separate heading
  // may be followed by a stage name and then DURATION (e.g. reruns).
  const stageHeading = /^EVENT STAGES? DURATION\b/i;
  const durations = section.lines.flatMap((line, index) => {
    const inline = /^EVENT STAGES? DURATION:\s*\S/i.test(line);
    if (!inline && !/^DURATION:/i.test(line)) return [];
    const preceding = section.lines.slice(Math.max(0, index - 2), index);
    const stage = inline || preceding.some(text => /^Phase\s+\d|^EVENT STAGES? DURATION:?$/i.test(text))
      && !/^REWARDS:/i.test(section.lines[index + 1] ?? '');
    return [{ index, span: parseNoticeWindow(line, post.publishTime), stage }];
  });
  const phases = durations.filter(row => row.stage);
  // A stage heading with an unreadable interval must not fall back to the shop's later close.
  const hasStages = section.lines.some(line => /^Phase\s+\d/i.test(line) || stageHeading.test(line));
  const phaseCount = section.lines.filter(line => /^Phase\s+\d/i.test(line)).length;
  if (phaseCount && phases.length !== phaseCount) return null;
  const selected = hasStages ? phases : durations.slice(0, 1);
  if (!selected.length || selected.some(row => !valid(row.span))) return null;
  const startAt = selected.map(row => row.span.startAt).sort()[0];
  const endAt = selected.map(row => row.span.endAt).sort().at(-1);
  const span = { startAt, endAt, timingSource: post.url };
  if (!valid(span)) return null;
  const shops = durations.filter((row, index) => {
    const following = section.lines.slice(row.index + 1, durations[index + 1]?.index ?? section.lines.length).join('\n');
    const rewardTrack = row.index > 0 && /^\[[^\]]+\]$/.test(section.lines[row.index - 1])
      && /^REWARDS:/i.test(section.lines[row.index + 1] ?? '');
    return valid(row.span) && (/redeem items from/i.test(following) || rewardTrack)
      && row.span.startAt <= endAt && row.span.endAt >= endAt;
  });
  const closes = [...new Set(shops.map(row => row.span.endAt))];
  return { ...span, ...(closes.length === 1 ? { shopEndAt: closes[0] } : {}) };
}

/** Mutate only uniquely named runs, with explicit official windows and provenance. */
export function reconcileGlobalEventNotices({ events, banners, posts, operators = [], now = Date.now(), onProblem = () => {} }) {
  const changes = [];
  const operatorNamed = operators.length
    ? lineupNameLookup(operators.flatMap(op => [op.name, ...(op.aliases ?? [])].map(name => [name, op])))
    : null;
  const recent = posts.filter(post => officialEN(post.url) && Number.isFinite(post.publishTime)
    && post.publishTime >= now - 45 * DAY && post.publishTime <= now + DAY).sort((a, b) => a.publishTime - b.publishTime);
  for (const post of recent) {
    const name = bare(reviewedGlobalEvent(post) ?? postEventName(post.title));
    const matches = events.filter(event => !event.modeId && bare(event.name) === name
      && /rerun/i.test(event.name) === /rerun/i.test(post.title));
    if (matches.length !== 1) { if (matches.length > 1) onProblem(post, 'Ambiguous event identity'); continue; }
    const event = matches[0], span = eventNoticeWindow(post);
    if (!span) { onProblem(post, 'Unreadable event stage duration'); continue; }
    if (Date.parse(span.endAt) < now - 45 * DAY) continue;
    const previousEnd = Date.parse(event.global?.endAt ?? String(event.global?.dateRange ?? '').split(/[–—]/)[1]?.replaceAll('/', '-'));
    if (Number.isFinite(previousEnd) && Math.abs(previousEnd - Date.parse(span.endAt)) > 120 * DAY) {
      onProblem(post, 'Announcement does not match the recorded event run'); continue;
    }
    const next = { ...event.global, ...span, dateRange: days(span), note: null };
    if (JSON.stringify(next) !== JSON.stringify(event.global)) { event.global = next; changes.push(event.name); }
  }
  // Normalize the new crossover heading here, before the shared legacy banner parser.
  // Its application copy stays identical while this import can ship independently.
  const bannerPosts = recent.map(post => ({ ...post, lines: (post.lines ?? []).map(line =>
    line.replace(/^(\d{2}\s+)\[[^\]]*\]\s+(?=(?:LIMITED|LIMITED-TIME|SPECIAL|STANDARD) HEADHUNTING)/i, '$1')) }));
  for (const notice of globalBannerNotices(bannerPosts)) {
    if (notice.kind === 'JOINT') {
      if (!valid(notice) || Date.parse(notice.endAt) < now - 45 * DAY) continue;
      const sourcePost = recent.find(p => p.url === notice.source) ?? { id: notice.source, url: notice.source };
      const rawSix = notice.six ?? [], rawFive = notice.five ?? [];
      let resolvedSix = rawSix, resolvedFive = rawFive;
      if (operatorNamed) {
        const sixOps = rawSix.map(operatorNamed), fiveOps = rawFive.map(operatorNamed);
        if (sixOps.some(op => op?.rarity !== 6) || fiveOps.some(op => op?.rarity !== 5)) {
          onProblem(sourcePost, 'Unreadable Joint Operation lineup');
          continue;
        }
        resolvedSix = sixOps.map(op => op.name);
        resolvedFive = fiveOps.map(op => op.name);
      }
      if (new Set(resolvedSix).size !== 4 || new Set(resolvedFive).size !== 6 || resolvedSix.length !== 4 || resolvedFive.length !== 6) {
        onProblem(sourcePost, 'Unreadable Joint Operation lineup');
        continue;
      }

      const joints = banners.filter(b => b.pull_type === 'joint');
      const noticeDays = days(notice);
      let banner = null;
      const currentRun = joints.filter(b => b.global_window?.timingSource === notice.source
        || (!b.global_date_estimated && b.global_date === noticeDays));
      if (currentRun.length > 1) {
        onProblem(sourcePost, 'Ambiguous Joint Operation run');
        continue;
      }
      if (currentRun.length === 1) {
        banner = currentRun[0];
      } else {
        const sixKey = list => [...list].sort().join('\0');
        const targetSix = sixKey(resolvedSix);
        const unconfirmed = joints.filter(b => !b.globalPoolId && !b.global_window?.timingSource);
        const bySix = unconfirmed.filter(b => Array.isArray(b.six_stars) && b.six_stars.length === 4 && sixKey(b.six_stars) === targetSix);
        if (bySix.length === 1) {
          banner = bySix[0];
        } else {
          const confirmedOrdinals = joints
            .filter(b => b.globalPoolId || (b.global_window?.timingSource && !b.global_date_estimated))
            .map(b => Number(jointOrdinal(b)))
            .filter(Number.isFinite);
          if (!confirmedOrdinals.length) {
            onProblem(sourcePost, 'No confirmed Joint Operation predecessor');
            continue;
          }
          const nextOrdinal = Math.max(...confirmedOrdinals) + 1;
          const byOrdinal = unconfirmed.filter(b => Number(jointOrdinal(b)) === nextOrdinal);
          if (byOrdinal.length > 1) {
            onProblem(sourcePost, 'Ambiguous Joint Operation edition');
            continue;
          }
          if (byOrdinal.length === 1) {
            banner = byOrdinal[0];
          } else if (joints.some(b => Number(jointOrdinal(b)) === nextOrdinal)) {
            onProblem(sourcePost, 'Joint Operation edition already confirmed');
            continue;
          } else {
            banner = {
              name: `Joint Operation #${nextOrdinal}`,
              category: 'special',
              pull_type: 'joint',
              year: Number(noticeDays.slice(0, 4)),
              cn_date: null,
              global_date: null,
              banner_image: `/headhunting-banner-images/Joint Operation ${nextOrdinal}.webp`,
              linked_event: null,
              six_stars: [],
              five_stars: [],
              four_stars: [],
              rate_up_six_stars: [],
              lineupSource: 'pending',
            };
            banners.push(banner);
          }
        }
      }

      const previousEnd = Date.parse(banner.global_window?.endAt
        ?? (!banner.global_date_estimated && banner.global_date ? String(banner.global_date).split(/[–—]/)[1]?.replaceAll('/', '-') : undefined));
      if (Number.isFinite(previousEnd) && Math.abs(previousEnd - Date.parse(notice.endAt)) > 120 * DAY) {
        onProblem(sourcePost, 'Announcement does not match the recorded Joint Operation run');
        continue;
      }

      const before = JSON.stringify(banner);
      const nextSix = sameSet(banner.six_stars, resolvedSix) ? banner.six_stars : resolvedSix;
      const nextFive = sameSet(banner.five_stars, resolvedFive) ? banner.five_stars : resolvedFive;
      const ord = jointOrdinal(banner);
      Object.assign(banner, {
        global_date: noticeDays,
        global_date_estimated: false,
        globalScheduleStatus: 'announced',
        global_window: { startAt: notice.startAt, endAt: notice.endAt, timingSource: notice.source },
        six_stars: nextSix,
        five_stars: nextFive,
        four_stars: [],
        rate_up_six_stars: [],
        lineupSource: 'announcement',
        ...(!banner.banner_image && ord ? { banner_image: `/headhunting-banner-images/Joint Operation ${ord}.webp` } : {}),
      });
      delete banner.globalLineupPending;
      delete banner.globalForecastWithdrawn;
      delete banner.schedule_anchor;
      delete banner.announcedLineup;
      if (JSON.stringify(banner) !== before) changes.push(banner.name);
      continue;
    }
    if (!notice.name || !valid(notice)) continue;
    const matches = banners.filter(banner => !['joint', 'orienteering'].includes(banner.pull_type)
      && [banner.name, ...(banner.aliases ?? [])].some(name => bare(name) === bare(notice.name))
      && /rerun/i.test(banner.name) === /rerun/i.test(notice.name));
    if (matches.length !== 1) continue;
    const banner = matches[0];
    const previousEnd = Date.parse(banner.global_window?.endAt ?? String(banner.global_date ?? '').split(/[–—]/)[1]?.replaceAll('/', '-'));
    if (Number.isFinite(previousEnd) && Math.abs(previousEnd - Date.parse(notice.endAt)) > 120 * DAY) continue;
    const before = JSON.stringify(banner);
    Object.assign(banner, { global_date: days(notice), global_date_estimated: false, globalScheduleStatus: 'announced',
      global_window: { startAt: notice.startAt, endAt: notice.endAt, timingSource: notice.source } });
    // A named Global featured banner can differ from the CN forecast. Only
    // accept a complete, resolved lineup for the same six-star headliner.
    if (banner.pull_type === 'featured' && operatorNamed && notice.six?.length === 1 && notice.five?.length === 2) {
      const [six] = notice.six.map(operatorNamed), five = notice.five.map(operatorNamed);
      if (six?.rarity === 6 && sameSet(banner.six_stars, [six.name]) && five.every(op => op?.rarity === 5)
        && new Set(five.map(op => op.name)).size === 2) {
        const names = five.map(op => op.name);
        if (!sameSet(banner.five_stars, names)) banner.five_stars = names;
        banner.lineupSource = 'announcement';
      } else {
        onProblem(recent.find(post => post.url === notice.source), 'Unresolved featured lineup');
      }
    }
    delete banner.schedule_anchor;
    delete banner.globalForecastWithdrawn;
    if (JSON.stringify(banner) !== before) changes.push(banner.name);
  }
  return changes;
}

/** EN-only: do not project an English announcement into JP/KR confirmation. */
export function applyAnnouncedENWindows(eventWindows, bannerWindows, events, banners) {
  for (const event of events) {
    const span = event.global;
    if (event.modeId || !officialEN(span?.timingSource) || !valid(span) || /estimat|predict/i.test(span.note ?? '')) continue;
    eventWindows[event.name] = { ...eventWindows[event.name], startAt: span.startAt, endAt: span.endAt,
      ...(span.shopEndAt ? { shopEndAt: span.shopEndAt } : {}), timingSource: span.timingSource, status: 'announced', ...(event.activityId ? { activityId: event.activityId } : {}) };
  }
  for (const banner of banners) {
    const span = banner.global_window;
    if (banner.globalScheduleStatus !== 'announced' || banner.global_date_estimated || !officialEN(span?.timingSource) || !valid(span)) continue;
    bannerWindows[banner.name] = { ...bannerWindows[banner.name], ...span, status: 'announced', ...(banner.globalPoolId ? { poolId: banner.globalPoolId } : {}) };
  }
}

/** Fill reviewed campaigns and banners the client or the in-game board does not carry yet. EN
 * timing still comes from the parsed article. Never apply another server's announcement.
 * A JP or KR row names an `event` or a `banner`; an event's store that outlives its stages has
 * its own close (`shopEndAt`), without which a page reads the store as closing with them. */
export function applyReviewedEventNotices(server, eventWindows, events, bannerWindows = {}, banners = []) {
  for (const row of reviewed) {
    if (row.server !== server) continue;
    const [windows, records, name] = row.banner ? [bannerWindows, banners, row.banner] : [eventWindows, events, row.event];
    const record = records.find(entry => entry.name === name);
    if (!record) continue;
    const current = windows[name];
    if (server === 'en' && current?.timingSource !== row.timingSource) continue;
    const { startAt, endAt, shopEndAt, timingSource, localName, boardName, art } = row;
    if (server !== 'en' && (!valid(row) || (shopEndAt && !(Date.parse(shopEndAt) >= Date.parse(endAt))))) throw new Error(`Invalid event notice: ${timingSource}`);
    windows[name] = { ...current, ...(server === 'en' ? {} : { startAt, endAt, ...(shopEndAt ? { shopEndAt } : {}), timingSource, status: 'announced' }),
      // The game's id for the event, where its record has one: pages match a server's row to Global's by it.
      localName, ...(server !== 'en' && record.activityId && !current?.modeId ? { activityId: current?.activityId ?? record.activityId } : {}), ...(boardName ? { boardName } : {}), art: current?.art ?? art };
  }
}
