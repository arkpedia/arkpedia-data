import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { batches, fetchSimulatorPins, publishBatches, simulatorPins } from './simulator-pins.mjs';
import { main, publishUnifiedAssets } from './unified-assets.mjs';

const a = 'a'.repeat(40), b = 'b'.repeat(40);
const list = pins => ({ schemaVersion: 1, pins });

test('simulator art pins become unified publisher pins, once each', () => {
  assert.deepEqual(simulatorPins(list([
    { repository: 'arkpedia/arkpedia-sd-assets', commit: a },
    { repository: 'arkpedia/arkpedia-sd-assets', commit: a },
    { repository: 'arkpedia/arkpedia-image-assets', commit: b },
  ])), [{ repository: 'arkpedia-sd-assets', revision: a }, { repository: 'arkpedia-image-assets', revision: b }]);
});

test('only immutable revisions of approved art repositories are accepted', () => {
  for (const pin of [
    { repository: 'arkpedia/arkpedia-data', commit: a },
    { repository: 'someone/arkpedia-sd-assets', commit: a },
    { repository: 'arkpedia/arkpedia-voice-english', commit: a },
    { repository: 'arkpedia/arkpedia-sd-assets', commit: 'main' },
    { repository: 'arkpedia/arkpedia-sd-assets', commit: a.slice(1) },
  ]) assert.throws(() => simulatorPins(list([pin])), /Invalid simulator asset pin/);
  assert.throws(() => simulatorPins({ pins: [] }), /Invalid simulator asset pin list/);
});

test('pins are published in small batches', () => {
  assert.deepEqual(batches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(batches([], 10), []);
  assert.throws(() => batches([1], 0), /Invalid batch size/);
});

test('file reuse prioritizes image and skin batches without regrouping completed pins', () => {
  const pins = ['sd', 'sd', 'image', 'sd', 'l2d', 'sd', 'skin'].map((repo, i) => ({ repository: `arkpedia-${repo}-assets`, revision: String(i).repeat(40) }));
  const original = batches(pins, 2);
  assert.deepEqual(original.flat(), pins);
  assert.deepEqual(batches(pins, 2, true), [original[1], original[3], original[0], original[2]]);
});

const limits = { NATIVE_NEW_BYTES: '10', NATIVE_TOTAL_BYTES: '100', RUNNER_TOOL_CACHE: '/test-cache' };
function publication(plans, options = {}) {
  const calls = [], completed = [], notices = [];
  const publish = async (args, { log }) => {
    const [existingBytes, newBytes, fault] = plans[calls.length];
    const summary = { existingBytes, newBytes, totalBytes: existingBytes + newBytes, skippedInventory: false };
    const value = name => Number(args.find(s => s.startsWith('--' + name + '=')).split('=')[1]);
    const budget = { maxNewBytes: value('max-new-bytes'), maxTotalBytes: value('max-total-bytes') };
    calls.push(budget);
    log(JSON.stringify(summary));
    if (fault) throw fault;
    // Exercise the actual pre-write budget check, including its error type.
    await publishUnifiedAssets({ summary, media: [], data: [], existing: new Map() }, {}, budget);
    completed.push(summary);
  };
  const run = () => publishBatches(plans.map((_, i) => `pins-${i}.json`), publish,
    { env: limits, log: line => { if (line.startsWith('::notice::')) notices.push(line); }, ...options });
  return { calls, completed, notices, run };
}

test('the simulator reserves one full primary release and stops before an optional batch writes', async () => {
  const run = publication([[80, 5], [85, 5], [90, 1]]);
  await run.run();
  assert.deepEqual(run.calls.map(b => b.maxTotalBytes), [90, 90, 90]);
  assert.deepEqual(run.calls.map(b => b.maxNewBytes), [10, 5, 0]);
  assert.equal(run.completed.length, 2);
  assert.match(run.notices[0], /batch 3.*primary release/);
  const first = publication([[87, 4], [87, 1]]);
  await first.run();
  assert.equal(first.calls.length, 1);
  assert.equal(first.completed.length, 0);
  assert.match(first.notices[0], /batch 1.*primary release/);
});

test('optional batch bytes are cumulative, and no new batch starts at the time cutoff', async () => {
  const capped = publication([[20, 6], [26, 5], [26, 1]]);
  await capped.run();
  assert.equal(capped.completed.length, 1);
  assert.equal(capped.calls.length, 2);
  assert.match(capped.notices[0], /job upload budget/);
  const timed = publication([[20, 6]], { elapsed: () => 1_200_000 });
  await timed.run();
  assert.equal(timed.calls.length, 0);
  assert.match(timed.notices[0], /20 minutes/);
});

test('hard storage limits, lease or receipt errors and malformed inputs stay visible', async () => {
  for (const plan of [[20, 11], [97, 5], [86, 5, Error('Lease lost')], [86, 5, Error('Corrupt receipt')], [86, -1]]) {
    const run = publication([plan]);
    await assert.rejects(run.run(), /budget|Lease lost|Corrupt receipt|Invalid simulator/);
    assert.deepEqual(run.notices, []);
    assert.deepEqual(run.completed, []);
  }
  for (const n of ['', '10MB', '1.2', '-1', '9007199254740992', '100']) {
    const run = publication([[20, 1]], { env: { ...limits, NATIVE_NEW_BYTES: n } });
    await assert.rejects(run.run(), /budget|primary release/);
    assert.equal(run.calls.length, 0);
  }
});

test('verified batches still need one read each and release each client with no writes or inventory', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'simulator-pins-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const paths = [], bodies = new Map(), calls = [];
  for (const revision of [a, b]) {
    const pin = { repository: 'arkpedia-sd-assets', revision };
    paths.push(join(dir, revision + '.json'));
    await writeFile(paths.at(-1), JSON.stringify([pin]));
    bodies.set(`__ready/${pin.repository}/${revision}`, Buffer.from(JSON.stringify({
      version: 1, ...pin, files: 1, bytes: 1, shards: { ['0'.repeat(64)]: '1'.repeat(64) },
    })));
  }
  const createClient = () => ({
    async send(command) {
      calls.push(command.constructor.name);
      assert.equal(command.constructor.name, 'GetObjectCommand');
      const body = bodies.get(command.input.Key);
      return { ContentLength: body.length, Body: Readable.from([body]), ETag: createHash('md5').update(body).digest('hex') };
    },
    destroy() { calls.push('closed'); },
  });
  await publishBatches(paths, (args, { log }) => main(args, { createClient, log }), { env: limits, log() {} });
  assert.deepEqual(calls, ['GetObjectCommand', 'closed', 'GetObjectCommand', 'closed']);
});

test('a simulator without a published list has nothing to copy; other failures are errors', async () => {
  assert.deepEqual(await fetchSimulatorPins(async () => new Response('', { status: 404 })), []);
  await assert.rejects(fetchSimulatorPins(async () => new Response('', { status: 500 })), /HTTP 500/);
  const body = JSON.stringify(list([{ repository: 'arkpedia/arkpedia-skin-assets', commit: a }]));
  assert.deepEqual(await fetchSimulatorPins(async () => new Response(body)), [{ repository: 'arkpedia-skin-assets', revision: a }]);
});
