/**
 * Global cash offers outside dated event sales. The EN shop_client_table has
 * product identities, but no inventory or prices for these packs. Contents and
 * USD prices use https://arknights.wiki.gg/wiki/Store/Packs with the official
 * notices below taking precedence. Free packs and OP exchanges are separate.
 *
 * Exclude the retired Weekly Growth Pack (Global news/1695), Starter Advanced
 * Pack (news/299), and superseded versions of Starter and Recalibrate packs.
 */
import { packArtKey } from '../../lib/events/packArt.mjs';
import { defaultNow } from '../lib/quarantine.mjs';
import { newsSections, parseDuration } from './official-news.mjs';

// Global shop sprites staged in arkpedia-image-assets. Monthly voucher variants
// M_3 and M_4 share a sprite. An image never establishes a purchase identity.
export const shopArt = slug => `/content-art/shop-packs/${slug}.webp`;

// Global news/291 and news/2371 give explicit UTC-7 reset instants. Retain the
// next announced reset too, so clients can cross it between content refreshes.
function bonusResets(posts, now) {
  const resets = [];
  for (const post of posts) {
    if (!/^https:\/\/www\.arknights\.global\/news\/\d+$/.test(post.url)) continue;
    for (const section of newsSections(post.lines ?? [])) {
      if (!/\bORIGINIUM FIRST[- ]TIME PURCHASE RESET$/.test(section.title)) continue;
      const line = section.lines.find(value => /^RESET TIME: .*\(UTC[−-]7\)/.test(value));
      const reset = parseDuration(line, post.publishTime);
      if (reset && !reset.end) resets.push(reset.start);
    }
  }
  resets.sort();
  const instant = now.toISOString();
  const bonusResetAt = resets.findLast(time => time <= instant);
  const nextBonusResetAt = resets.find(time => time > instant);
  return { ...(bonusResetAt && { bonusResetAt }), ...(nextBonusResetAt && { nextBonusResetAt }) };
}

// https://arknights.wiki.gg/wiki/Store#Originium (Global, USD). Both bonuses
// are additional units. The smallest first purchase grants three in total.
// The GP table does not identify cash products. Imports match the live tiers.
const topUps = [
  // base, cents, first bonus, repeat bonus
  [1, 99, 2, 0],
  [6, 499, 6, 1],
  [20, 1499, 20, 4],
  [40, 2999, 40, 10],
  [66, 4999, 66, 24],
  [130, 9999, 130, 55],
];

const currency = new Set(['LMD', 'Orundum', 'Originite Prime']);
const kind = name => currency.has(name) ? 'currency' : name.endsWith('Headhunting Permit') ? 'permit'
  : name.endsWith('Battle Record') || name.startsWith('Skill Summary') ? 'material' : 'other';

export function globalStorePacks(shop, posts = [], now = defaultNow()) {
  const packs = [];
  const products = Object.values(shop.shopGPDataDict ?? {});
  function add(name, priceUsdCents, items, { goodId, period = 'once', limit = 1, sprite, artPost, artName = name, ...details }) {
    const contents = Object.entries(items).map(([name, count]) => ({ name, count, kind: kind(name) }));
    const pack = { name, period, limit, priceUsdCents, contents, ...details };
    if (period === 'month') {
      // The subscription and the starter card are not monthly-reset products.
      // Each monthly sale has its own ID. Associate only the IDs explicitly
      // named in the EN table. The current import supplies the purchase month.
      pack.goodIds = products.filter(good => /^GP_gM_\d+_M_\d+$/.test(good.goodId)
        && good.displayName === name && good.condTrigPackageType === 'NONE').map(good => good.goodId);
      if (!pack.goodIds.length) return;
    } else if (period === 'subscription') {
      if (shop.shopMonthlySubGoodId !== goodId) return;
      pack.goodId = goodId;
    } else {
      const good = shop.shopGPDataDict?.[goodId];
      if (good?.goodId !== goodId || good.displayName !== name) return;
      pack.goodId = goodId;
    }
    pack.art = shopArt(sprite ?? goodId.slice(3).toLowerCase().replaceAll('_', '-'));
    // Funding and Training share announcement sheets with other offers.
    if (artPost) pack.artKey = packArtKey(`https://www.arknights.global/news/${artPost}`, artName);
    packs.push(pack);
  }

  add('Monthly Card', 499, { 'Originite Prime': 6, 'Orundum per day': 200, 'Emergency Sanity Booster per day': 1 },
    { goodId: 'GP_mCard_1', period: 'subscription', sprite: 'monthly-card', limit: 3, cardDays: 30 });
  add('Monthly Headhunting Pack', 2599, { 'Originite Prime': 42, 'Ten-roll Headhunting Permit': 1 }, { sprite: 'm-1', period: 'month' });
  // Global news/354, news/337 and news/291. Voucher capacity increased in 2025.
  add('Monthly Chip Choice Pack', 199, { 'Automatic Chip Pack Etcher': 1 }, { sprite: 'm-2', period: 'month', limit: 2 });
  add('Material Issue Voucher Pack', 499, { 'Premium Material Voucher': 8, 'Advanced Material Voucher': 12 }, { sprite: 'm-4', period: 'month', limit: 3 });
  add('Monthly Funding Pack', 299, { LMD: 240000 }, { sprite: 'm-5', artPost: 291, artName: 'Monthly Battle Record Pack', period: 'month', limit: 3 });
  add('Monthly Battle Record Pack', 499, {
    'Strategic Battle Record': 80, 'Tactical Battle Record': 100, 'Frontline Battle Record': 160,
  }, { sprite: 'm-6', artPost: 291, period: 'month', limit: 3 });

  // Global news/337 replaced Gummy's starter with Myrtle's. The Selected Packs
  // recommendation in shop_client_table identifies the current permanent IDs.
  add('Starter Pack', 99, {
    "Operator Myrtle's Contract": 1, 'Headhunting Permit': 1, LMD: 10000, 'Drill Battle Record': 20,
  }, { goodId: 'GP_Once_106' });
  add('Starter Sync. Pack', 299, { 'Headhunting Permit': 4, LMD: 60000 }, { goodId: 'GP_Once_438', artPost: 4814 });
  // Global news/299. The exchange permit activates immediately outside the card cap.
  add('Starter Monthly Pack', 699, { 'Monthly Card Exchange Permit': 1, 'Headhunting Permit': 3 },
    { goodId: 'GP_Once_206', artPost: 299, cardDays: 30 });
  add('Starter Upgrade Pack', 999, {
    'Originite Prime': 13, LMD: 40000, 'Drill Battle Record': 40, 'Frontline Battle Record': 30, 'Tactical Battle Record': 20,
    Device: 4, Polyketon: 5, Oriron: 5, Polyester: 7, Sugar: 7, 'Orirock Cube': 10, 'Skill Summary - 1': 30, 'Skill Summary - 2': 10,
  }, { goodId: 'GP_Once_3' });
  add('Starter Furniture Pack', 999, { 'Originite Prime': 6, 'Furniture Part': 2400 },
    { goodId: 'GP_Once_4', condition: 'Requires the Furniture Store' });
  add('Starter Headhunting Pack', 1999, { 'Ten-roll Headhunting Permit': 2 }, { goodId: 'GP_Once_2' });
  add('Starter Special Training Pack', 2599, {
    'Top Operator Training Invitation Letter': 1, 'Senior Operator Training Invitation Letter': 1,
    'Professional Operator Training Invitation Letter': 2,
  }, { goodId: 'GP_Once_207', artPost: 299, artName: 'Starter Monthly Pack' });

  // Global news/4814. Registration is in UTC-7. The custom permit does not
  // contribute ordinary pulls, and the login rewards are not paid immediately.
  add('Starter Special Headhunting Pack', 2599, { 'Special Ten-roll Headhunting Permit': 1 }, {
    goodId: 'GP_NpOne_nc_7', artPost: 4814, limit: 2, condition: 'First 14 days after registration · special pool only',
    registration: { start: '2026-10-14T15:00:00.000Z', end: '2027-07-01T11:00:00.000Z', days: 14 },
    // The final eligible registration can have at most 14 more days to buy.
    end: '2027-07-15T11:00:00.000Z',
  });
  add('Starter Fit-in Pack', 99, {
    'Originite Prime from sign-ins': 1, 'Automatic Chip Etcher': 1, 'Tactical Battle Record': 20,
    'Orundum from sign-ins': 800, 'Advanced Material Voucher': 5, 'Skill Summary - 3': 10, LMD: 100000,
  }, {
    goodId: 'GP_Condition_6', artPost: 4814, artName: 'Starter Fit-In Pack', condition: 'First 14 days after registration · 7 sign-ins in 21 days',
    registration: { start: '2026-10-14T11:00:00.000Z', days: 14 },
  });
  // Global news/4164, news/337 and news/282 (including its $9.99 artwork).
  add('Recalibrate Fit-in Pack', 99, {
    'Originite Prime from sign-ins': 1, 'Automatic Chip Etcher': 1, 'Tactical Battle Record': 10,
    'Orundum from sign-ins': 800, 'Advanced Material Voucher': 5, 'Skill Summary - 3': 8, LMD: 60000,
  }, { goodId: 'GP_Condition_5', artPost: 4164, condition: 'First 14 days back after 60 days away · 7 sign-ins in 21 days' });
  add('Recalibrate Custom Pack', 1499, {
    'Ten-roll Headhunting Permit': 1, 'Chip Catalyst': 4, LMD: 300000, 'Strategic Battle Record': 100,
  }, { goodId: 'GP_Condition_2', condition: 'First 14 days of Recalibration' });
  add('Recalibrate Kernel Headhunting Pack', 999, { 'Ten-roll Kernel Headhunting Permit': 1 },
    { goodId: 'GP_Condition_4', limit: 2, condition: 'First 14 days of Comeback Missions · Kernel only' });
  const resets = bonusResets(posts, now);
  for (const [base, priceUsdCents, firstBonus, repeatBonus] of topUps) {
    packs.push({
      name: `${base} Originite Prime`, period: 'topup', priceUsdCents,
      contents: [{ name: 'Originite Prime', count: base, kind: 'currency' }],
      firstBonus, repeatBonus, ...resets, art: shopArt(`diamond-${base}`),
    });
  }
  return packs;
}
