/**
 * Aligns unconfirmed event-linked banners in headhunting_banners.json with their
 * linked event's Global dateRange (preserving any CN start-day offset and the
 * banner's own duration in days).
 *
 * Confirmed banners (globalPoolId, global_window.timingSource, or
 * globalScheduleStatus === 'announced' | 'datamined' without
 * global_date_estimated) are never modified. Banners with global_date: null
 * remain null per repository convention.
 */

const DAY_MS = 86_400_000;
const DASH = '–';
const MAX_CN_OFFSET_DAYS = 60;
const ESTIMATED_EVENT_NOTE = /estimat|predict|not officially confirmed/i;

function parseYmd(value) {
  const match = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const date = new Date(ms);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return ms;
}

export function parseDayRange(value) {
  if (typeof value !== 'string') return null;
  const parts = value.split(/[–—-]/).map((part) => part.trim());
  if (parts.length !== 2) return null;
  const startMs = parseYmd(parts[0]);
  const endMs = parseYmd(parts[1]);
  if (startMs === null || endMs === null || endMs < startMs) return null;
  return {
    startMs,
    endMs,
    durationDays: Math.round((endMs - startMs) / DAY_MS),
  };
}

function formatYmd(ms) {
  const date = new Date(ms);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}/${month}/${day}`;
}

export function hasConfirmedGlobalSchedule(banner) {
  if (!banner || banner.global_date_estimated) return false;
  return Boolean(
    banner.globalPoolId
    || banner.global_window?.timingSource
    || banner.globalScheduleStatus === 'announced'
    || banner.globalScheduleStatus === 'datamined',
  );
}

/**
 * Mutates unconfirmed event-linked banners in place so their global_date tracks
 * their linked event's Global dateRange. Returns human-readable log lines for
 * each banner changed.
 */
export function syncEstimatedBannerDates({ banners, events }) {
  const eventsByName = new Map();
  for (const event of events ?? []) {
    if (event?.name && !eventsByName.has(event.name)) {
      eventsByName.set(event.name, event);
    }
  }

  const log = [];
  for (const banner of banners ?? []) {
    if (!banner || hasConfirmedGlobalSchedule(banner)) continue;
    // Keep CN-only banners with global_date: null untouched per repo convention.
    if (!banner.global_date) continue;

    const event = (banner.linked_event && eventsByName.get(banner.linked_event))
      || (banner.schedule_anchor && eventsByName.get(banner.schedule_anchor))
      || null;
    if (!event?.global?.dateRange) continue;

    const eventGlobal = parseDayRange(event.global.dateRange);
    const bannerGlobal = parseDayRange(banner.global_date);
    if (!eventGlobal || !bannerGlobal) continue;

    const bannerCn = parseDayRange(banner.cn_date);
    const eventCn = parseDayRange(event.cn?.dateRange);
    let offsetDays = 0;
    if (bannerCn && eventCn) {
      const candidateOffset = Math.round((bannerCn.startMs - eventCn.startMs) / DAY_MS);
      if (Math.abs(candidateOffset) <= MAX_CN_OFFSET_DAYS) {
        offsetDays = candidateOffset;
      }
    }

    const durationDays = bannerGlobal.durationDays > 0
      ? bannerGlobal.durationDays
      : (bannerCn?.durationDays ?? bannerGlobal.durationDays);
    const nextStartMs = eventGlobal.startMs + offsetDays * DAY_MS;
    const nextEndMs = nextStartMs + durationDays * DAY_MS;
    const nextGlobalDate = `${formatYmd(nextStartMs)}${DASH}${formatYmd(nextEndMs)}`;

    const eventIsEstimated = ESTIMATED_EVENT_NOTE.test(event.global?.note ?? '');
    const shouldMarkEstimated = eventIsEstimated || !hasConfirmedGlobalSchedule(banner);

    const dateChanged = banner.global_date !== nextGlobalDate;
    const estimatedChanged = shouldMarkEstimated && banner.global_date_estimated !== true;
    if (!dateChanged && !estimatedChanged) continue;

    const previousDate = banner.global_date;
    banner.global_date = nextGlobalDate;
    if (shouldMarkEstimated) banner.global_date_estimated = true;

    log.push(
      dateChanged
        ? `  ${banner.name} [global est. <- ${event.name}]: ${previousDate} -> ${nextGlobalDate}`
        : `  ${banner.name} [global est. <- ${event.name}]: marked global_date_estimated=true`,
    );
  }

  return log;
}
