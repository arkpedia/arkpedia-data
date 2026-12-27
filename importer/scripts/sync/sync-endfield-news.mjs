// Official English Endfield bulletin index. Only public listing metadata belongs in the archive.
import { beginStaging } from '../lib/staged-art.mjs';
import { adoptCovers, mirrorCovers } from './sync-endfield-covers.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const FILE = 'data/endfield-news.json';
const FEED = 'https://web-news.gryphline.com/api/bulletin?lang=en-us&code=arknights_endfield_official';
const PAGE_SIZE = 20;
const MAX_PAGES = 500;
const COVER = /^https:\/\/web-static\.hg-cdn\.com\/upload\/image\/\d{8}\/[a-z0-9_-]+\.(?:jpe?g|png|webp)$/i;

function post(row) {
  const { cid, tab, title, sticky, displayTime, cover } = row ?? {};
  if (typeof cid !== 'string' || !/^\d+$/.test(cid)) throw new Error('Invalid Endfield bulletin ID');
  if (!['news', 'events', 'notices'].includes(tab) || typeof sticky !== 'boolean' ||
      typeof title !== 'string' || !title.trim()) throw new Error('Invalid Endfield bulletin metadata for ' + cid);
  if (!Number.isSafeInteger(displayTime) || displayTime < 1_000_000_000 || displayTime >= 10_000_000_000) {
    throw new Error('Invalid Endfield bulletin timestamp for ' + cid);
  }
  if (cover !== '' && (typeof cover !== 'string' || !COVER.test(cover))) {
    throw new Error('Invalid Endfield bulletin cover for ' + cid);
  }
  return {
    id: cid, title: title.trim(), category: tab, date: new Date(displayTime * 1000).toISOString().slice(0, 10),
    cover, url: 'https://endfield.gryphline.com/en-us/news/' + cid, sticky,
  };
}

export async function syncEndfieldNews({ root = process.cwd(), fetcher = fetch, dryRun = false } = {}) {
  const file = path.join(root, FILE);
  const previous = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const ids = new Set();
  const entries = [];
  let total;
  for (let page = 1; page === 1 || entries.length < total; page++) {
    const url = FEED + '&page=' + page + '&pageSize=' + PAGE_SIZE;
    const response = await fetcher(url, { signal: AbortSignal.timeout(30_000), redirect: 'error' });
    if (!response.ok) throw new Error('Endfield bulletin page ' + page + ': HTTP ' + response.status);
    const { code, data } = await response.json();
    if (code !== 0 || data?.current !== page || data.pageSize !== PAGE_SIZE ||
        !Number.isInteger(data.total) || data.total <= 0 || data.total > PAGE_SIZE * MAX_PAGES ||
        (page > 1 && total !== data.total) || !Array.isArray(data.list) ||
        data.list.length !== Math.min(PAGE_SIZE, data.total - entries.length)) {
      throw new Error('Incomplete or inconsistent Endfield bulletin page ' + page);
    }
    total = data.total;
    for (const row of data.list) {
      const record = post(row);
      if (ids.has(record.id)) throw new Error('Duplicate Endfield bulletin ' + record.id);
      ids.add(record.id);
      entries.push({ time: row.displayTime, record });
    }
  }

  // A moving page boundary can silently replace one known article with another.
  // Hold the snapshot until a retry returns the full archive or a removal is reviewed.
  if (previous !== null) {
    for (const { id } of JSON.parse(previous).posts) {
      if (!ids.has(id)) throw new Error('Missing previous Endfield bulletin ' + id);
    }
  }
  const posts = entries.sort((a, b) => b.time - a.time).map(entry => entry.record);
  // The staged-art pass picks up .cache/endfield-news-covers/ only after this stage succeeds.
  await mirrorCovers(posts, {
    root, fetcher, dryRun, stage: 'endfield-news', staging: dryRun ? null : beginStaging('endfield-news-covers', root),
  });
  const text = JSON.stringify({ posts }, null, 2) + '\n';
  if (!dryRun && text !== previous) {
    const temporary = file + '.' + process.pid + '.tmp';
    try {
      fs.writeFileSync(temporary, text);
      fs.renameSync(temporary, file);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  }
  return { posts };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--adopt-covers')) {
    await adoptCovers();
    process.exit(0);
  }
  const { posts } = await syncEndfieldNews({ dryRun: process.argv.includes('--dry-run') });
  console.log('Endfield news: ' + posts.length + ' posts, latest ' + posts[0].date);
}
