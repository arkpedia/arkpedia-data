import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { cnSections, cnWindow, windowDays } from '../build/cn-news.mjs';
import { decodeEntities } from '../build/official-news.mjs';
import { COMPOSED } from '../content/cn-tables.mjs';
import { beginStage } from '../lib/quarantine.mjs';
import { fold } from './catalogue-model.mjs';
import { readCnNews } from './sync-cn-news.mjs';
import { USER_AGENT } from './wiki-pages.mjs';

const GALLERY = 'https://prts.wiki/w/时装回廊';
const GALLERY_PATH = new URL(GALLERY).pathname;
const STAGE = 'cn-outfit-shops';
// The reviewed shop archive already includes the Persona 3 opening.
const ARCHIVE_THROUGH = '2026-09-04';
const OP_ICON = encodeURIComponent('图标_源石.png');
const isoDay = date => date.replaceAll('/', '-');
const skinKey = skin => `${skin.model} / ${skin.name}`;
const titleKey = title => title.normalize('NFKC').replace(/\s+/g, '');
const paid = skin => /\b[1-9]\d*\s*(?:Originite Prime|OP)\b/i.test(skin.howToObtain ?? '');
const saleRange = (line, published) =>
  /^(?:活动时间|售卖时间|上架时间)\s*[:：]/.test(line) ? cnWindow(line.normalize('NFKC'), published) : null;

export function outfitSales(post) {
  const sales = [];
  for (const section of cnSections(post)) {
    const heading = section.title;
    if (!/上架|售卖/.test(heading) || !/新装|时装|系列/.test(heading)) continue;
    const kind = /复刻/.test(heading) ? 'returning' : 'new';
    let sale;
    for (const line of section.lines) {
      // The random draw can follow the direct-purchase list under the same heading.
      if (/^◆?\s*【?(?:罗德岛风尚回顾|时装回顾展)|合成玉参与/.test(line)) break;
      const range = saleRange(line, post.displayTime);
      if (range) {
        const [start, end] = windowDays(range).map(isoDay);
        sale = { kind, start, end, outfits: [] };
        sales.push(sale);
        continue;
      }
      const outfit = line.match(/^◆\s*【[^】]+】\s*系列\s+[-–—]\s+(.+?)\s+[-–—]\s+([^【】]+)$/);
      if (sale && outfit) sale.outfits.push({ title: outfit[1].trim(), operator: outfit[2].trim() });
    }
  }
  return sales.filter(sale => sale.start > ARCHIVE_THROUGH && sale.outfits.length);
}

// The index supplies the gallery and exact section anchor. An ambiguous title never
// gets a price borrowed from another outfit of the same name.
export function galleryLinks(html) {
  const links = new Map();
  for (const [, href] of html.matchAll(/href="(\/w\/[^"]+#[^"]+)"/g)) {
    const url = new URL(decodeEntities(href), GALLERY);
    if (!url.pathname.startsWith(`${GALLERY_PATH}/`)) continue;
    const title = titleKey(decodeURIComponent(url.hash.slice(1)));
    if (!links.has(title)) links.set(title, url);
    else if (links.get(title)?.href !== url.href) links.set(title, null);
  }
  return links;
}

export function galleryPrice(html, anchor) {
  const headings = [...html.matchAll(/<h2\b[^>]*\bid="([^"]+)"[^>]*>/g)];
  const index = headings.findIndex(match => decodeEntities(match[1]) === anchor);
  if (index < 0) return null;
  const section = html.slice(headings[index].index, headings[index + 1]?.index);
  const prices = new Set();
  for (const [row] of section.matchAll(/<tr\b[^>]*>[^]*?<\/tr>/g)) {
    if (!row.includes('获取时限') || !row.includes('class="price-tag"') || !row.includes(OP_ICON)) continue;
    const price = Number(row.match(/>\s*([1-9]\d*)\s*<\/div>/)?.[1]);
    if (Number.isSafeInteger(price)) prices.add(price);
  }
  // Desktop and mobile copies should agree.
  return prices.size === 1 ? [...prices][0] : null;
}

async function fetchPage(url, fetcher) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(20_000), headers: { 'user-agent': USER_AGENT } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

async function enrichPrices(skins, byTitle, alerts, fetcher) {
  const targets = new Map(skins.filter(skin => skin.sourceRegion === 'CN' && skin.howToObtain === 'Outfit Store')
    .map(skin => [skin.skinId, skin]));
  if (!targets.size) return 0;
  const priceSources = new Map();
  try {
    const links = galleryLinks(await fetchPage(GALLERY, fetcher));
    if (!links.size) throw new Error('no outfit gallery links found');
    for (const [title, ids] of byTitle) {
      if (ids.length !== 1 || !targets.has(ids[0])) continue;
      const url = links.get(title);
      if (!url) continue;
      if (!priceSources.has(url.pathname)) priceSources.set(url.pathname, []);
      priceSources.get(url.pathname).push({ url, skin: targets.get(ids[0]) });
    }
  } catch (error) {
    console.warn(`${STAGE}: ${GALLERY}: ${error.message}`);
    alerts.add({ key: 'price-gallery:index', reason: 'CN outfit price gallery index could not be read', action: 'published-partial', sourceRef: GALLERY });
  }
  let changed = 0;
  for (const [page, outfits] of priceSources) {
    const url = new URL(page, GALLERY).href;
    try {
      const html = await fetchPage(url, fetcher);
      if (!/<h2\b/.test(html)) throw new Error('no outfit sections found');
      for (const { skin, url } of outfits) {
        const price = galleryPrice(html, decodeURIComponent(url.hash.slice(1)));
        if (price == null) continue;
        skin.howToObtain = `Outfit Store ( ${price} Originite Prime )`;
        skin.cnPriceSource = url.href;
        changed++;
      }
    } catch (error) {
      console.warn(`${STAGE}: ${url}: ${error.message}`);
      alerts.add({ key: `price-gallery:${page}`, reason: 'CN outfit price gallery page could not be read', action: 'published-partial', sourceRef: url });
    }
  }
  return changed;
}

function outfitLookup(skinTable, operators) {
  const byTitle = new Map();
  const byOperator = new Map();
  for (const [id, outfit] of Object.entries(skinTable.charSkins)) {
    const title = outfit.displaySkin?.skinName;
    const operator = operators[outfit.charId]?.name;
    if (!title || !operator || !id.includes('@')) continue;
    const key = titleKey(title);
    if (!byTitle.has(key)) byTitle.set(key, []);
    byTitle.get(key).push(id);
    const pair = `${key}\0${titleKey(operator)}`;
    if (!byOperator.has(pair)) byOperator.set(pair, []);
    byOperator.get(pair).push(id);
  }
  return {
    byTitle,
    resolve({ title, operator }) {
      const ids = byOperator.get(`${titleKey(title)}\0${titleKey(operator)}`);
      return ids?.length === 1 ? ids[0] : undefined;
    },
  };
}

const eventStart = event => isoDay((event.cn?.dateRange ?? '').split(/[–—;]/)[0]);
const only = values => values.length === 1 ? values[0] : undefined;

function eventForPost(post, sales, events) {
  const firstNew = sales.find(sale => sale.kind === 'new');
  const releases = new Set(firstNew?.skins.map(skin => fold(skin.release)).filter(Boolean));
  // New outfits in a celebration identify its main event even when the same
  // announcement also opens side activities on other days.
  if (releases.size === 1) {
    const event = only(events.filter(event => releases.has(fold(event.name)) && eventStart(event) && eventStart(event) <= firstNew.start));
    if (event) return event;
  }
  const announced = only(events.filter(event => event.cn?.timingSource === post.url));
  if (announced) return announced;
  // A rerun can have only client dates. Require a unique rerun on the notice's
  // stage opening day before using it as the reference for shop offsets.
  if (/复刻/.test(post.title)) {
    const opening = cnSections(post).find(section => /复刻.*开启/.test(section.title) && !/时装/.test(section.title));
    const window = opening?.lines.map(line => saleRange(line, post.displayTime)).find(Boolean);
    if (window) {
      const start = isoDay(windowDays(window)[0]);
      return only(events.filter(event => eventStart(event) === start && /\brerun\b|复刻/i.test(event.name)));
    }
  }
}

function updateRotations(posts, events, skins, resolve, ledger, alerts) {
  const byId = new Map(skins.map(skin => [skin.skinId, skin]));
  const pricedKeys = new Set(skins.filter(paid).map(skinKey));
  // A previously generated batch can only stand if all its keys still resolve
  // to priced outfits. The catalogue handles ordinary Global names changing.
  let changes = 0;
  ledger.entries = ledger.entries.flatMap(entry => {
    if (!entry.cnNoticeId) return [entry];
    const rotations = entry.rotations.filter(rotation =>
      [...rotation.new, ...rotation.returning].every(key => pricedKeys.has(key)));
    if (rotations.length === entry.rotations.length) return [entry];
    changes++;
    return rotations.length ? [{ ...entry, rotations }] : [];
  });
  // Reviewed windows for the same event opening take priority over generated ones.
  const curated = new Set(ledger.entries.filter(entry => !entry.cnNoticeId && entry.sourceRegion === 'cn')
    .map(entry => `${fold(entry.event)}\0${entry.eventStart}`));
  for (const post of posts) {
    const sales = outfitSales(post);
    if (!sales.length) continue;
    for (const sale of sales) {
      sale.skins = sale.outfits.map(outfit => byId.get(resolve(outfit))).filter(Boolean);
    }
    const event = eventForPost(post, sales, events);
    if (!event) {
      alerts.add({ key: `shop-event:${post.cid}`, reason: 'No unambiguous CN schedule event for the advertised outfit sale', action: 'omitted-new', sourceRef: post.url });
      continue;
    }
    const anchor = eventStart(event);
    if (curated.has(`${fold(event.name)}\0${anchor}`)) continue;
    // Keep the last complete batch when a price or client outfit is missing.
    const previous = ledger.entries.find(entry => entry.cnNoticeId === post.cid);
    const rotations = [];
    for (const kind of ['new', 'returning']) {
      const batches = sales.filter(sale => sale.kind === kind);
      for (const [index, sale] of batches.entries()) {
        const label = `${kind === 'new' ? 'New outfits' : 'Returning outfits'}${batches.length > 1 ? ` — batch ${index + 1}` : ''}`;
        if (sale.skins.length !== sale.outfits.length || sale.skins.some(skin => !paid(skin))) {
          alerts.add({ key: `shop-batch:${post.cid}:${kind}:${index + 1}`, reason: 'The CN notice lists an outfit without a matching catalogue record and documented OP price', action: 'omitted-new', sourceRef: post.url });
          const cached = previous?.rotations.find(rotation => rotation.label === label && rotation.start === sale.start && rotation.end === sale.end);
          if (cached) rotations.push(cached);
          continue;
        }
        const keys = [...new Set(sale.skins.map(skinKey))];
        rotations.push({
          label, start: sale.start, end: sale.end, dateBasis: 'shop',
          new: kind === 'new' ? keys : [], returning: kind === 'returning' ? keys : [],
        });
      }
    }
    if (!rotations.length) continue;
    const entry = { event: event.name, source: post.url, sourceRegion: 'cn', eventStart: anchor, cnNoticeId: post.cid, rotations };
    if (JSON.stringify(previous) === JSON.stringify(entry)) continue;
    if (previous) ledger.entries[ledger.entries.indexOf(previous)] = entry;
    else ledger.entries.push(entry);
    changes++;
  }
  return changes;
}

export async function syncCnOutfitShops(root, {
  fetcher = globalThis.fetch,
  now = new Date(),
  tableRoot = path.resolve(root, process.env.ARKPEDIA_CN || COMPOSED, 'gamedata/excel'),
} = {}) {
  const data = path.join(root, 'data');
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const skinFile = path.join(data, 'skins.json');
  const rotationFile = path.join(data, 'skin-shop-rotations.json');
  const eventsDir = path.join(data, 'events');
  const skins = read(skinFile);
  const rotations = read(rotationFile);
  const prior = rotations.cnReview;
  const priorPrices = new Map((prior?.prices ?? []).map(price => [price.skinId, price]));
  for (const skin of skins) {
    const price = priorPrices.get(skin.skinId);
    if (skin.howToObtain !== 'Outfit Store' || !price) continue;
    skin.howToObtain = `Outfit Store ( ${price.op} Originite Prime )`;
    skin.cnPriceSource = price.source;
  }
  const working = { entries: [...rotations.entries, ...(prior?.entries ?? [])] };
  const events = fs.readdirSync(eventsDir).filter(file => /^events_\d{4}\.json$/.test(file)).flatMap(file => read(path.join(eventsDir, file)));
  const { byTitle, resolve } = outfitLookup(read(path.join(tableRoot, 'skin_table.json')), read(path.join(tableRoot, 'character_table.json')));
  const alerts = beginStage(root, STAGE);
  const priced = await enrichPrices(skins, byTitle, alerts, fetcher);
  const changed = updateRotations(readCnNews(root), events, skins, resolve, working, alerts);
  const prices = skins.filter(skin => skin.cnPriceSource && paid(skin)).map(skin => ({
    skinId: skin.skinId,
    op: Number(skin.howToObtain.match(/(\d+)\s+Originite Prime/i)[1]),
    source: skin.cnPriceSource,
  })).sort((a, b) => a.skinId.localeCompare(b.skinId));
  const entries = working.entries.filter(entry => entry.cnNoticeId);
  const dataChanged = createHash('sha256').update(JSON.stringify({ prices, entries })).digest('hex');
  if ((prices.length || entries.length || prior) && dataChanged !== prior?.id) {
    rotations.cnReview = { id: dataChanged, preparedAt: now.toISOString(), prices, entries };
    fs.writeFileSync(rotationFile, `${JSON.stringify(rotations, null, 2)}\n`);
  }
  const holds = alerts.commit();
  console.log(`${STAGE}: ${priced} OP prices added, ${changed} notices updated, ${holds.length} held`);
  return { priced, changed, holds };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await syncCnOutfitShops(process.cwd());
