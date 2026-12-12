// The stage simulator (arkpedia/arkpedia-stage-simulator) loads its own commit-pinned art. It lists every revision
// in data/arkpedia-asset-pins.json; this turns that list into small unified-assets pin batches.
//   node simulator-pins.mjs <output directory> [batch size]   writes batch-001.json, batch-002.json, ...
// Revisions R2 already holds (a public readiness receipt) are left out, so every batch is new work.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { COMMIT, REPOSITORIES } from './contract.mjs';

export const READY_URL = 'https://assets.arkpedia.net/__ready';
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

export function batches(pins, size) {
  assert.ok(Number.isSafeInteger(size) && size > 0, 'Invalid batch size');
  return Array.from({ length: Math.ceil(pins.length / size) }, (_, i) => pins.slice(i * size, (i + 1) * size));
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

// Only a 200 counts as copied; any other answer keeps the pin, and the publisher checks R2 itself.
export async function unpublished(pins, fetchImpl = fetch, concurrency = 8) {
  const keep = new Array(pins.length).fill(true);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, pins.length) }, async () => {
    while (next < pins.length) {
      const i = next++, { repository, revision } = pins[i];
      try {
        const response = await fetchImpl(`${READY_URL}/${repository}/${revision}`, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(15_000) });
        keep[i] = response.status !== 200;
      } catch { keep[i] = true; }
    }
  }));
  return pins.filter((_, i) => keep[i]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [directory, size = '10'] = process.argv.slice(2);
  assert.ok(directory, 'An output directory is required');
  const pins = await fetchSimulatorPins(), pending = await unpublished(pins);
  const groups = batches(pending, Number(size));
  await mkdir(directory, { recursive: true });
  for (const [i, group] of groups.entries()) await writeFile(join(directory, `batch-${String(i + 1).padStart(3, '0')}.json`), JSON.stringify(group));
  console.log(`${pending.length} of ${pins.length} simulator art revisions still to copy, in ${groups.length} batches`);
}
