// Link an operator only when the side-quest medal, English calendar and event artwork agree.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fetchAsset } from '../../lib/assets/githubRetry.mjs';
import { pinEnvironment, pinnedRef } from '../content/pin-upstream.mjs';
import { readTables, UPSTREAM_REPO } from './sync-endfield-tier-list.mjs';
import { FILE as EVENTS, slug } from './sync-endfield-events.mjs';

const GUIDE = 'data/endfield-patches.json';
const title = value => value.normalize('NFKC').replace(/[’‘]/g, "'").trim().replace(/\s+/g, ' ').toLowerCase();
const pinned = value => /^[0-9a-f]{40}$/.test(value);

export function storyMatches(operators, entries, { AchievementTable, I18nTextTable_EN }) {
  const owners = new Map();
  for (const { id } of operators) {
    const key = 'achv_quest_' + id.split('_').at(-1);
    const medal = AchievementTable[key];
    if (medal?.achieveId !== key || medal.groupId !== 'achv_group_quest_side') continue;
    const label = I18nTextTable_EN[medal.name?.id];
    if (!label) continue;
    const name = title(label.replace(/^["“](.*)["”]$/, '$1'));
    owners.set(name, owners.has(name) ? null : id);
  }
  const events = entries.filter(event => event.group === 'event' && event.kind === 'Narrative Event');
  return events.flatMap(event => {
    const name = title(event.name), operatorId = owners.get(name);
    if (!operatorId || events.filter(row => title(row.name) === name).length !== 1) return [];
    return [{ operatorId, event }];
  });
}

function eventArt(event, manifest, sources) {
  const key = 'endfield/events/' + slug(event.name) + '.webp';
  const file = manifest.files[key];
  const name = /^File:(.+) narrative event(?: big)?\.png$/i.exec(sources[key]?.title)?.[1];
  if (!name || title(name) !== title(event.name) || !file?.bytes || !file.width || !file.height) return;
  return { cover: '/' + key, coverWidth: file.width, coverHeight: file.height };
}

export async function syncStories({ root = process.cwd(), fetcher = fetch, dryRun = false, env = process.env } = {}) {
  const read = name => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
  const guide = read(GUIDE), calendar = read(EVENTS);
  const { operators } = read('data/endfield-tier-list.json');
  const ref = pinnedRef(UPSTREAM_REPO, { ...env, ...pinEnvironment(root, env) });
  if (!pinned(ref)) throw new Error('Missing EndfieldData pin');
  const tables = await readTables(fetcher, ref, ['AchievementTable', 'I18nTextTable_EN']);
  const matches = storyMatches(operators, calendar.versions.flatMap(v => v.entries), tables);
  const links = guide.operatorStories ??= [];
  const added = [], covers = [], waiting = [];
  let assets;
  async function imageFile(file) {
    const revision = read('data/assets/revisions.json')['arkpedia-image-assets'];
    if (!pinned(revision)) throw new Error('Missing image pin');
    const url = `https://raw.githubusercontent.com/arkpedia/arkpedia-image-assets/${revision}/${file}`;
    const response = await fetchAsset(url, { signal: AbortSignal.timeout(30000) }, { fetcher });
    if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
    return response.json();
  }
  for (const { operatorId, event } of matches) {
    const existing = links.find(link => link.operatorId === operatorId || link.eventId === event.id);
    if (existing && (existing.operatorId !== operatorId || existing.eventId !== event.id)) continue;
    // Recheck strips for full-size replacements at the same asset path.
    if (!existing || !event.cover || event.coverWidth > 3 * event.coverHeight) {
      assets ??= await Promise.all([imageFile('asset-manifest.json'), imageFile('sources/endfield-assets.json')]);
      const art = eventArt(event, ...assets);
      if (!art) { waiting.push(event.id); continue; }
      if (Object.keys(art).some(key => event[key] !== art[key])) {
        Object.assign(event, art);
        delete event.coverPath; // This event-specific cover supersedes any earlier bulletin image.
        covers.push(event.id);
      }
    }
    if (!existing) {
      links.push({ operatorId, eventId: event.id });
      added.push(operatorId);
    }
  }
  function write(name, data, indent) {
    const file = path.join(root, name), tmp = file + '.' + process.pid + '.tmp';
    try { fs.writeFileSync(tmp, JSON.stringify(data, null, indent) + '\n'); fs.renameSync(tmp, file); }
    finally { fs.rmSync(tmp, { force: true }); }
  }
  if (!dryRun && covers.length) write(EVENTS, calendar, 1);
  if (!dryRun && added.length) write(GUIDE, guide, 2);
  return { matched: matches.length, added, covers, waiting };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  syncStories({ dryRun: process.argv.includes('--dry-run') })
    .then(result => console.log('Endfield stories', result))
    .catch(error => { console.error(error); process.exitCode = 1; });
}
