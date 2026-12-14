import { serverDay, SERVER_TIME } from '../../lib/time/servers.mjs';
/** EN client reconciliation, independent of wiki availability and forecast dates.
 * Mutates records; existing pool IDs and historical lineups remain stable. */
import { newsSections, parseNoticeWindow } from '../build/official-news.mjs';
const days = pool => `${serverDay(pool.openTime, SERVER_TIME.en.offset)}–${serverDay(pool.endTime, SERVER_TIME.en.offset)}`;
const bare = name => String(name ?? '').replace(/\[[^\]]*\]/g, '').replace(/\s+rerun\s*$/i, '')
  .normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
const ordinal = banner => /^Orienteering #?(\d+)$/.exec(banner.name)?.[1];
const jointOrdinal = banner => /^(?:\[jo\]\s*)?Joint Operation\s+#?(\d+)$/i.exec(banner.name)?.[1];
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
    const title = /^(?:LIMITED|LIMITED-TIME|SPECIAL|STANDARD) HEADHUNTING(?: OPEN)?\s*[–—-]\s*(.+)$/i.exec(section.title);
    const locating = section.title === 'KERNEL LOCATING OPEN';
    const joint = /^TARGETED OPERATOR HEADHUNTING(?: OPEN)?\s*[:–—-]\s*JOINT OPERATION$/i.test(section.title);
    const durationLine = section.lines.find(line => /^D\s*URATION:/i.test(line))?.replace(/^D\s*URATION:/i, 'DURATION:');
    const duration = (title || locating || joint) && parseNoticeWindow(durationLine, post.publishTime);
    if (!duration) return [];
    if (joint || title) {
      const splitStars = pattern => {
        const line = section.lines.find(entry => pattern.test(entry));
        return line ? pattern.exec(line)[1].split(/\s*\/\s*/).map(name => name.trim()).filter(Boolean) : [];
      };
      const six = splitStars(/^(?:★{6}|\*{6}|6★|6\*)\s*(?:\([^)]*\))?\s*:\s*(.+)$/i);
      const five = splitStars(/^(?:★{5}|\*{5}|5★|5\*)\s*(?:\([^)]*\))?\s*:\s*(.+)$/i);
      if (joint) return [{ name: 'Joint Operation', kind: 'JOINT', ...duration, six, five, source: post.url }];
      if (six.length === 1 && five.length === 2) return [{ name: title[1], kind: null, ...duration, six, five, source: post.url }];
    }
    return [{ name: title?.[1], kind: locating ? 'FESCLASSIC' : null, ...duration, source: post.url }];
  }));
}

export function reconcileGlobalClientBanners({ banners, gachaTable, operators, clientSource, posts = [], now = Date.now() }) {
  const before = JSON.stringify(banners), additions = [], quarantine = [];
  const pools = (gachaTable.gachaPoolClient ?? []).filter(pool => EN_POOL.test(pool.gachaPoolId) && valid(pool)).sort((a, b) => a.openTime - b.openTime);
  const notices = globalBannerNotices(posts);
  const roster = new Map(operators.map(op => [op.internalName, op]));
  const report = (pool, reason) => quarantine.push({ key: `banner:${pool.gachaPoolId}`, action: 'kept-previous', sourceRef: clientSource, reason });
  const special = pools.filter(pool => pool.gachaRuleType === 'SPECIAL').sort((a, b) => a.openTime - b.openTime);
  const jointPools = pools.filter(pool => pool.gachaRuleType === 'NORMAL' && pool.gachaPoolName?.trim() === 'Joint Operation').sort((a, b) => a.openTime - b.openTime);

  for (const pool of pools) {
    if (!recent(pool, now)) continue;
    const holders = banners.filter(b => b.globalPoolId === pool.gachaPoolId);
    if (holders.length > 1) { report(pool, 'Several records hold this EN pool; none is rewritten.'); continue; }
    let banner = holders[0];
    const isJointPool = pool.gachaRuleType === 'NORMAL' && pool.gachaPoolName?.trim() === 'Joint Operation';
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
    if (!banner) continue; // Other kinds have their own regional importers.
    const firstGlobalPool = !banner.globalPoolId;
    const wasPending = Boolean(banner.globalLineupPending);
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
      const hasConfirmedLineup = banner.lineupSource === 'announcement' && official;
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
      if (!hasConfirmedLineup && firstGlobalPool && (wasPending || banner.lineupSource === 'pending')) {
        Object.assign(banner, { six_stars: [], five_stars: [], four_stars: [], rate_up_six_stars: [], lineupSource: 'pending', banner_image: null, globalLineupPending: true });
        delete banner.announcedLineup;
        report(pool, 'The EN Joint Operation pool has no confirmed Global lineup yet; timing is published with the Global lineup pending.');
        quarantine.at(-1).action = 'published-partial';
      }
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
      Object.assign(banner, { six_stars: [], five_stars: [], four_stars: [], rate_up_six_stars: [], lineupSource: 'pending', banner_image: null });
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
  return { changed: before !== JSON.stringify(banners), additions, quarantine };
}
