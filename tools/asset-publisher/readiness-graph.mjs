import { MAX_READY_PINS, mediaEvidence, readyIdentity } from './mediaReadiness.mjs';

// Each direct reference in a data receipt must agree with its native receipt.
// A publisher also verifies every retained storage revision, including v2 file
// overrides. Those physical addresses never become extra page or API maps.
export async function verifyReceiptGraph(pins, read, { physical = true } = {}) {
  if (!Array.isArray(pins) || pins.length === 0 || pins.length > MAX_READY_PINS) throw Error('An immutable source plan is required');
  const queue = [], seen = new Set(), logical = new Set(), results = new Map();
  function add(current, stored = false) {
    const key = readyIdentity(current);
    if (!stored) logical.add(key);
    if (seen.has(key)) return;
    if (seen.size >= MAX_READY_PINS) throw Error('Too many referenced public revisions');
    seen.add(key);
    queue.push(current);
  }
  for (const pin of pins) add(pin);
  for (let i = 0; i < queue.length;) {
    const batch = queue.slice(i, i + 8);
    i += batch.length;
    const receipts = await Promise.all(batch.map(read));
    for (const ready of receipts) {
      if (!ready) return null;
      const { repository, revision, native, media, references } = ready;
      // Drop large directory hashes as soon as they have been validated.
      results.set(readyIdentity(ready), { repository, revision, native, media, references });
      for (const ref of references ?? []) add(ref);
      if (physical && native) {
        for (const target of [native.baseRevision, ...Object.values(native.overrides), ...Object.keys(native.files ?? {})]) {
          if (target !== revision) add({ repository, revision: target }, true);
        }
      }
    }
  }
  const identities = [], mediaDelivery = {};
  for (const key of logical) {
    const { repository, revision, native, media, references } = results.get(key);
    if (repository === 'arkpedia-data') {
      for (const ref of references ?? []) {
        const expected = results.get(readyIdentity(ref));
        if (mediaEvidence(media?.[ref.repository]?.[ref.revision]) !== mediaEvidence(expected.native)) {
          throw Error(`Inconsistent release media: ${readyIdentity(ref)}`);
        }
      }
    } else if (native) (mediaDelivery[repository] ??= {})[revision] = native;
    identities.push({ repository, revision, reused: true });
  }
  return { identities, mediaDelivery, verifiedReceipts: results.size };
}
