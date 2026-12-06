import { SERVER_TIME } from '../../lib/time/servers.mjs';
import { serverDay } from '../lib/server-day.mjs';

/**
 * Source integrity checks linking outfits in data/skins.json with their
 * release events in data/events/events_*.json and data/event-stores.json.
 *
 * Pure Node ESM with zero external dependencies so it runs in both
 * importer/scripts/content/check-completeness.mjs (import.yml / importer-tests.yml
 * and arkpedia-app parity copies) and scripts/validate-release.mjs (content.yml,
 * via scripts/skin-integrity.mjs).
 */

export const fold = value => String(value ?? '')
  .normalize('NFKD')
  .replace(/\p{M}/gu, '')
  .replace(/\[[^\]]*\]/g, '')
  .replace(/[^\p{L}\p{N}]/gu, '')
  .toLowerCase();

export const stripReleasePrefix = value => String(value ?? '')
  .replace(/^(?:\s*(?:\[[^\]]*\]|\((?:CN|Global|EN|JP|KR|TW)\)))+\s*/i, '')
  .trim();

const NON_EVENT_RELEASE_LABELS = [
  /^crystallization\s+sanctuary$/i,
  /^secret\s+sanctuary$/i,
  /^outfit\s+store$/i,
  /^fashion\s+review$/i,
  /^certificate\s+store$/i,
  /^packs?\s+store$/i,
  /^purchase\s+center$/i,
  /^events?\s+store$/i,
  /^(?:结晶圣所|机密圣所|采购中心|时装商店|凭证交易所)$/,
];

export const isNonEventReleaseLabel = release => {
  const bare = stripReleasePrefix(release);
  return Boolean(bare) && NON_EVENT_RELEASE_LABELS.some(pattern => pattern.test(bare));
};

const dayPart = text => /\d{4}\/\d{2}\/\d{2}/.exec(String(text ?? ''))?.[0] ?? null;

const releaseServerDay = (seconds, offset) => (Number.isFinite(seconds) ? serverDay(seconds, offset) : null);

const skinLabel = skin => {
  const id = skin?.skinId || 'unknown-skin';
  const pair = [skin?.model, skin?.name].filter(Boolean).join(' / ');
  return pair ? `${id} (${pair})` : id;
};

const list = value => (Array.isArray(value) ? value : []);

/**
 * Validate skin release links against shop/sanctuary misuse, Contingency Contract
 * Crystallization Sanctuary debuts, and event store debut skin rewards.
 *
 * Returning/permanent shop items (past free/login/milestone/CC skins resold years
 * later in another event's shop) are distinguished from debut rewards by checking
 * whether the skin debuted on the event's CN (UTC+8) or Global (UTC-7) opening day,
 * or lacks any release label at all.
 */
export function validateSkinReleaseIntegrity({ skins = [], events = [], eventStores = null } = {}) {
  const errors = [];
  const skinList = list(skins);
  const eventList = list(events);

  const skinById = new Map();
  const skinsByName = new Map();
  for (const skin of skinList) {
    if (skin?.skinId) skinById.set(skin.skinId, skin);
    const key = fold(skin?.name);
    if (!key) continue;
    if (!skinsByName.has(key)) skinsByName.set(key, []);
    skinsByName.get(key).push(skin);
  }

  const ccEvents = eventList.filter(event => /^Contingency Contract\b/i.test(stripReleasePrefix(event?.name)));
  const ccEventBareNames = new Set(ccEvents.map(event => fold(stripReleasePrefix(event.name))));

  // 1. No skin.release may be a shop or sanctuary name instead of an event name.
  for (const skin of skinList) {
    if (skin?.release && isNonEventReleaseLabel(skin.release)) {
      errors.push(`${skinLabel(skin)}: release ${JSON.stringify(skin.release)} is a shop/sanctuary name, not a release event`);
    }
  }

  // 2. Every Crystallization Sanctuary skin must link to a Contingency Contract event
  //    (specifically the CC event opening on its CN or Global debut day when present).
  for (const skin of skinList) {
    if (!/Crystallization Sanctuary|结晶圣所/i.test(String(skin?.howToObtain ?? ''))) continue;
    const skCn = releaseServerDay(skin?.cnReleaseAt, SERVER_TIME.cn.offset);
    const skGl = releaseServerDay(skin?.globalReleaseAt, SERVER_TIME.en.offset);
    const cnMatches = skCn ? ccEvents.filter(event => dayPart(event?.cn?.dateRange) === skCn) : [];
    const glMatches = skGl ? ccEvents.filter(event => dayPart(event?.global?.dateRange) === skGl) : [];
    const expectedCc = cnMatches.length === 1 ? cnMatches[0] : (glMatches.length === 1 ? glMatches[0] : null);
    const relBare = fold(stripReleasePrefix(skin?.release));

    if (expectedCc) {
      if (relBare !== fold(stripReleasePrefix(expectedCc.name))) {
        errors.push(`${skinLabel(skin)}: Crystallization Sanctuary outfit debuted with "${expectedCc.name}", but release is ${JSON.stringify(skin?.release ?? null)}`);
      }
    } else if (ccEvents.length > 0 && (!relBare || !ccEventBareNames.has(relBare))) {
      errors.push(`${skinLabel(skin)}: Crystallization Sanctuary outfit must link to a Contingency Contract event, but release is ${JSON.stringify(skin?.release ?? null)}`);
    }
  }

  // 3. Any debut `type: "skin"` reward listed in an event's rewards store (events_*.json
  //    or event-stores.json) must link back to that event in skins.json.
  //    Legitimate returning/old skins resold in later event shops have a different debut
  //    day and already record their original debut event, so they are skipped.
  const seenStorePairs = new Set();
  for (const event of eventList) {
    if (!event?.name) continue;
    const eventBareName = stripReleasePrefix(event.name);
    const eventBareFold = fold(eventBareName);
    const evCn = dayPart(event?.cn?.dateRange);
    const evGl = dayPart(event?.global?.dateRange);

    const rewardBlocks = Array.isArray(event.rewards) ? event.rewards : (event.rewards ? [event.rewards] : []);
    const wikiStoreBlocks = list(eventStores?.events?.[event.name]?.stores);
    const blocks = [...rewardBlocks, ...wikiStoreBlocks];

    for (const block of blocks) {
      for (const item of list(block?.items)) {
        if (item?.type !== 'skin') continue;
        let skin = null;
        if (item.id && skinById.has(item.id)) {
          skin = skinById.get(item.id);
        } else if (item.name) {
          const matches = skinsByName.get(fold(item.name)) ?? [];
          if (matches.length === 1) skin = matches[0];
        }
        if (!skin) continue;

        const skCn = releaseServerDay(skin.cnReleaseAt, SERVER_TIME.cn.offset);
        const skGl = releaseServerDay(skin.globalReleaseAt, SERVER_TIME.en.offset);
        const debutByDate = Boolean((evCn && skCn && evCn === skCn) || (evGl && skGl && evGl === skGl));
        const missingRelease = !String(skin.release ?? '').trim();
        if (!debutByDate && !missingRelease) continue;

        if (fold(stripReleasePrefix(skin.release)) !== eventBareFold) {
          const pairKey = `${event.name}\0${skin.skinId ?? skin.name}`;
          if (seenStorePairs.has(pairKey)) continue;
          seenStorePairs.add(pairKey);
          const storeName = block?.name || 'event store';
          errors.push(`${skinLabel(skin)}: listed as a debut skin reward in "${event.name}" (${storeName}), but skins.json release is ${JSON.stringify(skin.release ?? null)} instead of "${eventBareName}"`);
        }
      }
    }
  }

  return errors;
}
