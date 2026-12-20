// Future publication uses only GitHub and the unified bucket, never the old mirror.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assetReferences, descriptor, maxFileBytes, objectKey, publicFile, readyKey } from './contract.mjs';
import { boundedMap, mirrorRevision, revisionMetadata, source, verifyGitBlob } from './mirror-github-assets.mjs';
import { planMediaReuse } from './media-reuse.mjs';
import { MAX_READY_BYTES, MAX_READY_PINS, readyIdentity as pin, validateReadiness } from './mediaReadiness.mjs';
import { verifyReceiptGraph } from './readiness-graph.mjs';
import { mediaRevision, validateMediaDelivery } from './mediaDelivery.mjs';
import { NATIVE_BUCKET, acquireNativeLease, dedupDataKey, nativeContentType, nativeKey, nativePublisherClient, nativeStore } from './native-assets.mjs';

const md5 = bytes => createHash('md5').update(bytes).digest('hex');
const readyPath = (repository, revision) => repository === 'arkpedia-data' ? readyKey(repository, revision) : `__ready/${repository}/${revision}`;
const validSize = value => Number.isSafeInteger(value) && value >= 0;
function receipt(bytes, repository, revision) {
  assert.ok(bytes.length <= MAX_READY_BYTES, 'Oversized unified readiness receipt');
  return validateReadiness(JSON.parse(bytes), repository, revision);
}

/** A missing or unreadable receipt requires the leased inventory path. Malformed
 * immutable records fail closed, even if all their dependencies are present. */
export async function verifyReadyPins(pins, destination) {
  return verifyReceiptGraph(pins, async ({ repository, revision }) => {
    let body;
    try { body = await destination.get(readyPath(repository, revision), MAX_READY_BYTES); }
    catch { return null; }
    return body == null ? null : receipt(body, repository, revision);
  });
}

export async function planUnifiedAssets(pins, destination, resolveSource, { reuseMedia = false, reuseFiles = false } = {}) {
  assert.ok(Array.isArray(pins) && pins.length && pins.length <= MAX_READY_PINS, 'An immutable source plan is required');
  const existing = await destination.list('');
  const receipts = new Map();
  async function readReceipt(repository, revision, key) {
    const identity = pin({ repository, revision });
    if (receipts.has(identity)) return receipts.get(identity);
    assert.ok(existing.has(key), `Missing physical readiness receipt: ${identity}`);
    const body = await destination.get(key, MAX_READY_BYTES);
    assert.ok(existing.get(key).bytes === body.length && existing.get(key).md5 === md5(body), 'Unified receipt changed during inventory');
    const saved = receipt(body, repository, revision);
    receipts.set(identity, saved);
    return saved;
  }
  let reuseReceiptsLoaded = false;
  async function loadReuseReceipts() {
    if (reuseReceiptsLoaded) return;
    // Historical receipts only help plan unpublished media. Completed pins still
    // verify their own dependency graph, without reading unrelated history.
    await boundedMap([...existing.keys()].filter(key => key.startsWith('__ready/')), 8, async key => {
      const [, repository, revision] = key.split('/');
      await readReceipt(repository, revision, key);
    });
    reuseReceiptsLoaded = true;
  }
  const queue = new Map(), media = [], data = [], desired = new Map(), identities = [];
  const enqueue = ref => {
    queue.set(pin(ref), ref);
    assert.ok(queue.size <= MAX_READY_PINS, 'Too many referenced public revisions');
  };
  pins.forEach(enqueue);
  const add = (key, item) => {
    if (desired.has(key)) assert.deepEqual(desired.get(key), item, 'Conflicting unified object descriptors');
    desired.set(key, item);
    const saved = existing.get(key);
    if (saved) assert.ok(saved.bytes === item.bytes && (!item.md5 || saved.md5 === item.md5), `Immutable unified conflict: ${key}`);
  };
  for (const [identity, current] of queue) {
    const { repository, revision } = current;
    const key = readyPath(repository, revision);
    if (existing.has(key)) {
      const saved = await readReceipt(repository, revision, key);
      saved.references?.forEach(enqueue);
      identities.push({ repository, revision, reused: true });
      continue;
    }
    const input = await resolveSource(repository, revision);
    assert.ok(input.files?.length && input.files.every(file => descriptor(file, maxFileBytes(repository)) && publicFile(repository, file.path)), 'Invalid public Git tree');
    assert.equal(new Set(input.files.map(file => file.path)).size, input.files.length, 'Duplicate public Git path');
    const references = new Map();
    if (repository === 'arkpedia-data') await boundedMap(input.files, 8, async file => {
      const bytes = await input.read(file); verifyGitBlob(bytes, file);
      for (const ref of assetReferences(bytes.toString('utf8'))) references.set(pin(ref), ref);
      if (file.path === 'release/manifest.json') for (const [repository, revision] of Object.entries(JSON.parse(bytes).assets ?? {})) {
        const ref = { repository, revision }; references.set(pin(ref), ref);
      }
    });
    references.forEach(enqueue);
    const metadata = await revisionMetadata({ repository, revision, files: input.files, references: [...references.values()] });
    if (reuseMedia && repository !== 'arkpedia-data') await loadReuseReceipts();
    const legacyHashes = new Map();
    // Why a stored object is not exactly this file, or undefined when it is. Identity is its
    // recorded Git hash, or for older uploads the MD5 of the original Git bytes, read once per blob.
    const conflict = async (key, file) => {
      const listed = existing.get(key), saved = await destination.head(key);
      if (saved.ContentLength !== file.bytes || saved.ETag?.replaceAll('"', '') !== listed.md5
        || saved.ContentType !== nativeContentType(file.path) || saved.CacheControl !== 'public, max-age=31536000, immutable') return 'Existing native HTTP metadata conflict';
      if (saved.Metadata?.['git-sha1']) return saved.Metadata['git-sha1'] === file.sha ? undefined : 'Existing native Git identity conflict';
      if (!legacyHashes.has(file.sha)) legacyHashes.set(file.sha, (async () => {
        const body = await input.read(file); verifyGitBlob(body, file); return md5(body);
      })());
      return await legacyHashes.get(file.sha) === listed.md5 ? undefined : 'Existing native bytes conflict';
    };
    const native = reuseMedia && repository !== 'arkpedia-data' ? await planMediaReuse(repository, revision, input.files, metadata.receipt.shards, receipts, existing,
      reuseFiles ? { identical: async (path, stored, file) => !await conflict(nativeKey(repository, stored, path), file) } : {}) : undefined;
    const entry = { repository, revision, ...input, metadata, native, body: native ? Buffer.from(JSON.stringify({ ...metadata.receipt, native })) : metadata.body, references: metadata.receipt.references || [], verifiedPaths: new Set() };
    if (repository === 'arkpedia-data') {
      data.push(entry);
      for (const file of input.files) add(objectKey(file.sha), { bytes: file.bytes });
      for (const [key, body] of metadata.indexes) add(key, { bytes: body.length, md5: md5(body) });
    } else {
      media.push(entry);
      const physicalKey = file => nativeKey(repository, mediaRevision(native ? { [repository]: { [revision]: native } } : undefined, repository, revision, file.path, true), file.path);
      for (const file of input.files) {
        const path = physicalKey(file); add(path, { bytes: file.bytes });
        if (path !== nativeKey(repository, revision, file.path)) {
          assert.ok(existing.has(path), 'Reused native file is missing');
          entry.verifiedPaths.add(path);
        }
      }
      await boundedMap(input.files.filter(file => existing.has(physicalKey(file)) && !entry.verifiedPaths.has(physicalKey(file))), 16, async file => {
        const key = physicalKey(file);
        const problem = await conflict(key, file);
        assert.ok(!problem, problem);
        entry.verifiedPaths.add(key);
      });
    }
    receipts.set(identity, { ...metadata.receipt, ...(native ? { native } : {}) });
    assert.ok(entry.body.length <= MAX_READY_BYTES, 'Native readiness exceeds reader limit');
    if (repository !== 'arkpedia-data') add(key, { bytes: entry.body.length, md5: md5(entry.body) });
    identities.push({ repository, revision, reused: false });
  }
  for (const entry of data) {
    const mediaDelivery = {};
    for (const ref of entry.references) {
      const saved = receipts.get(pin(ref));
      assert.ok(saved, 'Missing referenced media readiness');
      if (saved.native) {
        mediaDelivery[ref.repository] ??= {};
        mediaDelivery[ref.repository][ref.revision] = saved.native;
      }
    }
    validateMediaDelivery(mediaDelivery);
    entry.body = Object.keys(mediaDelivery).length ? Buffer.from(JSON.stringify({ ...entry.metadata.receipt, media: mediaDelivery })) : entry.metadata.body;
    assert.ok(entry.body.length <= MAX_READY_BYTES, 'Data readiness exceeds reader limit');
    receipts.set(pin(entry), receipt(entry.body, entry.repository, entry.revision));
    add(readyPath(entry.repository, entry.revision), { bytes: entry.body.length, md5: md5(entry.body) });
  }
  // A partial miss must never let an invalid completed dependency pass through
  // the slow path. Only read additional storage targets named by this plan.
  const checked = await verifyReceiptGraph(pins, ({ repository, revision }) => readReceipt(repository, revision, readyPath(repository, revision)));
  assert.ok(checked, 'Incomplete unified receipt graph');
  let existingBytes = 0, newBytes = 0, newObjects = 0;
  for (const item of existing.values()) { assert.ok(validSize(item.bytes), 'Invalid unified inventory size'); existingBytes += item.bytes; }
  for (const [key, item] of desired) if (!existing.has(key)) { newBytes += item.bytes; newObjects++; }
  assert.ok(validSize(existingBytes + newBytes), 'Unified inventory exceeds safe integer range');
  const { mediaDelivery, verifiedReceipts } = checked;
  return { existing, media, data, desired, summary: { existingBytes, newBytes, newObjects, totalBytes: existingBytes + newBytes, identities,
    source: 'immutable GitHub repositories', destination: NATIVE_BUCKET, oldBucketRequired: false, mediaDelivery, verifiedReceipts } };
}

function checkBudgets({ maxNewBytes, maxTotalBytes }) {
  assert.ok(validSize(maxNewBytes) && validSize(maxTotalBytes) && maxTotalBytes > 0, 'Explicit integer byte budgets are required');
}

export async function publishUnifiedAssets(plan, destination, { maxNewBytes, maxTotalBytes, log = console.log }) {
  checkBudgets({ maxNewBytes, maxTotalBytes });
  assert.ok(plan.summary.newBytes <= maxNewBytes && plan.summary.totalBytes <= maxTotalBytes, 'Unified storage budget exceeded; no asset writes performed');
  // Complete every media dependency before publishing any newly referenced JSON.
  for (const entry of plan.media) {
    const physicalKey = file => nativeKey(entry.repository, mediaRevision(entry.native ? { [entry.repository]: { [entry.revision]: entry.native } } : undefined, entry.repository, entry.revision, file.path, true), file.path);
    const bySha = new Map();
    for (const file of entry.files) {
      if (!bySha.has(file.sha)) bySha.set(file.sha, []);
      bySha.get(file.sha).push(file);
    }
    const knownMedia = new Map([...bySha].filter(([, files]) => files.every(file => entry.verifiedPaths.has(physicalKey(file))))
      .map(([sha, files]) => [objectKey(sha), files[0].bytes]));
    // Keep small uploads moving in parallel while reserving bytes before reading
    // each body. Large media still share the same 256 MB in-flight limit.
    await mirrorRevision({ ...entry, known: knownMedia, concurrency: 16, maxInFlightBytes: 256_000_000, log, store: { put: async (key, bytes) => {
      if (key.startsWith('github-v1/objects/')) {
        const files = bySha.get(key.slice('github-v1/objects/'.length));
        assert.ok(files?.length, 'Unexpected native Git blob');
        for (const file of files) {
          const path = physicalKey(file);
          if (!entry.verifiedPaths.has(path)) await destination.put(path, bytes, nativeContentType(file.path));
        }
      } else if (entry.metadata.indexes.has(key)) {
        assert.ok(bytes.equals(entry.metadata.indexes.get(key)), 'Native receipt index changed');
      } else {
        assert.equal(key, readyKey(entry.repository, entry.revision));
        assert.ok(bytes.equals(entry.metadata.body), 'Native completion receipt changed');
        await destination.put(readyPath(entry.repository, entry.revision), entry.body, 'application/json; charset=utf-8');
      }
    } } });
  }
  const known = new Map([...plan.existing].filter(([key]) => /^github-v1\/objects\/[a-f0-9]{40}$/.test(key)).map(([key, item]) => [key, item.bytes]));
  for (const entry of plan.data) await mirrorRevision({ ...entry, known, log, store: { put: async (key, bytes) => {
    assert.ok(dedupDataKey(key) && plan.desired.has(key), 'Unexpected deduplicated data write');
    if (key === readyKey(entry.repository, entry.revision)) {
      assert.ok(bytes.equals(entry.metadata.body), 'Data completion receipt changed'); bytes = entry.body;
    }
    const saved = plan.existing.get(key);
    if (saved) { assert.ok(saved.bytes === bytes.length && saved.md5 === md5(bytes), 'Immutable data conflict'); return; }
    await destination.put(key, bytes, key.endsWith('.json') ? 'application/json' : 'application/octet-stream');
  } } });
}

export async function main(args = process.argv.slice(2), { createClient = nativePublisherClient, log = console.log } = {}) {
  const options = {};
  for (const arg of args) {
    const [key, ...value] = arg.split('=');
    assert.ok(['--apply', '--pins', '--cache', '--max-new-bytes', '--max-total-bytes', '--report'].includes(key) && !(key in options), 'Unknown or duplicate unified-assets option');
    assert.ok(key === '--apply' ? !value.length : value.join('='), 'Invalid unified-assets option');
    options[key] = value.join('=');
  }
  assert.ok(options['--pins'], 'Explicit immutable source pins are required');
  const pins = JSON.parse(await readFile(options['--pins'], 'utf8'));
  const budgets = { maxNewBytes: Number(options['--max-new-bytes']), maxTotalBytes: Number(options['--max-total-bytes']) };
  if ('--apply' in options) checkBudgets(budgets);
  const operations = { inventoryListRequests: 0, receiptReads: 0 };
  const client = createClient();
  let lease, heartbeat;
  try {
    if ('--apply' in options) {
      const ready = await verifyReadyPins(pins, nativeStore(client, NATIVE_BUCKET, operations));
      if (ready) {
        const summary = { existingBytes: null, newBytes: 0, newObjects: 0, totalBytes: null, skippedInventory: true,
          source: 'immutable GitHub repositories', destination: NATIVE_BUCKET, oldBucketRequired: false,
          remainingBytes: null, ...operations, ...ready };
        log(JSON.stringify(summary, null, 2));
        if (options['--report']) await writeFile(options['--report'], JSON.stringify({ observedAt: new Date().toISOString(), applied: true, ...summary }, null, 2));
        return;
      }
      lease = await acquireNativeLease(client, { operations });
      heartbeat = setInterval(() => { lease.renew().catch(() => {}); }, 60_000); heartbeat.unref();
    }
    const destination = lease?.destination || nativeStore(client, NATIVE_BUCKET, operations);
    const cache = resolve(options['--cache'] || '.cache/github-unified');
    const reuseFiles = process.env.ARKPEDIA_NATIVE_MEDIA_REUSE === 'true' && process.env.ARKPEDIA_NATIVE_MEDIA_FILE_REUSE === 'true';
    const plan = await planUnifiedAssets(pins, destination, (repository, revision) => source(repository, revision, cache), { reuseMedia: process.env.ARKPEDIA_NATIVE_MEDIA_REUSE === 'true', reuseFiles });
    Object.assign(plan.summary, operations, { skippedInventory: false,
      remainingBytes: lease ? budgets.maxTotalBytes - plan.summary.totalBytes : null });
    log(JSON.stringify(plan.summary, null, 2));
    if (lease) {
      if (process.env.ARKPEDIA_NATIVE_MEDIA_REUSE === 'true') {
        const response = await fetch('https://www.arkpedia.net/build-info.json', { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
        const info = response.ok && await response.json();
        assert.ok(info?.nativeMediaDelivery === 1 && info.deploymentRole === 'production' && info.dirty === false, 'Production must support native media reuse before publication');
        assert.ok(!reuseFiles || info.nativeMediaFiles === 1, 'Production must support single-file media reuse before publication');
      }
      lease.assertValid();
      await publishUnifiedAssets(plan, destination, { ...budgets, log });
      lease.assertValid();
    }
    if (options['--report']) await writeFile(options['--report'], JSON.stringify({ observedAt: new Date().toISOString(), applied: !!lease, ...plan.summary }, null, 2));
  } finally {
    clearInterval(heartbeat);
    try { await lease?.release(); } finally { client.destroy(); }
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
