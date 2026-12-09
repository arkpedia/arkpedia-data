// The stage simulator (arkpedia/arkpedia-stage-simulator) loads its own commit-pinned art. It lists every revision
// in data/arkpedia-asset-pins.json; this turns that list into small unified-assets pin batches.
//   node simulator-pins.mjs <output directory> [batch size]   writes batch-001.json, batch-002.json, ...
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { COMMIT, REPOSITORIES } from './contract.mjs';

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

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [directory, size = '10'] = process.argv.slice(2);
  assert.ok(directory, 'An output directory is required');
  const groups = batches(await fetchSimulatorPins(), Number(size));
  await mkdir(directory, { recursive: true });
  for (const [i, group] of groups.entries()) await writeFile(join(directory, `batch-${String(i + 1).padStart(3, '0')}.json`), JSON.stringify(group));
  console.log(`${groups.reduce((n, group) => n + group.length, 0)} simulator art revisions in ${groups.length} batches`);
}
