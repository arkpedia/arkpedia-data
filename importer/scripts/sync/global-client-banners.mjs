import { serverDay, SERVER_TIME } from '../../lib/time/servers.mjs';
/** EN client reconciliation, independent of wiki availability and forecast dates.
 * Mutates records, preserving pool IDs and historical windows. */
import { newsSections, parseNoticeWindow } from '../build/official-news.mjs';
const days = pool => `${serverDay(pool.openTime, SERVER_TIME.en.offset)}–${serverDay(pool.endTime, SERVER_TIME.en.offset)}`;
const bare = name => String(name ?? '').replace(/\[[^\]]*\]/g, '').replace(/\s+rerun\s*$/i, '')
  .normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
const ordinal = banner => /^Orienteering #?(\d+)$/.exec(banner.name)?.[1];
export const jointOrdinal = banner => /^(?:\[jo\]\s*)?Joint Operation\s+#?(\d+)$/i.exec(banner.name)?.[1];
const valid = pool => Number.isSafeInteger(pool.openTime) && Number.isSafeInteger(pool.endTime)
  && pool.openTime > 0 && pool.endTime > pool.openTime;
const recent = (pool, now) => pool.endTime * 1000 >= now;
const EN_POOL = /_EN_/;

/** A persisted first-party announcement remains evidence when its cache is unavailable.
 * Only for these same server days: it cannot confirm a subsequently moved client run. */
export function savedGlobalBannerNotice(banner, pool) {
  const saved = banner.global_window;
  const start = Date.parse(saved?.startAt), end = Date.parse(saved?.endAt);
  return banner.globalScheduleStatus === 'announced'
    && /^https:\/\/(?:www\.)?arknights\.global\/news\/\d+(?:[#?].*)?$/.test(saved?.timingSource ?? '')
    && Number.isFinite(start) && Number.isFinite(end) && start < end
    && serverDay(start / 1000, SERVER_TIME.en.offset) === serverDay(pool.openTime, SERVER_TIME.en.offset) && serverDay((end - 1000) / 1000, SERVER_TIME.en.offset) === serverDay(pool.endTime, SERVER_TIME.en.offset)
    ? { startAt: saved.startAt, endAt: saved.endAt, source: saved.timingSource } : null;
}

export function globalBannerNotices(posts) {
  return [...posts].sort((a, b) => (a.publishTime ?? 0) - (b.publishTime ?? 0)).flatMap(post => newsSections(post.lines ?? []).flatMap(section => {
    const heading = section.title.replace(/^\[[^\]]*\]\s+/, '').replaceAll('：', ':');
    const title = /^(?:LIMITED|LIMITED-TIME|SPECIAL|STANDARD|EXCLUSIVE) HEADHUNTING(?: (OPEN|RERUN))?\s*[:–—-]\s*(.+?)(?: OPEN)?$/i.exec(heading);
    const locating = section.title === 'KERNEL LOCATING OPEN';
    const joint = /^TARGETED OPERATOR HEADHUNTING(?: OPEN)?\s*[:–—-]\s*JOINT OPERATION$/i.test(heading);
    // A rate-up list can follow DETAILS on the same line. Contract exchange
    // prices elsewhere in the section are not a second list of rate-ups.
    const lines = section.lines.flatMap(line => line.replaceAll('：', ':').split(/\s+(?=★{4,6}\s*:)/))
      .filter(line => !/Headhunting Data Contracts?\)/i.test(line));
    const durationLine = lines.find(line => /^D\s*URATION:/i.test(line))?.replace(/^D\s*URATION:/i, 'DURATION:');
    const duration = (title || locating || joint) && parseNoticeWindow(durationLine, post.publishTime);
    if (!duration) return [];
    if (joint || title) {
      const splitStars = pattern => {
        const line = lines.find(entry => pattern.test(entry));
        return line ? pattern.exec(line)[1].split(/\s*\/\s*/).map(name => name.replace(/\s*(?:\[Limited\]|\(Limited\)|\(\d+% in [456][★*] Operators\))/ig, '').trim()).filter(Boolean) : [];
      };
      const six = splitStars(/^(?:★{6}|\*{6}|6★|6\*)\s*(?:\([^)]*\))?\s*:\s*(.+)$/i);
      const five = splitStars(/^(?:★{5}|\*{5}|5★|5\*)\s*(?:\([^)]*\))?\s*:\s*(.+)$/i);
      if (joint) return [{ name: 'Joint Operation', kind: 'JOINT', ...duration, six, five, source: post.url }];
      const four = splitStars(/^(?:★{4}|\*{4}|4★|4\*)\s*(?:\([^)]*\))?\s*:\s*(.+)$/i);
      const name = title[1] === 'RERUN' ? `${title[2]} Rerun` : title[2];
      return [{ name, kind: null, ...duration, six, five, four, source: post.url }];
    }
    return [{ name: undefined, kind: 'FESCLASSIC', ...duration, source: post.url }];
  }));
}

/** Match a run by both EN server days and its name (or the Joint Operation kind).
 * Historical corrections never move a window, invent a returning boost or infer
 * that a shorter notice, such as Saileach's, withdrew a recorded operator. */
export function noticeLineupChanges(banners, notices, operators) {
  const changes = [];
  const byName = new Map();
  for (const op of operators) {
    for (const name of [op.name, ...(op.aliases ?? [])]) {
      const key = bare(name);
      byName.set(key, byName.has(key) && byName.get(key) !== op ? null : op);
    }
  }
  const resolve = (names, rarity) => {
    const found = names.map(name => byName.get(bare(name)) ?? byName.get(bare(name.split(/\s+/).reverse().join(' '))));
    return found.every(op => op?.rarity === rarity) && new Set(found).size === names.length
      ? found.map(op => op.name) : null;
  };
  const same = (a, b) => a?.length === b.length && b.every(name => a.includes(name));
  const latest = new Map();
  for (const notice of notices) {
    if (!notice.name) continue;
    const window = days({ openTime: Date.parse(notice.startAt) / 1000, endTime: Date.parse(notice.endAt) / 1000 - 1 });
    const matches = banners.filter(b => b.global_date === window && !b.global_date_estimated
      && (notice.kind === 'JOINT' ? b.pull_type === 'joint'
        : ['featured', 'limited'].includes(b.pull_type) && [b.name, ...(b.aliases ?? [])].some(name => bare(name) === bare(notice.name))));
    if (matches.length === 1) latest.set(matches[0], notice);
  }
  for (const [banner, notice] of latest) {
    const six = resolve(notice.six, 6), five = resolve(notice.five, 5), four = resolve(notice.four ?? [], 4);
    const conflict = reason => changes.push({ banner, reason, source: notice.source });
    if (!six?.length || !five?.length || !four) {
      if (!banner.globalLineupPending) conflict('Incomplete, repeated or unknown operators in the EN notice');
      continue;
    }
    const patch = {};
    if (notice.kind === 'JOINT') {
      if (six.length !== 4 || five.length !== 6) { conflict('Incomplete EN Joint Operation roster'); continue; }
      if (!same(banner.six_stars, six)) patch.six_stars = six;
    } else {
      if (!same(banner.six_stars, six) || banner.five_stars?.length !== five.length || (four.length && banner.four_stars?.length !== four.length)) {
        conflict('EN notice differs in headliner or tier size');
        continue;
      }
      if (four.length && banner.four_stars?.length === four.length && !same(banner.four_stars, four)) patch.four_stars = four;
    }
    if (!same(banner.five_stars, five)) patch.five_stars = five;
    if (Object.keys(patch).length) changes.push({ banner, patch, source: notice.source });
  }
  return changes;
}

export function reconcileGlobalClientBanners({ banners, gachaTable, operators, clientSource, posts = [], now = Date.now() }) {
  const before = JSON.stringify(banners), additions = [], quarantine = [];
  const pools = (gachaTable.gachaPoolClient ?? []).filter(pool => EN_POOL.test(pool.gachaPoolId) && valid(pool)).sort((a, b) => a.openTime - b.openTime);
  const notices = globalBannerNotices(posts);
  const roster = new Map(operators.map(op => [op.internalName, op]));
  const report = (pool, reason) => quarantine.push({ key: `banner:${pool.gachaPoolId}`, action: 'kept-previous', sourceRef: clientSource, reason });
  const special = pools.filter(pool => pool.gachaRuleType === 'SPECIAL').sort((a, b) => a.openTime - b.openTime);
  const kernelCelebrations = pools.filter(pool => pool.gachaRuleType === 'CLASSIC_ATTAIN');
  const jointPools = pools.filter(pool => pool.gachaRuleType === 'NORMAL' && pool.gachaPoolName?.trim() === 'Joint Operation').sort((a, b) => a.openTime - b.openTime);

  for (const pool of pools) {
    if (!recent(pool, now) && !banners.some(b => b.globalPoolId === pool.gachaPoolId && b.globalLineupPending)) continue;
    const holders = banners.filter(b => b.globalPoolId === pool.gachaPoolId);
    if (holders.length > 1) { report(pool, 'Several records hold this EN pool; none is rewritten.'); continue; }
    let banner = holders[0];
    const isJointPool = pool.gachaRuleType === 'NORMAL' && pool.gachaPoolName?.trim() === 'Joint Operation';
    if (!banner && pool.gachaRuleType === 'CLASSIC_ATTAIN') {
      const previous = kernelCelebrations[kernelCelebrations.indexOf(pool) - 1];
      const anchor = previous && banners.find(b => b.globalPoolId === previous.gachaPoolId);
      const number = /^Celebration - Kernel #(\d+)$/.exec(anchor?.name)?.[1];
      const candidates = number && banners.filter(b => b.name === `Celebration - Kernel #${Number(number) + 1}` && !b.globalPoolId);
      if (candidates?.length === 1) banner = candidates[0];
    }
    if (!banner && pool.gachaRuleType === 'SPECIAL') {
      // Advance only from a recorded immediate EN predecessor. Neither a CN pool ID,
      // a predicted date, nor the shared name "Orienteering Headhunting" is identity.
      const index = special.indexOf(pool), previous = special[index - 1];
      const anchors = previous && banners.filter(b => b.globalPoolId === previous.gachaPoolId && ordinal(b));
      const number = anchors?.length === 1 && previous.openTime < pool.openTime ? Number(ordinal(anchors[0])) + 1 : null;
      const candidates = number && banners.filter(b => Number(ordinal(b)) === number);
      if (!number || candidates.length > 1 || candidates[0]?.globalPoolId) {
        report(pool, 'The EN Orienteering pool has no unique recorded predecessor and edition; its forecast is left unchanged.'); continue;
      }
      banner = candidates[0];
      if (!banner) {
        banner = { name: `Orienteering #${number}`, category: 'special', pull_type: 'orienteering', year: Number(serverDay(pool.openTime, SERVER_TIME.en.offset).slice(0, 4)),
          cn_date: null, global_date: null, linked_event: null, banner_image: null, six_stars: [], five_stars: [], lineupSource: 'pending' };
        banners.push(banner); additions.push(banner.name);
      }
    }
    if (!banner && isJointPool) {
      // Claim a confirmed unlinked Joint Operation on these exact server days (e.g. from official EN news),
      // else advance strictly from the unique immediate EN Joint Operation predecessor.
      const confirmed = banners.filter(b => b.pull_type === 'joint' && !b.globalPoolId && !b.global_date_estimated && b.global_date === days(pool));
      if (confirmed.length > 1) {
        report(pool, 'Several confirmed Joint Operation records share these EN dates; none is linked.'); continue;
      }
      if (confirmed.length === 1) {
        banner = confirmed[0];
      } else {
        const index = jointPools.indexOf(pool), previous = jointPools[index - 1];
        const anchors = previous && banners.filter(b => b.globalPoolId === previous.gachaPoolId && jointOrdinal(b));
        const number = anchors?.length === 1 && previous.openTime < pool.openTime ? Number(jointOrdinal(anchors[0])) + 1 : null;
        const candidates = number && banners.filter(b => b.pull_type === 'joint' && Number(jointOrdinal(b)) === number);
        if (!number || candidates.length > 1 || candidates[0]?.globalPoolId) {
          report(pool, 'The EN Joint Operation pool has no unique recorded predecessor and edition; its forecast is left unchanged.'); continue;
        }
        banner = candidates[0];
        if (!banner) {
          banner = { name: `Joint Operation #${number}`, category: 'special', pull_type: 'joint', year: Number(serverDay(pool.openTime, SERVER_TIME.en.offset).slice(0, 4)),
            cn_date: null, global_date: null, linked_event: null, banner_image: null, six_stars: [], five_stars: [], four_stars: [], rate_up_six_stars: [], lineupSource: 'pending' };
          banners.push(banner); additions.push(banner.name);
        }
      }
    }
    if (!banner && ['SINGLE', 'LIMITED', 'LINKAGE'].includes(pool.gachaRuleType)) {
      const kind = pool.gachaRuleType === 'SINGLE' ? 'featured' : 'limited';
      const matches = banners.filter(b => b.pull_type === kind && [b.name, ...(b.aliases ?? [])].some(name => bare(name) === bare(pool.gachaPoolName)));
      // Reused names (reruns) require a recorded ID or an exact dated match from the catalogue.
      if (matches.length === 1 && !matches[0].globalPoolId
        && pools.filter(p => bare(p.gachaPoolName) === bare(pool.gachaPoolName)).length === 1) banner = matches[0];
    }
    if (!banner && pool.gachaRuleType === 'GACHAWITHSPECIFIED6') {
      const candidates = banners.filter(b => b.pull_type === 'stronghold' && !b.globalPoolId);
      if (candidates.length === 1) banner = candidates[0];
    }
    if (!banner) continue; // Other kinds have their own regional importers.
    const firstGlobalPool = !banner.globalPoolId;
    const wasPending = banner.globalLineupPending;
    const priorConfirmed = Boolean(savedGlobalBannerNotice(banner, pool));

    // Client opens may precede maintenance ending. A named official window for
    // this run wins; a shared generic title alone never identifies an edition.
    const notice = notices.filter(n => (n.kind === 'JOINT' ? isJointPool : n.kind ? n.kind === pool.gachaRuleType : bare(n.name) === bare(pool.gachaPoolName))
      && serverDay(Date.parse(n.startAt) / 1000, SERVER_TIME.en.offset) === serverDay(pool.openTime, SERVER_TIME.en.offset)
      && serverDay((Date.parse(n.endAt) - 1000) / 1000, SERVER_TIME.en.offset) === serverDay(pool.endTime, SERVER_TIME.en.offset)).at(-1) ?? savedGlobalBannerNotice(banner, pool);
    const startAt = notice?.startAt ?? new Date(pool.openTime * 1000).toISOString();
    const endAt = notice?.endAt ?? new Date((pool.endTime + (pool.endTime % 60 === 59 ? 1 : 0)) * 1000).toISOString();
    const same = banner.global_window?.startAt === startAt && banner.global_window?.endAt === endAt;
    const official = !!notice || banner.globalScheduleStatus === 'announced' && same;
    Object.assign(banner, { globalPoolId: pool.gachaPoolId, global_date: days(pool), global_date_estimated: false,
      global_window: { startAt, endAt, timingSource: notice?.source || same && banner.global_window.timingSource || clientSource },
      globalScheduleStatus: official ? 'announced' : 'datamined' });
    delete banner.globalLineupPending;
    delete banner.globalForecastWithdrawn;
    delete banner.schedule_anchor;

    if (isJointPool) {
      const hasConfirmedLineup = banner.lineupSource === 'announcement' && official && priorConfirmed && !wasPending
        && banner.six_stars?.length === 4 && banner.five_stars?.length === 6;
      const noticeSix = notice?.kind === 'JOINT' ? notice.six : [];
      const noticeFive = notice?.kind === 'JOINT' ? notice.five : [];
      if (!hasConfirmedLineup && noticeSix.length === 4 && noticeFive.length === 6) {
        const byName = new Map(operators.map(op => [bare(op.name), op]));
        const sixOps = noticeSix.map(name => byName.get(bare(name)));
        const fiveOps = noticeFive.map(name => byName.get(bare(name)));
        const validOps = operators.length === 0
          ? new Set(noticeSix).size === 4 && new Set(noticeFive).size === 6
          : sixOps.every(op => op?.rarity === 6) && fiveOps.every(op => op?.rarity === 5)
            && new Set(sixOps.map(op => op.name)).size === 4 && new Set(fiveOps.map(op => op.name)).size === 6;
        if (validOps) {
          const nextSix = operators.length ? sixOps.map(op => op.name) : noticeSix;
          const nextFive = operators.length ? fiveOps.map(op => op.name) : noticeFive;
          Object.assign(banner, { six_stars: nextSix, five_stars: nextFive, four_stars: [], rate_up_six_stars: [], lineupSource: 'announcement' });
          delete banner.announcedLineup;
          continue;
        }
      }
      if (!hasConfirmedLineup) {
        Object.assign(banner, { six_stars: [], five_stars: [], four_stars: [], rate_up_six_stars: [], lineupSource: 'pending', banner_image: null, globalLineupPending: true });
        delete banner.announcedLineup;
        report(pool, 'The EN Joint Operation pool has no confirmed Global lineup yet; timing is published with the Global lineup pending.');
        quarantine.at(-1).action = 'published-partial';
      }
      continue;
    }

    if (pool.gachaRuleType === 'GACHAWITHSPECIFIED6') {
      const ids = pool.dynMeta?.charIdList;
      if (ids?.length === 10 && new Set(ids).size === ids.length && ids.every(id => roster.get(id)?.rarity === 6)) {
        Object.assign(banner, { six_stars: ids.map(id => roster.get(id).name), lineupSource: 'client', pull_type: 'stronghold' });
      } else {
        Object.assign(banner, { six_stars: [], lineupSource: 'pending', globalLineupPending: true, banner_image: null });
        report(pool, 'Incomplete EN restricted six-star lineup.');
      }
      continue;
    }
    if (pool.gachaRuleType === 'CLASSIC_ATTAIN') {
      // The simulator derives the Global Kernel roster on the EN opening date.
      Object.assign(banner, { six_stars: [], lineupSource: 'client' });
      continue;
    }
    if (pool.gachaRuleType !== 'SPECIAL') continue;
    if (firstGlobalPool) banner.banner_image = null; // CN artwork is not EN candidate evidence.
    const dict = pool.dynMeta?.rarityPickCharDict;
    const six = dict?.TIER_6, five = dict?.TIER_5;
    const known = (ids, rarity) => Array.isArray(ids) && ids.length >= 3 && new Set(ids).size === ids.length
      && ids.every(id => roster.get(id)?.rarity === rarity);
    if (!known(six, 6) || !known(five, 5)) {
      // Never expose the source record's CN choices as an EN lineup.
      Object.assign(banner, { six_stars: [], five_stars: [], four_stars: [], rate_up_six_stars: [], lineupSource: 'pending', banner_image: null, globalLineupPending: true });
      delete banner.announcedLineup;
      report(pool, 'The EN Orienteering candidate IDs are incomplete or unknown; timing is published with the Global lineup pending.');
      quarantine.at(-1).action = 'published-partial';
      continue;
    }
    Object.assign(banner, { six_stars: six.map(id => roster.get(id).name), five_stars: five.map(id => roster.get(id).name),
      four_stars: [], rate_up_six_stars: [], lineupSource: 'client' });
    delete banner.announcedLineup;
  }
  for (const banner of banners) {
    if (['joint', 'orienteering'].includes(banner.pull_type) && banner.cnPoolId && !banner.globalPoolId && !banner.global_window?.timingSource) {
      banner.global_date_estimated = true;
      banner.globalLineupPending = true;
    }
  }
  for (const { banner, patch, reason, source } of noticeLineupChanges(banners, notices, operators)) {
    if (reason) {
      quarantine.push({ key: `banner:${banner.globalPoolId || banner.name}`, action: 'kept-previous', sourceRef: source, reason: `${banner.name}: ${reason}.` });
      continue;
    }
    Object.assign(banner, patch, { lineupSource: 'announcement' });
  }
  return { changed: before !== JSON.stringify(banners), additions, quarantine };
}
