// Small immutable source-to-storage maps. Files stay byte-for-byte unchanged;
// complete model bundles always share one physical revision and relative base.
const COMMIT = /^[a-f0-9]{40}$/;
const REPOSITORY = /^arkpedia-(?:(?:image|skin|sd|l2d)-assets|color-palette|voice-(?:english|japanese|mandarin|korean|regional))$/;
// Art read one file at a time by its full address. Model bundles and voice packs are read
// relative to a folder, so their files always share one revision.
const FILE_REPOSITORY = /^arkpedia-(?:image|skin)-assets$/;
export const MAX_MEDIA_DELIVERY_BYTES = 128_000;
/** Whether single files of this repository may sit at another revision than their folder. */
export const reusesMediaFiles = repository => FILE_REPOSITORY.test(repository);
export function mediaGroup(repository, path) {
  const parts = path.split('/');
  if (/^arkpedia-(?:sd|l2d)-assets$/.test(repository) && parts[0] === 'models') {
    const bundle = parts.findIndex((part, i) => i > 0 && /^(?:[a-f0-9]{12}|[a-f0-9]{40})$/.test(part));
    return bundle < 0 ? 'models' : parts.slice(0, bundle + 1).join('/');
  }
  return parts.slice(0, -1).join('/');
}
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const validGroup = (repository, group) => group.length <= 1024 && !/[\\\u0000-\u001f\u007f]/.test(group)
  && (!group || group.split('/').every(part => part && part !== '.' && part !== '..'))
  && mediaGroup(repository, `${group ? `${group}/` : ''}file.webp`) === group;
// Version 2: revision -> folder -> file names stored there instead of at the folder's revision.
function validateFiles(repository, files) {
  if (!reusesMediaFiles(repository) || !object(files)) throw Error('Invalid media delivery files');
  const seen = new Set();
  for (const [revision, folders] of Object.entries(files)) {
    if (!COMMIT.test(revision) || !object(folders)) throw Error('Invalid media delivery files');
    for (const [group, names] of Object.entries(folders)) {
      if (!validGroup(repository, group) || !Array.isArray(names) || !names.length) throw Error('Invalid media delivery files');
      for (const name of names) {
        const path = `${group}/${name}`;
        if (typeof name !== 'string' || !name || name.length > 1024 || name === '.' || name === '..' || /[\\/\u0000-\u001f\u007f]/.test(name) || seen.has(path)) throw Error('Invalid media delivery file');
        seen.add(path);
      }
    }
  }
}
export function validateMediaDelivery(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || new TextEncoder().encode(JSON.stringify(value)).length > MAX_MEDIA_DELIVERY_BYTES) throw Error('Invalid media delivery size');
  for (const [repository, revisions] of Object.entries(value)) {
    if (!REPOSITORY.test(repository) || !revisions || typeof revisions !== 'object' || Array.isArray(revisions)) throw Error('Invalid media delivery repository');
    for (const [revision, map] of Object.entries(revisions)) {
      if (!COMMIT.test(revision) || !map || ![1, 2].includes(map.version) || !COMMIT.test(map.baseRevision) || !map.overrides || typeof map.overrides !== 'object' || Array.isArray(map.overrides)
        || Object.keys(map).some(key => !['version', 'baseRevision', 'overrides', ...(map.version === 2 ? ['files'] : [])].includes(key))) throw Error('Invalid media delivery revision');
      for (const [group, target] of Object.entries(map.overrides)) {
        if (!COMMIT.test(target) || !validGroup(repository, group)) throw Error('Invalid media delivery group');
      }
      if (map.version === 2) validateFiles(repository, map.files);
    }
  }
  return value;
}
export function mediaRevision(maps, repository, revision, encodedPath, rawPath = false) {
  const map = maps?.[repository]?.[revision];
  if (!map) return revision;
  // Decode only for directory matching; the caller's URL/template stays intact.
  const path = rawPath ? encodedPath : encodedPath.split(/[?#]/, 1)[0].split('/').map(part => {
    try { return decodeURIComponent(part); } catch { return part; }
  }).join('/');
  const group = mediaGroup(repository, path);
  if (map.files) {
    const name = path.slice(path.lastIndexOf('/') + 1);
    for (const [target, folders] of Object.entries(map.files)) if (Object.hasOwn(folders, group) && folders[group].includes(name)) return target;
  }
  return Object.hasOwn(map.overrides, group) ? map.overrides[group] : map.baseRevision;
}
