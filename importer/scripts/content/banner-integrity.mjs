/** Offline gate. The nightly import also has the pinned clients. A prepared
 * release must hold the same lineups after the app masks unconfirmed forecasts. */
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { globalBannerNotices, jointOrdinal, noticeLineupChanges } from '../sync/global-client-banners.mjs';
import { checkKernelReceipt, RECEIPT } from '../sync/client-kernel.mjs';
import { checkRegionalBanners } from '../sync/regional-banners.mjs';
import { checkRegionalKernel } from '../sync/regional-kernel.mjs';
import { readKernelClient, readRegionalClients } from '../sync/sync-client-kernel.mjs';
import { reviewKernelPool } from '../sync/kernel-pool.mjs';
import { reconcileBannerEligibility } from '../sync/banner-eligibility.mjs';
import { announcedFeaturedBanner } from '../../lib/gacha/announcedBanner.ts';
import { globalBannerPreview, waitsForGlobal } from '../../lib/gacha/waitsForGlobal.mjs';
import { parseInstant, serverDayBoundary } from '../../lib/time/servers.mjs';

const tiers = { six_stars: 6, five_stars: 5, four_stars: 4, rate_up_six_stars: 6 };
const same = (values, expected) => values.length === expected.length && new Set(expected).size === expected.length && expected.every(name => values.includes(name));
const kernelForecast = b => b.cnPoolId?.startsWith('CLASSIC_ATTAIN_') && !b.globalPoolId;
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const reset = value => parseInstant(value)?.getTime() ?? serverDayBoundary(Date.parse(String(value).replaceAll('/', '-')), 'en', 'reset');

// Kernel Celebration six-stars are derived by the simulator. A new Global
// edition can only use that shortcut while it matches the EN client precisely.
function kernelRoster(operators, pool) {
  return operators.filter(op => {
    const obtain = op.howToObtain;
    return op.rarity === 6 && obtain?.['Kernel Headhunting'] === 'Yes'
      && reset(op.characterInfo['Release Date']) <= pool.openTime * 1000
      && (obtain['Standard Headhunting'] === 'Yes'
        || reset(obtain['Kernel Addition Date'] ?? op.characterInfo['Kernel Addition Date']) <= pool.endTime * 1000);
  }).map(op => op.name);
}

export function validateBannerLineups({ banners, operators, posts, compiled, en, cn }) {
  const errors = [];
  if (!Array.isArray(banners) || !banners.length) return ['Missing headhunting catalogue'];
  const byName = new Map(operators.map(op => [op.name, op]));
  const byId = new Map(operators.map(op => [op.internalName, op.name]));
  const unique = new Set();
  const published = compiled && new Map(compiled.map(b => [b.name, b]));
  if (published && (published.size !== banners.length || compiled.length !== banners.length)) errors.push('Simulator banner count differs from source');
  const index = client => new Map(client?.gachaPoolClient.map(pool => [pool.gachaPoolId, pool]));
  const global = index(en), china = index(cn);
  for (const b of banners) {
    const fail = reason => errors.push(`${b.name}: ${reason}`);
    const joint = b.pull_type === 'joint';
    const edition = joint && jointOrdinal(b);
    for (const key of [b.name, b.globalPoolId, b.cnPoolId, edition && 'joint:' + edition].filter(Boolean)) {
      if (unique.has(key)) fail(`duplicate run or ID ${key}`);
      unique.add(key);
    }
    const waiting = waitsForGlobal(b);
    const pending = b.lineupSource === 'pending';
    const names = new Set();
    for (const [field, rarity] of Object.entries(tiers)) {
      if (!Array.isArray(b[field])) { fail(`missing ${field}`); continue; }
      for (const name of b[field]) {
        if (names.has(name) || byName.get(name)?.rarity !== rarity) fail(`duplicate, unknown or wrong rarity in ${field}: ${name}`);
        names.add(name);
      }
    }
    if (kernelForecast(b) && (!pending || !waiting || b.banner_image || !b.cnSixStars?.length || new Set(b.cnSixStars).size !== b.cnSixStars.length
      || b.cnSixStars.some(name => byName.get(name)?.rarity !== 6))) fail('invalid or unmasked CN Kernel Celebration');
    if (pending && names.size) fail('pending roster still contains operators');
    if (waiting && b.globalPoolId && (!pending || b.banner_image || b.announcedLineup)) fail('unconfirmed Global roster or artwork exposed');
    if (joint && b.globalPoolId && b.globalScheduleStatus === 'datamined' && !pending) fail('client timing cannot confirm a Joint Operation roster');
    const six = b.six_stars?.length, five = b.five_stars?.length;
    const kernelCelebration = /^Celebration - Kernel #/.test(b.name);
    if (!pending) {
      let expected;
      if (joint) expected = [4, 6];
      else if (b.pull_type === 'orienteering') expected = [6, 6];
      else if (b.pull_type === 'stronghold') expected = [10, 0];
      else if (kernelCelebration) expected = [0, 0];
      else if (/^Kernel Locating #/.test(b.name)) expected = [12, 24];
      else if (['standard', 'kernel'].includes(b.pull_type)) expected = [2, 3];
      else if (b.pull_type === 'the front that was') expected = [3, 3];
      else if (b.pull_type === 'featured' && (six !== 1 || !five)) fail('incomplete featured lineup');
      else if (b.pull_type === 'limited' && (!six || !five)) fail('incomplete limited lineup');
      else if (b.pull_type === 'celebration' && !six) fail('missing Celebration roster');
      else if (b.pull_type === 'unknown' && six) fail('unsupported six-star rules');
      if (expected && (expected[0] !== six || expected[1] !== five)) fail(`expected ${expected[0]} six-stars and ${expected[1]} five-stars`);
    }
    if (published) {
      const row = published.get(b.name);
      if (!row || row.pull_type !== b.pull_type) fail('missing or changed simulator mechanic');
      else {
        // The catalogue stays pending before a CN pool exists. Derive the
        // simulator view from the source notice, just as the compiler does.
        const view = announcedFeaturedBanner(globalBannerPreview(b));
        const projected = pending && view.lineupSource === 'announcement';
        // Older releases kept only the CN names and empty tiers, resolving
        // the announcement at runtime from that release's source.
        const legacy = projected && row.lineupSource === 'pending' && !row.announcedRates && !row.announcedOperators;
        const expected = legacy ? b : view;
        if (projected) {
          if (row.lineupSource !== expected.lineupSource || row.globalLineupPending) fail('simulator announcement state differs');
          if (row.cn_window?.timingSource !== b.cn_window.timingSource || row.globalPoolId || row.global_window?.timingSource) fail('simulator announcement source differs');
          if (!isDeepStrictEqual(row.announcedLineup, b.announcedLineup)) fail('simulator announced lineup differs');
          if (!legacy) {
            if (!isDeepStrictEqual(row.announcedRates, b.announcedRates)) fail('simulator announced rates differ');
            const featured = b.announcedOperators.filter(op => op.acquisition === 'featured');
            if (!isDeepStrictEqual(row.announcedOperators, featured)) fail('simulator featured operators differ');
          }
        }
        for (const field of Object.keys(tiers)) {
          if (!isDeepStrictEqual(row[field], expected[field])) fail(`simulator ${field} differs`);
        }
        if (waiting && (!row.globalLineupPending || row.banner_image || row.announcedLineup || row.announcedRates || row.announcedOperators || row.cnSixStars)) fail('forecast unmasked');
        if ((expected.lineupSource === 'pending') !== (row.lineupSource === 'pending')) fail('simulator pending state differs');
      }
    }
    const pool = b.globalPoolId ? global.get(b.globalPoolId) : china.get(b.cnPoolId);
    if (!pool) {
      if (b.globalPoolId && en) fail(`unknown Global client ID ${b.globalPoolId}`);
      continue;
    }
    const meta = pool.dynMeta;
    const compare = (ids, actual, label) => {
      if (!ids?.length || !actual || !same(actual, ids.map(id => byId.get(id)))) fail(`${label} differs from ${pool.gachaPoolId}`);
    };
    if (pool.gachaRuleType === 'CLASSIC_ATTAIN') {
      compare(meta?.attainRare6CharList, b.globalPoolId ? kernelRoster(operators, pool) : b.cnSixStars, 'Kernel Celebration');
      if (!b.globalPoolId && (!waiting || !pending)) fail('CN Kernel Celebration must await EN');
    } else if (pool.gachaRuleType === 'GACHAWITHSPECIFIED6') {
      if (b.pull_type !== 'stronghold') fail('expected Stronghold');
      compare(meta?.charIdList, b.six_stars, 'restricted six-stars');
    } else if (pool.gachaRuleType === 'ATTAIN') compare(meta?.attainRare6CharList, b.six_stars, 'Celebration');
    else if (!pending && b.globalPoolId) {
      if (['CLASSIC', 'CLASSIC_DOUBLE'].includes(pool.gachaRuleType)) {
        compare([meta?.main6RarityCharId, meta?.sub6RarityCharId], b.six_stars, 'Kernel six-stars');
        compare(meta?.rare5CharList, b.five_stars, 'Kernel five-stars');
      } else if (['SPECIAL', 'FESCLASSIC'].includes(pool.gachaRuleType)) {
        compare(meta?.rarityPickCharDict?.TIER_6, b.six_stars, 'selectable six-stars');
        compare(meta?.rarityPickCharDict?.TIER_5, b.five_stars, 'selectable five-stars');
      }
    }
    const headliner = pool.limitParam?.limitedCharId || pool.linkageParam?.guaranteeTarget6Char;
    if (headliner && !pending && !b.six_stars?.includes(byId.get(headliner))) fail(`missing client headliner ${headliner}`);
  }
  for (const { banner, source, reason } of noticeLineupChanges(banners, globalBannerNotices(posts), operators)) {
    errors.push(`${banner.name}: ${reason ?? 'lineup contradicts announcement'} (${source})`);
  }
  const eligibility = reconcileBannerEligibility({ banners, operators: structuredClone(operators), posts });
  if (eligibility.changed) errors.push('Global Standard additions missing from operator records');
  for (const issue of [...eligibility.quarantine, ...reviewKernelPool({ operators, posts })]) errors.push(issue.reason);
  return errors;
}

export function checkBannerRecords(root, { compiled, importing = false } = {}) {
  const data = path.join(root, 'source/data');
  const records = dir => fs.readdirSync(path.join(data, dir)).filter(file => file.endsWith('.json')).map(file => read(path.join(data, dir, file)));
  const required = ['catalogue', 'official-news', 'announced-windows', 'recurring-banners', 'kernel-pool', 'regional-schedules'];
  const report = importing ? read(path.join(data, 'stage-report.json')) : {};
  // A selected, unrelated stage may be running on an earlier uncompiled import.
  // Its merge with reviewed main will be checked in full by validate-release.
  if (report.selected && !required.some(stage => report.selected.includes(stage))) return;
  const banners = read(path.join(data, 'headhunting_banners.json'));
  const operators = [3, 4, 5, 6].flatMap(stars => records(`operators-${stars}star`));
  const posts = records('official-news/global');
  const errors = [];
  let en, cn, client, clients;
  if (importing) {
    for (const dependency of ['upstream-en', 'kernel-pool']) {
      if (report.selected && !report.selected.includes(dependency)) errors.push('missing banner dependency ' + dependency);
    }
    for (const stage of required) {
      if (report.selected && !report.selected.includes(stage)) continue;
      if (!report.stages.some(item => item.stage === stage && item.status === 'ok')) errors.push(`incomplete import stage ${stage}`);
    }
    for (const issue of read(path.join(data, 'quarantine.json')).entries) {
      if (issue.stage === 'kernel-pool') errors.push(issue.reason);
    }
    const upstream = path.join(root, 'importer/.cache/upstream');
    if (!report.selected || report.selected.includes('upstream-en')) {
      client = readKernelClient(path.join(root, 'importer'));
      en = client.gachaTable;
    }
    if (!report.selected || report.selected.includes('upstream-cn')) cn = read(path.join(upstream, 'cn-resource/gamedata/excel/gacha_table.json'));
  }
  // The first import after rollout creates the receipt. An older reviewed
  // release can still compile without one, but a banner import must write it.
  const receiptPath = path.join(root, 'source', RECEIPT);
  const regional = operators.some(op => ['JP', 'KR'].some(code =>
    op.howToObtain?.[code + ' Kernel Headhunting'] || op.howToObtain?.[code + ' Standard Headhunting']));
  if (importing || regional || fs.existsSync(receiptPath)) {
    const receipt = fs.existsSync(receiptPath) ? read(receiptPath) : null;
    errors.push(...checkKernelReceipt({ receipt, operators, banners, client }));
    // Legacy reviewed releases predate the regional receipt. New imports
    // and any build carrying explicit regional flags must prove them.
    if (importing || receipt?.regions || regional) {
      clients = importing ? readRegionalClients(path.join(root, 'importer')) : undefined;
      errors.push(...checkRegionalKernel({ receipt, operators, clients, now: report.startedAt ? new Date(report.startedAt) : undefined }));
    }
  }
  const target = path.join(data, 'regional-schedules.json');
  const schedules = fs.existsSync(target) ? read(target).servers : {};
  // Legacy snapshots predate regional rosters. Once either server has
  // them, validate both, including reviewed releases without checkouts.
  const scheduled = importing && (!report.selected || report.selected.includes('regional-schedules'));
  const regions = ['jp', 'kr'];
  if (scheduled || regions.some(server => schedules[server]?.bannerVersion || Object.values(schedules[server]?.banners ?? {}).some(w => 'lineup' in w))) {
    const pin = scheduled && read(path.join(data, 'upstream.lock.json')).repositories['ArknightsAssets/ArknightsGamedata']?.commit;
    for (const server of regions) {
      const schedule = schedules[server];
      if (scheduled && (!pin || !schedule?.sources?.gacha?.includes('/' + pin + '/'))) errors.push(server + ': stale regional banner pin');
      errors.push(...checkRegionalBanners({ server, schedule, banners, operators, client: clients?.[server] }));
    }
  }
  errors.push(...validateBannerLineups({ banners, operators, posts, compiled, en, cn }));
  if (errors.length) throw new Error(`Banner lineup validation failed:\n- ${errors.join('\n- ')}`);
  console.log(`Checked ${banners.length} banner lineups against ${posts.length} notices${en ? ', pinned client pools' : ''}${compiled ? ', compiled simulator' : ''}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  checkBannerRecords(process.cwd(), { importing: process.argv.includes('--import') });
}
