import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Points each JP and KR window's art at its copy in arkpedia-image-assets, once the asset index
 * has it: `art.path`, `regional-board-art/<server>/<sha1>.webp`, which
 * scripts/sync_regional_board_art.py writes there and the content release carries into the site's
 * storage. The site shows a server's own art only from that path, never from the board's host
 * (`art.url`, kept for the record and for the app releases that still read it).
 *
 * After the regional-board-art stage, which publishes the copies and moves the pin. A copy the
 * index does not have yet leaves the window unstamped; a stamp is never taken back.
 */
export const SCHEDULES = 'data/regional-schedules.json';
export const INDEX = 'data/assets/public-asset-index.json';
export const SERVERS = ['jp', 'kr'];
export const artPath = (server, sha1) => `regional-board-art/${server}/${sha1}.webp`;

/** Stamps `schedules` in place from the index's file list; the number of windows stamped. */
export function stampRegionalArt(schedules, files) {
  const published = new Set(files);
  let stamped = 0;
  for (const server of SERVERS) for (const kind of ['events', 'banners']) {
    for (const window of Object.values(schedules.servers?.[server]?.[kind] ?? {})) {
      const art = window?.art;
      if (!art?.sha1 || art.path) continue;
      const at = artPath(server, art.sha1);
      if (published.has(at)) { art.path = at; stamped += 1; }
    }
  }
  return stamped;
}

export function stampRegionalArtFiles(root) {
  const schedules = JSON.parse(fs.readFileSync(path.join(root, SCHEDULES), 'utf8'));
  const index = JSON.parse(fs.readFileSync(path.join(root, INDEX), 'utf8'));
  if (!Array.isArray(index.files)) throw new Error(`${INDEX} has no file list`);
  const stamped = stampRegionalArt(schedules, index.files);
  if (stamped) fs.writeFileSync(path.join(root, SCHEDULES), `${JSON.stringify(schedules)}\n`);
  const unstamped = SERVERS.flatMap(server => ['events', 'banners'].flatMap(kind => Object.entries(schedules.servers?.[server]?.[kind] ?? {})
    .filter(([, window]) => window?.art && !window.art.path).map(([name]) => `${server} ${name}`)));
  console.log(`Stamped ${stamped} JP/KR art paths; ${unstamped.length} pictures not copied yet${unstamped.length ? `: ${unstamped.join(', ')}` : ''}.`);
  return stamped;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) stampRegionalArtFiles(process.cwd());
