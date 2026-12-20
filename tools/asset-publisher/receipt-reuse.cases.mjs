import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { readyKey } from './contract.mjs';
import { main, planUnifiedAssets, verifyReadyPins } from './unified-assets.mjs';

const image = 'arkpedia-image-assets', data = 'arkpedia-data', sd = 'arkpedia-sd-assets';
const a = 'a'.repeat(40), b = 'b'.repeat(40), c = 'c'.repeat(40), d = 'd'.repeat(40), e = 'e'.repeat(40);
const md5 = bytes => createHash('md5').update(bytes).digest('hex');
const body = value => Buffer.from(JSON.stringify(value));
const key = ({ repository, revision }) => repository === data ? readyKey(repository, revision) : `__ready/${repository}/${revision}`;
const receipt = (repository, revision, extra = {}) => ({ version: 1, repository, revision, files: 2, bytes: 32,
  shards: { ['1'.repeat(64)]: '2'.repeat(64) }, ...extra });

function fixture() {
  const native = { version: 2, baseRevision: a, overrides: { icons: c }, files: { [d]: { icons: ['A #1.webp'] } } };
  const dataReceipt = receipt(data, a, { references: [{ repository: image, revision: b }], media: { [image]: { [b]: native } } });
  const receipts = [dataReceipt, receipt(image, b, { native }), receipt(image, a), receipt(image, c),
    receipt(image, d, { references: [{ repository: sd, revision: e }] }), receipt(sd, e)];
  const objects = new Map(receipts.map(value => [key(value), body(value)])), reads = [];
  const store = {
    get: async (path, max) => {
      assert.equal(max, 1_000_000);
      reads.push(path);
      return objects.get(path);
    },
    list: async () => new Map([...objects].map(([path, bytes]) => [path, { md5: md5(bytes), bytes: bytes.length }])),
  };
  return { receipts, objects, store, reads, dataReceipt, native, pins: [{ repository: data, revision: a }] };
}

test('receipt reuse verifies transitive media and every physical base, folder and v2 file pin once', async () => {
  const f = fixture();
  const result = await verifyReadyPins([...f.pins, ...f.pins], f.store);
  assert.equal(result.verifiedReceipts, 6);
  assert.equal(f.reads.length, 6);
  assert.deepEqual(new Set(f.reads), new Set(f.objects.keys()));
  assert.deepEqual(result.mediaDelivery, f.dataReceipt.media);
  for (const current of f.receipts) {
    const path = key(current), bytes = f.objects.get(path);
    f.objects.delete(path);
    assert.equal(await verifyReadyPins(f.pins, f.store), null);
    if (current.revision === d) {
      await assert.rejects(planUnifiedAssets(f.pins, f.store, () => assert.fail('Unexpected source read')), /Missing physical/);
    }
    f.objects.set(path, bytes);
  }
  assert.equal(await verifyReadyPins(f.pins, { get: async () => { throw Error('Storage unavailable'); } }), null);
});

test('corrupt readiness cannot take the shortcut or slip through an inventory after a partial miss', async () => {
  const f = fixture();
  for (const change of [
    { files: 0 }, { bytes: 0 }, { bytes: -1 }, { version: 0 }, { revision: c }, { shards: [] }, { shards: {} },
    { shards: { bad: '2'.repeat(64) } }, { shards: { ['2'.repeat(64)]: 'bad' } }, { references: {} },
    { references: [{ repository: data, revision: c }] }, { references: [{ repository: image, revision: 'main' }] },
    { references: [{ repository: 'other', revision: c }] }, { references: [] }, { native: f.native }, { media: null },
    { media: {} }, { media: { [image]: { [b]: { ...f.native, files: {} } } } },
  ]) {
    f.objects.set(key(f.dataReceipt), body({ ...f.dataReceipt, ...change }));
    await assert.rejects(verifyReadyPins(f.pins, f.store));
    await assert.rejects(planUnifiedAssets(f.pins, f.store, () => assert.fail('Unexpected source read')));
  }
  f.objects.set(key(f.dataReceipt), body(f.dataReceipt));
  const physical = f.receipts[3];
  for (const bytes of [Buffer.from('{'), Buffer.alloc(1_000_001), body({ ...physical, native: null }),
    body({ ...physical, native: { ...f.native, overrides: { '../bad': a } } }),
    body({ ...physical, native: { ...f.native, files: { [a]: { icons: ['a.webp', 'a.webp'] } } } }),
    body({ ...physical, native: { ...f.native, baseRevision: [a] } })]) {
    f.objects.set(key(physical), bytes);
    await assert.rejects(verifyReadyPins(f.pins, f.store));
  }
  await assert.rejects(verifyReadyPins(Array(10_001).fill(f.pins[0]), f.store), /plan/);
  await assert.rejects(verifyReadyPins([{ repository: image, revision: [a] }], f.store), /immutable/);
});

function fakeClient(objects, fault) {
  const counts = { lists: 0, reads: 0, leases: 0, destroys: 0 };
  const control = '__control/native-publisher.json';
  const missing = () => Object.assign(Error('NoSuchKey'), { $metadata: { httpStatusCode: 404 } });
  let previous;
  const client = { destroy() { counts.destroys++; }, async send(command) {
    const { Key: path, Body: bytes, IfMatch, IfNoneMatch } = command.input;
    switch (command.constructor.name) {
      case 'GetObjectCommand': {
        if (path === control) throw missing();
        counts.reads++;
        if (counts.reads === 1 && fault === 'missing') throw missing();
        if (counts.reads === 1 && fault === 'transport') throw Error('Transient service failure');
        const value = objects.get(path);
        if (!value) throw missing();
        return { ContentLength: value.length, Body: Readable.from([value]),
          ETag: counts.reads === 1 && fault === 'etag' ? undefined : `"${md5(value)}"` };
      }
      case 'PutObjectCommand': {
        assert.equal(path, control, 'no asset writes permitted');
        assert.equal(counts.leases++ === 0 ? IfNoneMatch : IfMatch, previous ?? '*');
        previous = `"${md5(bytes)}"`;
        return { ETag: previous };
      }
      case 'ListObjectsV2Command': {
        counts.lists++;
        assert.equal(counts.leases, 1, 'the inventory is protected by a lease');
        const more = !command.input.ContinuationToken;
        return { IsTruncated: more, ...(more ? { NextContinuationToken: 'page2' } : {}),
          Contents: more ? [] : [...objects].map(([Key, value]) => ({ Key, Size: value.length, ETag: md5(value) })) };
      }
      default: throw Error('Unexpected object operation');
    }
  } };
  return { counts, createClient: () => client, log: () => {} };
}

async function argsFor(t, pins, total = 1_000_000) {
  const root = await mkdtemp(join(tmpdir(), 'ready-pins-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const plan = join(root, 'pins.json'), report = join(root, 'report.json');
  await writeFile(plan, JSON.stringify(pins));
  return { args: ['--apply', `--pins=${plan}`, `--report=${report}`, '--max-new-bytes=0', `--max-total-bytes=${total}`],
    report: async () => JSON.parse(await readFile(report, 'utf8')) };
}

test('142 completed pins across 15 simulator batches use 142 receipt GETs and no LIST, lease or asset writes', async t => {
  const pins = Array.from({ length: 142 }, (_, i) => ({ repository: image, revision: i.toString(16).padStart(40, '0') }));
  const objects = new Map(pins.map(pin => [key(pin), body(receipt(pin.repository, pin.revision))]));
  const mock = fakeClient(objects);
  for (let i = 0; i < pins.length; i += 10) {
    const batch = pins.slice(i, i + 10);
    const { args, report } = await argsFor(t, batch);
    await main(args, mock);
    const result = await report();
    assert.equal(result.skippedInventory, true);
    assert.equal(result.inventoryListRequests, 0);
    assert.equal(result.receiptReads, batch.length);
    assert.equal(result.remainingBytes, null);
    assert.equal(result.totalBytes, null);
    assert.equal(result.newBytes, 0);
    assert.equal(result.verifiedReceipts, batch.length);
  }
  assert.deepEqual(mock.counts, { lists: 0, reads: 142, leases: 0, destroys: 15 });
  const { args } = await argsFor(t, pins);
  await assert.rejects(main(args.slice(0, 3), mock), /budgets/);
});

test('missing receipts, GET failures and absent ETags recheck under the lease, report LIST pages and honor total storage', async t => {
  const reuse = process.env.ARKPEDIA_NATIVE_MEDIA_REUSE;
  delete process.env.ARKPEDIA_NATIVE_MEDIA_REUSE;
  t.after(() => {
    if (reuse === undefined) delete process.env.ARKPEDIA_NATIVE_MEDIA_REUSE;
    else process.env.ARKPEDIA_NATIVE_MEDIA_REUSE = reuse;
  });
  const pins = [{ repository: image, revision: a }], value = body(receipt(image, a));
  const objects = new Map([[key(pins[0]), value]]);
  for (const fault of ['missing', 'transport', 'etag']) {
    const mock = fakeClient(objects, fault);
    const { args, report } = await argsFor(t, pins);
    await main(args, mock);
    const result = await report();
    assert.equal(result.skippedInventory, false);
    assert.equal(result.inventoryListRequests, 2);
    assert.equal(result.receiptReads, 2);
    assert.equal(result.remainingBytes, 1_000_000 - value.length);
    assert.deepEqual(mock.counts, { lists: 2, reads: 2, leases: 2, destroys: 1 });
  }
  const { args } = await argsFor(t, pins, value.length - 1);
  const mock = fakeClient(objects, 'missing');
  await assert.rejects(main(args, mock), /budget/);
  assert.equal(mock.counts.leases, 2, 'release the lease after budget refusal');
});
