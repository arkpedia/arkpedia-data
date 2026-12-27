/** Adopt only published copies of illustration fields. Announcement links and the raw
 * regional/news archives remain upstream references. New images enter .cache/official-art/
 * and the staged-art publisher reruns this script after updating the image index. */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beginStaging } from '../lib/staged-art.mjs';
import { beginStage } from '../lib/quarantine.mjs';
import { officialArtPath } from '../lib/official-art.mjs';
import { fingerprint } from '../sync/sync-global-social-news.mjs';
import { download, imageSize } from './import-pack-art.mjs';

// Keep unverified URLs out of all display fields. Keep the original panel order
// for the adoption pass, even if only part of a gallery is available today.
function illustrations(records, resolve) {
  function field(record, key, pending) {
    const source = record[key] || record[pending];
    if (!source) return;
    const image = resolve(source);
    if (image) {
      record[key] = image;
      delete record[pending];
    } else {
      record[pending] = source;
      delete record[key];
    }
  }
  function gallery(record, key, pending, field) {
    const original = record[pending] ?? record[key];
    if (!original) return;
    const available = [];
    for (const panel of original) {
      const image = resolve(panel[field]);
      if (image) available.push({ ...panel, [field]: image });
    }
    if (available.length < original.length) record[pending] = original;
    else delete record[pending];
    record[key] = available;
  }
  for (const { groups } of Object.values(records['event-rewards'].events)) {
    for (const group of groups) {
      if (group.kind === 'news') {
        field(group, 'postArt', 'pendingPostArt');
        gallery(group, 'art', 'pendingArt', 'url');
      } else if (group.kind === 'board') field(group, 'image', 'pendingImage');
    }
  }
  for (const event of records['community-web-events']) field(event, 'image', 'pendingImage');
  for (const mode of Object.values(records['mode-details'].modes)) {
    field(mode, 'poster', 'pendingPoster');
    gallery(mode, 'panels', 'pendingPanels', 'image');
  }
}

// Preserve the existing fingerprint contract. Update only modes the social importer
// still owns before we touch their artwork, never an editor's intervening change.
function ownedModes(root, modes, social, read) {
  if (!social.launches?.some(row => row.fingerprint)) return [];
  const events = fs.readdirSync(path.join(root, 'data/events')).filter(name => /^events_\d{4}\.json$/.test(name))
    .flatMap(name => read('events/' + name.slice(0, -5)));
  return social.launches.flatMap(launch => {
    const mode = modes[launch.name];
    const event = events.find(row => row.name === launch.name && row.global?.startAt === launch.startAt);
    return mode && event && launch.fingerprint === fingerprint(mode, event.global)
      ? [{ launch, mode, global: event.global }] : [];
  });
}

export async function importOfficialArt({ root = process.cwd(), fetchImage = download, limit = 60 } = {}) {
  const file = name => path.join(root, 'data', name + '.json');
  const read = name => JSON.parse(fs.readFileSync(file(name), 'utf8'));
  const records = Object.fromEntries(['community-web-events', 'mode-details', 'event-rewards'].map(name => [name, read(name)]));
  const social = read('global-social-news');
  const managed = ownedModes(root, records['mode-details'].modes, social, read);
  const index = new Set(read('assets/external-asset-index').files);
  const board = new Map();
  for (const server of Object.values(read('regional-schedules').servers)) {
    for (const kind of ['events', 'banners']) {
      for (const { art } of Object.values(server[kind] ?? {})) {
        if (art?.url && index.has(art.path)) board.set(art.url, art.path);
      }
    }
  }
  const stage = beginStaging('official-art', root);
  const holds = beginStage(root, 'official-art');
  const pending = new Map();
  illustrations(records, source => {
    if (!source || /^\/(?!\/)/.test(source)) return source;
    const target = officialArtPath(source);
    if (!target) return null;
    const id = source.match(/^https:\/\/pbs\.twimg\.com\/media\/([\w-]+)\.jpg(?:\?|$)/)?.[1];
    const base = 'content-art/mode-guides/' + id;
    if (id && index.has(base + '.jpg') && index.has(base + '-thumb.webp')) return '/' + base + '.jpg';
    if (index.has(target)) return '/' + target;
    if (board.has(source)) return '/' + board.get(source);
    pending.set(target, source);
    return null;
  });
  if (managed.length) {
    for (const { launch, mode, global } of managed) launch.fingerprint = fingerprint(mode, global);
    records['global-social-news'] = social;
  }
  let fetched = 0;
  for (const [target, source] of pending) {
    try {
      if (fetched++ < limit) {
        const bytes = await fetchImage(source, 24_000_000);
        imageSize(bytes);
        stage.stage(target, bytes, { source });
      }
    } catch (error) { console.warn('Official artwork:', error.message); }
    holds.add({ key: target, action: 'published-partial', sourceRef: source,
      reason: 'Official illustration awaiting a verified copy in the image repository.' });
  }
  stage.commit();
  holds.commit();
  for (const [name, record] of Object.entries(records)) {
    const text = JSON.stringify(record, null, name === 'event-rewards' ? 1 : 2) + '\n';
    if (text !== fs.readFileSync(file(name), 'utf8')) fs.writeFileSync(file(name), text);
  }
  return stage.files;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await importOfficialArt();
