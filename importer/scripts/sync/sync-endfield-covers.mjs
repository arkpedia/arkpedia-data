// Share a bulletin cover across news, calendar and gacha without conflating different
// uploads with the same filename. Only published paths may enter the reader's cover field.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { beginStage } from '../lib/quarantine.mjs';

const OFFICIAL = /^https:\/\/web-static\.hg-cdn\.com\/(?:upload\/image\/\d{8}\/|endfield\/webview\/_version_briefing\/v\d+d\d+\/assets\/imgs\/)[\w-]+(?:\.[\w-]+)?\.(?:jpe?g|png|webp)$/i;

export async function mirrorCovers(rows, { root, staging, stage, fetcher = fetch, dryRun = false }) {
  const index = path.join(root, 'data/assets/external-asset-index.json');
  const published = new Set(fs.existsSync(index) ? JSON.parse(fs.readFileSync(index, 'utf8')).files : []);
  const pending = new Map();
  for (const row of rows) {
    const source = row.cover;
    delete row.coverPath;
    if (!source || !/^https?:/.test(source)) continue;
    if (!OFFICIAL.test(source)) throw new Error('Unexpected Endfield cover: ' + source);
    const target = 'content-art/endfield-' + createHash('sha256').update(source).digest('hex') + '.webp';
    const thumb = target.replace(/\.webp$/, '-thumb.webp');
    if (published.has(target) && published.has(thumb)) {
      row.coverPath = '/' + target;
    } else {
      pending.set(source, [target, thumb].filter(file => !published.has(file)));
    }
  }
  if (dryRun) return;
  const report = beginStage(root, stage);
  for (const [source, targets] of pending) {
    const target = targets[0];
    report.add({ key: target, action: 'published-partial', sourceRef: source,
      reason: 'Endfield cover awaiting publication in the image repository.' });
    if (!staging) continue;
    try {
      const response = await fetcher(source, { redirect: 'error', signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const bytes = Buffer.from(await response.arrayBuffer());
      for (const file of targets) staging.stage(file, bytes, { source });
    } catch (error) {
      console.warn('::warning::Missing Endfield cover ' + target + ': ' + error.message);
    }
  }
  staging?.commit();
  report.commit();
}

// A shared image may have been staged only by the other importer. Reconcile both
// records against the final index, without requesting the feed again during adoption.
export async function adoptCovers(root = process.cwd()) {
  for (const stage of ['endfield-news', 'endfield-events']) {
    const file = path.join(root, 'data', stage + '.json');
    if (!fs.existsSync(file)) continue;
    const record = JSON.parse(fs.readFileSync(file, 'utf8'));
    const rows = record.posts ?? record.versions.flatMap(version => [version, ...version.entries]);
    await mirrorCovers(rows, { root, stage });
    fs.writeFileSync(file, JSON.stringify(record, null, record.posts ? 2 : 1) + '\n');
  }
}
