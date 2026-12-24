// Archive official streams before they rotate out of the homepage checker.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { OFFICIAL_USER_AGENT } from '../lib/official-endpoints.mjs';

export const FEED = 'https://www.arkpedia.net/api/home/broadcasts';
export const FILE = 'data/endfield-patches.json';
export const CATALOGUE = 'data/endfield-tier-list.json';

export async function fetchBroadcasts(fetcher = fetch) {
  const response = await fetcher(FEED, { signal: AbortSignal.timeout(15_000), redirect: 'error', headers: { 'user-agent': OFFICIAL_USER_AGENT } });
  if (!response.ok) throw new Error('Official broadcasts HTTP ' + response.status);
  const snapshot = await response.json();
  // Degraded means one or more sources failed. Keep valid rows from the other sources.
  if (!Array.isArray(snapshot?.broadcasts) || snapshot.broadcasts.length > 64) throw new Error('Invalid broadcast snapshot');
  return snapshot.broadcasts;
}

const words = text => ' ' + text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';

function candidate(row, patches) {
  if (row?.source !== 'endfield-global' || row.game !== 'endfield' || row.region !== 'global' ||
      !['upcoming', 'live', 'ended'].includes(row.status) || typeof row.title !== 'string' ||
      !/\b(?:special program(?:me)?|preview|live\s?stream|special broadcast)\b/i.test(row.title) ||
      /\b(?:trailer|teaser)\b/i.test(row.title) || typeof row.startsAt !== 'string' ||
      !Number.isFinite(Date.parse(row.startsAt))) return;
  const youtubeId = /^youtube:([\w-]{11})$/.exec(row.id)?.[1];
  if (!youtubeId || row.url !== 'https://www.youtube.com/watch?v=' + youtubeId) return;
  // "New Version & 2.0 Reveal" introduced 1.7. Bare numbers are not version identities.
  const versions = new Set([...row.title.matchAll(/\b(?:version|ver\.?|v)\s*(\d+\.\d+)\b/gi)].map(m => m[1]));
  const title = words(row.title);
  for (const patch of patches) {
    if (patch.title && title.includes(words(patch.title))) versions.add(patch.version);
  }
  if (versions.size !== 1) return;
  const [version] = versions;
  return { version, youtubeId, kind: 'livestream', startsAt: new Date(row.startsAt).toISOString() };
}

export function broadcastChanges(rows, { videos = [] }, { patches }) {
  const candidates = rows.map(row => candidate(row, patches)).filter(Boolean);
  return candidates.filter(video => {
    // Never remap a video, replace an editor's replay or choose between competing streams.
    if (candidates.some(other => other !== video &&
        (other.version === video.version || other.youtubeId === video.youtubeId))) return false;
    if (videos.some(old => old.youtubeId === video.youtubeId && old.version !== video.version)) return false;
    const old = videos.find(entry => entry.version === video.version);
    return !old || (old.youtubeId === video.youtubeId && old.kind === 'livestream' &&
      old.startsAt && Date.parse(old.startsAt) !== Date.parse(video.startsAt));
  });
}

export async function syncEndfieldBroadcasts({ root = process.cwd(), fetcher = fetch, dryRun = false } = {}) {
  const read = name => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
  const archive = read(FILE);
  const changes = broadcastChanges(await fetchBroadcasts(fetcher), archive, read(CATALOGUE));
  if (!dryRun && changes.length) {
    archive.videos ??= [];
    for (const video of changes) {
      const old = archive.videos.find(entry => entry.version === video.version);
      if (old) old.startsAt = video.startsAt;
      else archive.videos.unshift(video);
    }
    const file = path.join(root, FILE), temporary = file + '.' + process.pid + '.tmp';
    try {
      fs.writeFileSync(temporary, JSON.stringify(archive, null, 2) + '\n');
      fs.renameSync(temporary, file);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  }
  return changes;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  syncEndfieldBroadcasts({ dryRun: process.argv.includes('--dry-run') })
    .then(changes => console.log('Endfield broadcasts:', changes.length, 'updates', changes))
    .catch(error => { console.error(error); process.exitCode = 1; });
}
