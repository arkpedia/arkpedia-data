// Server/build-side checks shared with the isolated public publisher.
import { createHash } from 'node:crypto';
import { COMMIT, REPOSITORIES } from './contract.mjs';
import { validateMediaDelivery } from './mediaDelivery.mjs';

const digest = /^[a-f0-9]{64}$/;
const record = value => value && typeof value === 'object' && !Array.isArray(value);
export const MAX_READY_BYTES = 1_000_000;
export const MAX_READY_PINS = 10_000;

export function readyIdentity(pin) {
  if (!REPOSITORIES.has(pin?.repository) || typeof pin.revision !== 'string' || !COMMIT.test(pin.revision)) {
    throw Error('Expected approved immutable public source');
  }
  return `${pin.repository}/${pin.revision}`;
}

// Hash the complete map before projecting a code-only subtree for the browser.
// A materialized pin has positive evidence of its own, distinct from no evidence.
export function mediaEvidence(native) {
  if (native === undefined) return 'materialized';
  // JSON object insertion order has no routing meaning. Preserve filename
  // arrays verbatim when comparing independent serializations of the same map.
  const json = JSON.stringify(native, (_, value) => record(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
  return createHash('sha256').update(json).digest('hex');
}

export function validateReadiness(value, repository, revision) {
  const key = readyIdentity({ repository, revision });
  if (value?.version !== 1 || value.repository !== repository || value.revision !== revision
    || !Number.isSafeInteger(value.files) || value.files <= 0 || !Number.isSafeInteger(value.bytes) || value.bytes < value.files
    || !record(value.shards) || !Object.keys(value.shards).length || Object.keys(value.shards).length > value.files
    || !Object.entries(value.shards).every(([shard, sha]) => digest.test(shard) && typeof sha === 'string' && digest.test(sha))) {
    throw Error(`Invalid unified readiness receipt: ${key}`);
  }
  const refs = value.references === undefined ? [] : value.references;
  if (!Array.isArray(refs) || refs.length > MAX_READY_PINS) throw Error('Invalid readiness references');
  const seen = new Set();
  for (const ref of refs) {
    const target = readyIdentity(ref);
    if (ref.repository === 'arkpedia-data' || seen.has(target) || target === key) throw Error('Invalid readiness reference');
    seen.add(target);
  }
  if (value.native !== undefined && repository === 'arkpedia-data' || value.media !== undefined && repository !== 'arkpedia-data') {
    throw Error('Unexpected readiness map');
  }
  const maps = repository === 'arkpedia-data' ? value.media
    : value.native === undefined ? undefined : { [repository]: { [revision]: value.native } };
  if (maps !== undefined) {
    validateMediaDelivery(maps);
    for (const [repo, revisions] of Object.entries(maps)) {
      if (!Object.keys(revisions).length) throw Error('Empty media delivery repository');
      for (const [commit, map] of Object.entries(revisions)) {
        if (repository === 'arkpedia-data' && !seen.has(`${repo}/${commit}`)) throw Error('Unreferenced readiness map');
        if (typeof map.baseRevision !== 'string' || Object.values(map.overrides).some(target => typeof target !== 'string')) {
          throw Error('Invalid media delivery target');
        }
      }
    }
  }
  return value;
}
