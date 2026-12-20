import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { directory } from './contract.mjs';
import { boundedMap } from './mirror-github-assets.mjs';
import { MAX_MEDIA_DELIVERY_BYTES, mediaGroup, mediaRevision, reusesMediaFiles, validateMediaDelivery } from './mediaDelivery.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const directories = paths => [...new Set(paths.map(directory))].sort();
function groups(repository, dirs, shards) {
  const result = new Map();
  for (const dir of dirs) {
    const group = mediaGroup(repository, `${dir ? `${dir}/` : ''}file.webp`);
    assert.ok(shards[hash(dir)], 'Missing native directory identity');
    if (!result.has(group)) result.set(group, []);
    result.get(group).push([dir, shards[hash(dir)]]);
  }
  return new Map([...result].map(([group, entries]) => [group, hash(JSON.stringify(entries.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)))]));
}

// A page carries its release's maps, so single-file entries stay few. Past the limit, the
// folders that save least per entry are stored whole again and their entries disappear.
export const MAX_FILE_MAP_BYTES = 8_000;
// A folder cheaper than this to store again is not worth an entry.
const MIN_FILE_REUSE_BYTES = 1_000_000;

/** Where one folder's files are stored: the revision holding most of them, and every file
 * kept elsewhere by name. A file the folder no longer has, but that revision does, is named
 * at `revision`, which never stores it: the old picture must not answer for a deleted one. */
function placeGroup(repository, revision, group, locations, physical) {
  const counts = new Map();
  for (const target of locations.values()) counts.set(target, (counts.get(target) ?? 0) + 1);
  const [target] = [...counts].sort((a, b) => b[1] - a[1] || (a[0] === revision) - (b[0] === revision) || a[0].localeCompare(b[0]))[0];
  const files = [...locations].filter(([, at]) => at !== target).map(([path, at]) => [at, path]);
  for (const path of target === revision ? [] : physical.get(target)?.get(group) ?? []) if (!locations.has(path)) files.push([revision, path]);
  return { target, files };
}
function fileMap(repository, placed) {
  const map = {};
  for (const { files } of placed) for (const [target, path] of files) ((map[target] ??= {})[mediaGroup(repository, path)] ??= []).push(path.slice(path.lastIndexOf('/') + 1));
  const sorted = (value, inner) => Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1).map(([key, item]) => [key, inner(item)]));
  return sorted(map, folders => sorted(folders, names => names.sort()));
}
const fileMapBytes = (repository, placed) => Buffer.byteLength(JSON.stringify(fileMap(repository, placed)));

/** Readiness hashes prove complete same-path groups, not merely equal file sizes.
 * Only completed physical copies are candidates; aliases are flattened, never chained.
 * With `identical(path, storedRevision, file)`, which must prove the stored bytes are the
 * file's, a changed image or skin folder keeps its unchanged files where they are. */
export async function planMediaReuse(repository, revision, files, shards, receipts, existing, { identical } = {}) {
  // Stored revision -> group -> paths.
  const physical = new Map();
  const prefix = `arkpedia/${repository}/`;
  for (const key of existing.keys()) if (key.startsWith(prefix)) {
    const rest = key.slice(prefix.length), slash = rest.indexOf('/');
    const rev = rest.slice(0, slash), path = rest.slice(slash + 1), group = mediaGroup(repository, path);
    if (!physical.has(rev)) physical.set(rev, new Map());
    if (!physical.get(rev).has(group)) physical.get(rev).set(group, []);
    physical.get(rev).get(group).push(path);
  }
  // Each completed view: group -> path -> the revision that stores it.
  const catalog = new Map(), views = [];
  for (const saved of [...receipts.values()].filter(value => value.repository === repository && existing.has(`__ready/${repository}/${value.revision}`)).sort((a, b) => a.revision.localeCompare(b.revision))) {
    const maps = saved.native ? validateMediaDelivery({ [repository]: { [saved.revision]: saved.native } }) : {};
    const locate = group => {
      const locations = new Map();
      for (const [rev, stored] of physical) for (const path of stored.get(group) ?? []) {
        if (mediaRevision(maps, repository, saved.revision, path, true) === rev && saved.shards[hash(directory(path))]) locations.set(path, rev);
      }
      return locations;
    };
    const paths = [];
    for (const group of new Set([...physical.values()].flatMap(stored => [...stored.keys()]))) for (const path of locate(group).keys()) paths.push(path);
    const dirs = directories(paths);
    // A damaged completed view must never become a reuse authority.
    assert.equal(dirs.length, Object.keys(saved.shards).length, 'Incomplete native reuse directories');
    assert.equal(paths.length, saved.files, 'Incomplete native reuse files');
    views.push(locate);
    for (const [group, signature] of groups(repository, dirs, saved.shards)) catalog.set(`${group}:${signature}`, locate);
  }
  const wanted = new Map();
  for (const file of files) {
    const group = mediaGroup(repository, file.path);
    if (!wanted.has(group)) wanted.set(group, []);
    wanted.get(group).push(file);
  }
  const stored = (rev, path) => existing.get(`${prefix}${rev}/${path}`);
  const targets = new Map(), shared = [];
  for (const [group, signature] of groups(repository, directories(files.map(file => file.path)), shards)) {
    const members = wanted.get(group);
    let locations = catalog.get(`${group}:${signature}`)?.(group);
    if (!locations && identical && reusesMediaFiles(repository)) {
      // The completed view that shares most with this folder, judged by size first: only
      // its files are then proven, so one folder costs one round of checks.
      let best = 0, nearest;
      for (const locate of views) {
        const view = locate(group);
        const bytes = members.reduce((sum, file) => sum + (view.has(file.path) && stored(view.get(file.path), file.path).bytes === file.bytes ? file.bytes : 0), 0);
        if (bytes > best) { best = bytes; nearest = view; }
      }
      if (best >= MIN_FILE_REUSE_BYTES) {
        locations = new Map(members.map(file => [file.path, revision]));
        await boundedMap(members.filter(file => nearest.has(file.path) && stored(nearest.get(file.path), file.path).bytes === file.bytes), 32, async file => {
          if (await identical(file.path, nearest.get(file.path), file)) locations.set(file.path, nearest.get(file.path));
        });
      }
    }
    if (!locations) { targets.set(group, revision); continue; }
    const placed = placeGroup(repository, revision, group, locations, physical);
    targets.set(group, placed.target);
    if (placed.files.length) shared.push({ ...placed, group, saved: members.reduce((sum, file) => sum + (locations.get(file.path) === revision ? 0 : file.bytes), 0), cost: fileMapBytes(repository, [placed]) });
  }
  // The folders that save most per map byte keep their entries; the rest are stored whole,
  // as all are while single-file reuse is off.
  const kept = [];
  for (const item of shared.sort((a, b) => b.saved / b.cost - a.saved / a.cost || (a.group < b.group ? -1 : 1))) {
    if (identical && item.saved >= MIN_FILE_REUSE_BYTES && fileMapBytes(repository, [...kept, item]) <= MAX_FILE_MAP_BYTES) kept.push(item);
    else targets.set(item.group, revision);
  }
  const counts = new Map();
  for (const target of targets.values()) counts.set(target, (counts.get(target) ?? 0) + 1);
  const baseRevision = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  const overrides = Object.fromEntries([...targets].filter(([, target]) => target !== baseRevision).sort(([a], [b]) => a.localeCompare(b)));
  // A directory deleted by the new source must not reappear from the baseline.
  for (const group of physical.get(baseRevision)?.keys() ?? []) if (!targets.has(group)) overrides[group] = revision;
  const native = { version: kept.length ? 2 : 1, baseRevision, overrides: Object.fromEntries(Object.entries(overrides).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)), ...(kept.length ? { files: fileMap(repository, kept) } : {}) };
  const delivery = { [repository]: { [revision]: native } };
  // An old snapshot may predate thousands of folders in the most-used copy.
  // Naming the retained groups instead preserves every physical file target.
  if (native.version === 1 && baseRevision !== revision && Buffer.byteLength(JSON.stringify(delivery)) > MAX_MEDIA_DELIVERY_BYTES) {
    const allowed = new Set(files.map(file => file.path));
    for (const paths of physical.get(revision)?.values() ?? []) {
      for (const path of paths) assert.ok(allowed.has(path), 'Unexpected native path at alternate base');
    }
    native.baseRevision = revision;
    native.overrides = Object.fromEntries([...targets].filter(([, target]) => target !== revision).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  }
  validateMediaDelivery(delivery);
  return native;
}
