// The stage simulator (arkpedia/arkpedia-stage-simulator) loads its own commit-pinned art. It lists every revision
// in data/arkpedia-asset-pins.json; this turns that list into small unified-assets pin batches.
//   node simulator-pins.mjs <output directory> [batch size]   writes batch-001.json, batch-002.json, ...
//   Add --apply after the batch size only in the optional simulator_art job.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { COMMIT, REPOSITORIES } from './contract.mjs';
import { reusesMediaFiles } from './mediaDelivery.mjs';

export const SIMULATOR_PINS_URL = 'https://raw.githubusercontent.com/arkpedia/arkpedia-stage-simulator/master/data/arkpedia-asset-pins.json';
const MAX_BYTES = 512_000, MAX_PINS = 2_000;
// Only art the browser loads; game records keep their own release path.
const ART = /^arkpedia\/(arkpedia-(?:image|skin|sd|l2d)-assets)$/;

export function simulatorPins(document) {
  assert.ok(document?.schemaVersion === 1 && Array.isArray(document.pins), 'Invalid simulator asset pin list');
  assert.ok(document.pins.length <= MAX_PINS, 'Too many simulator asset pins');
  const pins = new Map();
  for (const pin of document.pins) {
    const repository = ART.exec(pin?.repository ?? '')?.[1];
    assert.ok(repository && REPOSITORIES.has(repository) && COMMIT.test(pin.commit ?? ''), 'Invalid simulator asset pin');
    pins.set(`${repository}/${pin.commit}`, { repository, revision: pin.commit });
  }
  return [...pins.values()];
}

export function batches(pins, size, preferFiles = false) {
  assert.ok(Number.isSafeInteger(size) && size > 0, 'Invalid batch size');
  const groups = Array.from({ length: Math.ceil(pins.length / size) }, (_, i) => pins.slice(i * size, (i + 1) * size));
  // Keep completed batches intact so their receipts still skip inventory.
  if (preferFiles) {
    const priority = group => Number(group.some(pin => reusesMediaFiles(pin.repository)));
    groups.sort((a, b) => priority(b) - priority(a));
  }
  return groups;
}

export async function fetchSimulatorPins(fetchImpl = fetch) {
  const response = await fetchImpl(SIMULATOR_PINS_URL, { signal: AbortSignal.timeout(30_000) });
  // Until the simulator publishes its list there is nothing to copy.
  if (response.status === 404) return [];
  assert.ok(response.ok, `Cannot read simulator asset pins: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.ok(bytes.length <= MAX_BYTES, 'Simulator asset pin list too large');
  return simulatorPins(JSON.parse(bytes));
}

const bytes = n => Number.isSafeInteger(n) && n >= 0;
function budget(value) {
  assert.ok(/^\d+$/.test(value) && bytes(Number(value)), 'An explicit byte budget is required');
  return Number(value);
}

// Each invocation owns and releases its client and any lease. The first
// structured summary reports the proposed cost before the publisher writes.
export async function publishBatches(paths, publish, { env = process.env, log = console.log, elapsed = () => performance.now() } = {}) {
  const maxNew = budget(env.NATIVE_NEW_BYTES), maxTotal = budget(env.NATIVE_TOTAL_BYTES);
  const ceiling = maxTotal - maxNew;
  assert.ok(ceiling > 0 && env.RUNNER_TOOL_CACHE, 'Simulator art requires a cache and room for a primary release');
  let remaining = maxNew;
  for (const [index, path] of paths.entries()) {
    if (elapsed() >= 1_200_000) {
      log(`::notice::Simulator art deferred from batch ${index + 1} after 20 minutes.`);
      return;
    }
    let summary;
    try {
      await publish(['--apply', `--pins=${path}`, `--cache=${join(env.RUNNER_TOOL_CACHE, 'arkpedia-public-git')}`,
        `--max-new-bytes=${remaining}`, `--max-total-bytes=${ceiling}`], {
        log(line) {
          if (!summary) {
            summary = JSON.parse(line);
            assert.ok(bytes(summary.newBytes) && (summary.skippedInventory === true
              ? summary.newBytes === 0 && summary.totalBytes === null
              : summary.skippedInventory === false && bytes(summary.existingBytes) && bytes(summary.totalBytes)
                && summary.totalBytes === summary.existingBytes + summary.newBytes), 'Invalid simulator publisher summary');
          }
          log(line);
        },
      });
    } catch (error) {
      // Only the publisher's pre-write budget refusal can defer a batch.
      // An ordinary over-budget plan, lease loss or corrupt receipt still fails.
      if (!(error instanceof assert.AssertionError) || error.message !== 'Unified storage budget exceeded; no asset writes performed'
        || !summary || summary.skippedInventory || summary.newBytes > maxNew || summary.totalBytes > maxTotal
        || (summary.newBytes <= remaining && summary.totalBytes <= ceiling)) throw error;
      const reason = summary.totalBytes > ceiling ? 'reserve space for the next primary release' : 'respect the job upload budget';
      log(`::notice::Simulator art deferred from batch ${index + 1} to ${reason}. No assets written for this batch.`);
      return;
    }
    assert.ok(summary && summary.newBytes <= remaining && (summary.skippedInventory || summary.totalBytes <= ceiling), 'Missing or over-budget publisher result');
    remaining -= summary.newBytes;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [directory, size = '10', mode] = process.argv.slice(2);
  assert.ok(directory && process.argv.length <= 5 && (mode === undefined || mode === '--apply'), 'Expected output directory, batch size and optional --apply');
  const preferFiles = mode === '--apply' && process.env.ARKPEDIA_NATIVE_MEDIA_REUSE === 'true' && process.env.ARKPEDIA_NATIVE_MEDIA_FILE_REUSE === 'true';
  const groups = batches(await fetchSimulatorPins(), Number(size), preferFiles);
  await mkdir(directory, { recursive: true });
  const paths = groups.map((_, i) => join(directory, `batch-${String(i + 1).padStart(3, '0')}.json`));
  for (const [i, group] of groups.entries()) await writeFile(paths[i], JSON.stringify(group));
  console.log(`${groups.reduce((n, group) => n + group.length, 0)} simulator art revisions in ${groups.length} batches`);
  if (mode === '--apply') await publishBatches(paths, (await import('./unified-assets.mjs')).main);
}
