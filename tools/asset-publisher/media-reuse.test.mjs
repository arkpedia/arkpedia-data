import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { planUnifiedAssets, publishUnifiedAssets } from './unified-assets.mjs';
import { mediaGroup, mediaRevision, validateMediaDelivery } from './mediaDelivery.mjs';
import { MAX_FILE_MAP_BYTES } from './media-reuse.mjs';

const hash = (kind, value) => createHash(kind).update(value).digest('hex');
const a = 'a'.repeat(40), b = 'b'.repeat(40), c = 'c'.repeat(40);
const image = 'arkpedia-image-assets', chibi = 'arkpedia-sd-assets', art = 'arkpedia-l2d-assets';
const file = (path, text = path) => {
  const body = Buffer.from(text);
  return { path, body, bytes: body.length, sha: hash('sha1', Buffer.concat([Buffer.from(`blob ${body.length}\0`), body])) };
};
function fixture() {
  const objects = new Map(), heads = new Map(), writes = [], reads = [], gets = [];
  const store = {
    heads,
    list: async () => new Map([...objects].map(([key, value]) => [key, { bytes: value.length, md5: hash('md5', value) }])),
    get: async key => { gets.push(key); return objects.get(key); }, head: async key => heads.get(key),
    put: async (key, body, contentType) => {
      writes.push(key); objects.set(key, body);
      heads.set(key, { ContentLength: body.length, ETag: hash('md5', body), ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable', Metadata: { 'git-sha1': hash('sha1', Buffer.concat([Buffer.from(`blob ${body.length}\0`), body])) } });
    },
  };
  const publish = async (repository, revision, files, reuseMedia = true, reuseFiles = false) => {
    const plan = await planUnifiedAssets([{ repository, revision }], store, async () => ({ files: [...files].sort((a, b) => a.path.localeCompare(b.path)), read: async f => { reads.push(f.path); return f.body; } }), { reuseMedia, reuseFiles });
    await publishUnifiedAssets(plan, store, { maxNewBytes: 1_000_000_000, maxTotalBytes: 2_000_000_000, log: () => {} });
    return plan;
  };
  return { objects, writes, reads, gets, store, publish };
}
test('completed pins read only their dependency receipts while retaining the full storage budget', async () => {
  const f = fixture(), files = [file('icons/a.webp')];
  await f.publish(image, a, files, false);
  const original = JSON.parse(f.objects.get(`__ready/${image}/${a}`));
  for (let i = 0; i < 1000; i++) {
    const revision = i.toString(16).padStart(40, '0');
    f.objects.set(`__ready/${image}/${revision}`, Buffer.from(JSON.stringify({ ...original, revision })));
  }
  f.gets.length = 0; f.writes.length = 0;
  const noSource = async () => { throw Error('Completed pins must not load Git sources'); };
  const plan = await planUnifiedAssets([{ repository: image, revision: a }], f.store, noSource, { reuseMedia: true });
  assert.deepEqual(f.gets, [`__ready/${image}/${a}`]);
  assert.equal(plan.summary.newBytes, 0);
  assert.equal(plan.summary.newObjects, 0);
  assert.equal(plan.summary.existingBytes, [...f.objects.values()].reduce((sum, body) => sum + body.length, 0));
  await assert.rejects(publishUnifiedAssets(plan, f.store, { maxNewBytes: 0, maxTotalBytes: plan.summary.existingBytes - 1 }), /budget/);
  assert.deepEqual(f.writes, []);

  const json = file('release/manifest.json', JSON.stringify({ assets: { [image]: a } }));
  await f.publish('arkpedia-data', b, [json]);
  f.gets.length = 0;
  const dataPlan = await planUnifiedAssets([{ repository: 'arkpedia-data', revision: b }], f.store, noSource, { reuseMedia: true });
  assert.deepEqual(f.gets, [`github-v1/ready/arkpedia-data/${b}.json`, `__ready/${image}/${a}`]);
  assert.equal(dataPlan.summary.identities.length, 2, 'completed data still follows its media dependencies');
});
test('new data preserves referenced media mappings without reading unrelated history', async () => {
  const f = fixture(), files = [file('icons/a.webp')];
  await f.publish(image, a, files, false);
  await f.publish(image, b, files);
  const native = JSON.parse(f.objects.get(`__ready/${image}/${b}`)).native;
  assert.equal(native.baseRevision, a);
  f.objects.set(`__ready/${image}/${'d'.repeat(40)}`, Buffer.from('{}'));
  f.gets.length = 0;
  const json = file('release/manifest.json', JSON.stringify({ assets: { [image]: b } }));
  const plan = await planUnifiedAssets([{ repository: 'arkpedia-data', revision: c }], f.store, async repository => {
    assert.equal(repository, 'arkpedia-data', 'completed media must not load Git sources');
    return { files: [json], read: async value => value.body };
  }, { reuseMedia: true });
  assert.deepEqual(f.gets, [`__ready/${image}/${b}`, `__ready/${image}/${a}`], 'verify the mapped storage pin, leaving unrelated history untouched');
  assert.equal(plan.media.length, 0);
  assert.deepEqual(JSON.parse(plan.data[0].body).media[image][b], native);
  await publishUnifiedAssets(plan, f.store, { maxNewBytes: 1_000_000, maxTotalBytes: 2_000_000, log: () => {} });
  const ready = JSON.parse(f.objects.get(`github-v1/ready/arkpedia-data/${c}.json`));
  assert.deepEqual(ready.media[image][b], native);

  f.writes.length = 0;
  await assert.rejects(f.publish(image, c, files), /Invalid unified readiness receipt/);
  assert.deepEqual(f.writes, [], 'new media still validates historical reuse authorities before writing');
});
test('new media loads historical receipts once and reuses already verified requested receipts', async () => {
  const f = fixture(), files = [file('icons/a.webp')];
  await f.publish(image, a, files, false);
  f.gets.length = 0;
  const pins = [{ repository: image, revision: a }, { repository: image, revision: b }];
  const plan = await planUnifiedAssets(pins, f.store, async () => ({ files, read: async value => value.body }), { reuseMedia: true });
  assert.deepEqual(f.gets, [`__ready/${image}/${a}`]);
  assert.equal(plan.media[0].native.baseRevision, a);
});
test('completed pins still reject receipts changed since inventory', async () => {
  const f = fixture();
  await f.publish(image, a, [file('icons/a.webp')], false);
  f.store.get = async () => Buffer.from('{}');
  await assert.rejects(planUnifiedAssets([{ repository: image, revision: a }], f.store,
    async () => { throw Error('Unexpected source read'); }, { reuseMedia: true }), /receipt changed/);
});
test('unchanged directories reuse original bytes across multiple generations, changed/deleted directories do not', async () => {
  const f = fixture(), old = [file('icons/a.webp'), file('icons/b.webp'), file('deleted/old.webp')];
  await f.publish(image, a, old, false);
  f.writes.length = 0; f.reads.length = 0;
  const next = [old[0], old[1], file('new/c.webp')];
  const plan = await f.publish(image, b, next);
  assert.deepEqual(f.reads, ['new/c.webp']);
  assert.ok(!f.writes.some(key => key.includes('/icons/')));
  const native = plan.media[0].native;
  const maps = { [image]: { [b]: native } };
  assert.equal(mediaRevision(maps, image, b, 'icons/a.webp'), a);
  assert.equal(mediaRevision(maps, image, b, 'deleted/old.webp'), b, 'removed directory never exposes old files');
  assert.ok(f.objects.has(`arkpedia/${image}/${a}/deleted/old.webp`), 'historical URL retained');
  f.writes.length = 0; f.reads.length = 0;
  await f.publish(image, c, [...next, file('other/d.webp')]);
  assert.deepEqual(f.reads, ['other/d.webp'], 'mapped receipts can be reused without alias chains');
});
test('one changed animation child recopies its complete bundle including relative resources', async () => {
  const f = fixture(), root = `models/character/${'d'.repeat(12)}`;
  const old = [file(`${root}/model.json`), file(`${root}/textures/0.png`), file(`${root}/entrance/entry.skel`)];
  await f.publish(art, a, old, false); f.reads.length = 0;
  const next = [old[0], file(`${root}/textures/0.png`, 'new pixels'), old[2]];
  const plan = await f.publish(art, b, next);
  assert.equal(f.reads.length, 3);
  for (const item of next) assert.equal(mediaRevision({ [art]: { [b]: plan.media[0].native } }, art, b, item.path), b);
  assert.equal(mediaGroup(chibi, `models/operator/name/front/${a}/texture.png`), `models/operator/name/front/${a}`);
});
test('missing physical reuse files and changed readiness checksums fail before writes', async () => {
  for (const damage of ['missing', 'receipt']) {
    const f = fixture(), files = [file('icons/a.webp'), file('icons/b.webp')];
    await f.publish(image, a, files, false); f.writes.length = 0;
    if (damage === 'missing') f.objects.delete(`arkpedia/${image}/${a}/icons/b.webp`);
    else f.store.get = async () => Buffer.from('{}');
    await assert.rejects(f.publish(image, b, files), /Incomplete|receipt changed/);
    assert.deepEqual(f.writes, []);
  }
});
test('manifest asset pins are dependencies and mapped data readiness follows media readiness', async () => {
  const f = fixture(), files = [file('icons/a.webp')];
  await f.publish(image, a, files, false); f.writes.length = 0;
  const json = file('release/manifest.json', JSON.stringify({ assets: { [image]: b } }));
  const plan = await planUnifiedAssets([{ repository: 'arkpedia-data', revision: c }], f.store, async repository => ({
    files: repository === 'arkpedia-data' ? [json] : files, read: async value => value.body,
  }), { reuseMedia: true });
  await assert.rejects(publishUnifiedAssets(plan, f.store, { maxNewBytes: 0, maxTotalBytes: 2_000_000 }), /budget/);
  assert.deepEqual(f.writes, []);
  await publishUnifiedAssets(plan, f.store, { maxNewBytes: 1_000_000, maxTotalBytes: 2_000_000, log: () => {} });
  const key = `github-v1/ready/arkpedia-data/${c}.json`;
  const ready = JSON.parse(f.objects.get(key));
  assert.equal(ready.media[image][b].baseRevision, a);
  assert.ok(f.writes.indexOf(`__ready/${image}/${b}`) < f.writes.indexOf(key));
  assert.ok(f.objects.get(`github-v1/objects/${json.sha}`).equals(json.body), 'Git JSON remains unchanged');
});
test('delivery validation bounds payload and rejects private paths, mutable revisions and invalid groups', () => {
  for (const maps of [
    { private: { [a]: { version: 1, baseRevision: b, overrides: {} } } },
    { [image]: { main: { version: 1, baseRevision: b, overrides: {} } } },
    { [image]: { [a]: { version: 1, baseRevision: b, overrides: { '../private': a } } } },
    { [chibi]: { [a]: { version: 1, baseRevision: b, overrides: { [`models/character/${c}/textures`]: a } } } },
  ]) assert.throws(() => validateMediaDelivery(maps), /Invalid/);
  const maps = { [image]: { [a]: { version: 1, baseRevision: b, overrides: { 'art #1': c } } } };
  assert.equal(mediaRevision(validateMediaDelivery(maps), image, a, 'art%20%231/Name%20%23.png?v=3'), c);
  assert.equal(mediaRevision(maps, image, a, 'art #1/Name #.png', true), c);
  assert.equal(mediaRevision({}, image, a, 'icons/file.webp'), a);
});
test('interrupted mapped publication resumes verified new files and preserves its reuse map', async () => {
  const f = fixture(), old = [file('icons/a.webp')], next = [...old, file('new/a.webp'), file('new/b.webp')];
  await f.publish(image, a, old, false); f.writes.length = 0;
  const sources = async () => ({ files: next, read: async value => value.body });
  const pins = [{ repository: image, revision: b }];
  const plan = await planUnifiedAssets(pins, f.store, sources, { reuseMedia: true });
  const failed = { ...f.store, put: async (key, ...args) => { if (key.endsWith('/new/b.webp')) throw Error('interrupted'); await f.store.put(key, ...args); } };
  await assert.rejects(publishUnifiedAssets(plan, failed, { maxNewBytes: 1_000_000, maxTotalBytes: 2_000_000, log: () => {} }), /interrupted/);
  assert.ok(!f.objects.has(`__ready/${image}/${b}`)); f.writes.length = 0;
  const resumed = await planUnifiedAssets(pins, f.store, sources, { reuseMedia: true });
  assert.deepEqual(resumed.media[0].native, plan.media[0].native);
  await publishUnifiedAssets(resumed, f.store, { maxNewBytes: 1_000_000, maxTotalBytes: 2_000_000, log: () => {} });
  assert.deepEqual(f.writes, [`arkpedia/${image}/${b}/new/b.webp`, `__ready/${image}/${b}`]);
});

// Single files: a picture big enough that its folder is worth a map entry.
const MB = 1_000_000;
const picture = (path, seed = path) => file(path, seed.padEnd(MB, '.'));
const folder = (name, count, from = 0) => Array.from({ length: count }, (_, i) => picture(`${name}/${String(i + from).padStart(3, '0')}.webp`));
const skin = 'arkpedia-skin-assets';
const nativeOf = (f, repository, revision) => JSON.parse(f.objects.get(`__ready/${repository}/${revision}`)).native;
/** Every file of a published revision, read back through its map, is that file; `gone` answers nothing. */
function assertServed(f, repository, revision, files, gone = []) {
  const maps = { [repository]: { [revision]: nativeOf(f, repository, revision) } };
  const at = path => `arkpedia/${repository}/${mediaRevision(validateMediaDelivery(maps), repository, revision, path.split('/').map(encodeURIComponent).join('/'))}/${path}`;
  for (const item of files) assert.ok(f.objects.get(at(item.path))?.equals(item.body), `${item.path} is served from where its bytes are`);
  for (const path of gone) assert.ok(!f.objects.has(at(path)), `${path} was deleted and must not be served`);
}
test('a new, a changed and a deleted picture in a large folder upload only the new bytes', async () => {
  const f = fixture(), old = [...folder('originals/six-star-skins', 20), file('asset-manifest.json', 'one')];
  await f.publish(skin, a, old, false);
  f.writes.length = 0; f.reads.length = 0;
  const changed = picture('originals/six-star-skins/001.webp', 'redrawn');
  const added = picture("originals/six-star-skins/Ray - Summer Flowers' #1 (EN), 100%.webp");
  const next = [old[0], changed, ...old.slice(3, 20), added, file('asset-manifest.json', 'two')];
  const plan = await f.publish(skin, b, next, true, true);
  assert.deepEqual([...f.reads].sort(), [changed.path, added.path, 'asset-manifest.json'].sort());
  assert.deepEqual(f.writes.filter(key => key.startsWith('arkpedia/')).length, 3);
  assert.ok(plan.summary.newBytes < 2 * MB + 10_000, `${plan.summary.newBytes} bytes planned`);
  assert.equal(nativeOf(f, skin, b).version, 2);
  assertServed(f, skin, b, next, ['originals/six-star-skins/002.webp']);
  assert.ok(f.objects.has(`arkpedia/${skin}/${a}/originals/six-star-skins/002.webp`), 'historical URL retained');
  // Next release: the folder is the same as b's, whose files sit in two places. Nothing moves.
  f.writes.length = 0; f.reads.length = 0;
  const later = [...next, file('sources/new.json')];
  await f.publish(skin, c, later, true, true);
  assert.deepEqual(f.reads, ['sources/new.json']);
  assertServed(f, skin, c, later, ['originals/six-star-skins/002.webp']);
  // And one more picture on top: addresses stay flat, never through b or c.
  const d = 'd'.repeat(40), last = [...later, picture('originals/six-star-skins/900.webp')];
  f.reads.length = 0;
  await f.publish(skin, d, last, true, true);
  assert.deepEqual(f.reads, ['originals/six-star-skins/900.webp']);
  assertServed(f, skin, d, last, ['originals/six-star-skins/002.webp']);
});
test('without the flag a changed folder is stored whole and no version 2 map is written', async () => {
  const f = fixture(), old = folder('originals/six-star-skins', 5);
  await f.publish(skin, a, old, false);
  const next = [...old, picture('originals/six-star-skins/new.webp')];
  await f.publish(skin, b, next, true, true);
  assert.equal(nativeOf(f, skin, b).version, 2);
  f.reads.length = 0;
  await f.publish(skin, c, next);
  assert.equal(nativeOf(f, skin, c).version, 1);
  assert.equal(f.reads.length, 6, 'a folder only a version 2 map can describe is stored again');
  assertServed(f, skin, c, next);
});
test('equal size is not identity: every kept picture is proven by its stored Git hash or original bytes', async () => {
  const f = fixture(), old = folder('icons', 4);
  await f.publish(image, a, old, false);
  const sameSize = picture('icons/001.webp', 'same length, other picture');
  assert.equal(sameSize.bytes, old[1].bytes);
  // An upload from before Git hashes were recorded, and one whose headers are not ours.
  delete f.store.heads.get(`arkpedia/${image}/${a}/icons/002.webp`).Metadata['git-sha1'];
  f.store.heads.get(`arkpedia/${image}/${a}/icons/003.webp`).CacheControl = 'no-store';
  f.reads.length = 0;
  const next = [old[0], sameSize, old[2], old[3]];
  await f.publish(image, b, next, true, true);
  assertServed(f, image, b, next);
  const own = [...f.objects.keys()].filter(key => key.startsWith(`arkpedia/${image}/${b}/`)).map(key => key.slice(-8));
  assert.deepEqual(own.sort(), ['001.webp', '003.webp']);
});
test('model bundles and voice packs are still stored whole', async () => {
  for (const [repository, root] of [[art, `models/character/${'d'.repeat(12)}`], [chibi, `models/operator/name/front/${a}`], ['arkpedia-voice-japanese', 'current/char_002_amiya']]) {
    const f = fixture(), extension = repository.includes('voice') ? 'mp3' : 'png';
    const old = folder(root, 3).map(item => ({ ...item, path: item.path.replace('webp', extension) }));
    await f.publish(repository, a, old, false);
    f.reads.length = 0;
    await f.publish(repository, b, [...old, { ...picture('x'), path: `${root}/new.${extension}` }], true, true);
    assert.equal(f.reads.length, 4, repository);
    assert.equal(nativeOf(f, repository, b).version, 1);
  }
});
test('the map stays small: past its limit, the folders that save least are stored whole again', async () => {
  const f = fixture();
  let files = [...folder('originals', 30), ...folder('variants', 3)], previous = a;
  await f.publish(skin, a, files, false);
  let recopied = 0;
  for (let i = 1; i <= 12; i++) {
    const revision = i.toString(16).padStart(40, '0');
    const name = `${String(i).padStart(3, '0')} ${'long outfit name '.repeat(8)}`;
    // Each release adds ten small files to each folder, as an outfit's renditions do.
    files = [...files, ...['originals', 'variants'].flatMap(dir => Array.from({ length: 10 }, (_, n) => file(`${dir}/${name}${n}.webp`)))];
    f.reads.length = 0;
    await f.publish(skin, revision, files, true, true);
    const native = nativeOf(f, skin, revision);
    assert.ok(JSON.stringify(native.files ?? {}).length <= MAX_FILE_MAP_BYTES, 'file entries stay within their limit');
    if (f.reads.length > 20) recopied++;
    assertServed(f, skin, revision, files);
    previous = revision;
  }
  assert.ok(previous !== a && recopied > 0 && recopied < 12, `${recopied} of 12 releases stored a folder again`);
});
test('an interrupted single-file publication resumes with the same map', async () => {
  const f = fixture(), old = folder('icons', 4), next = [...old, picture('icons/new.webp'), picture('icons/newer.webp')];
  await f.publish(image, a, old, false);
  const sources = async () => ({ files: next, read: async value => value.body }), pins = [{ repository: image, revision: b }];
  const plan = await planUnifiedAssets(pins, f.store, sources, { reuseMedia: true, reuseFiles: true });
  const budget = { maxNewBytes: 10 * MB, maxTotalBytes: 100 * MB, log: () => {} };
  const failing = { ...f.store, put: async (key, ...args) => { if (key.endsWith('/newer.webp')) throw Error('interrupted'); await f.store.put(key, ...args); } };
  await assert.rejects(publishUnifiedAssets(plan, failing, budget), /interrupted/);
  f.writes.length = 0;
  const resumed = await planUnifiedAssets(pins, f.store, sources, { reuseMedia: true, reuseFiles: true });
  assert.deepEqual(resumed.media[0].native, plan.media[0].native);
  await publishUnifiedAssets(resumed, f.store, budget);
  assert.deepEqual(f.writes, [`arkpedia/${image}/${b}/icons/newer.webp`, `__ready/${image}/${b}`]);
  assertServed(f, image, b, next);
});
test('version 2 maps are refused for other repositories, duplicate files and names that are paths', () => {
  const map = files => ({ version: 2, baseRevision: a, overrides: {}, files });
  assert.ok(validateMediaDelivery({ [image]: { [b]: map({ [b]: { icons: ['a.webp'], '': ['asset-manifest.json'] } }) } }));
  for (const maps of [
    { [chibi]: { [b]: map({ [b]: { icons: ['a.webp'] } }) } },
    { [image]: { [b]: map(undefined) } },
    { [image]: { [b]: { ...map({}), version: 1 } } },
    { [image]: { [b]: map({ main: { icons: ['a.webp'] } }) } },
    { [image]: { [b]: map({ [b]: { '../icons': ['a.webp'] } }) } },
    { [image]: { [b]: map({ [b]: { icons: ['../a.webp'] } }) } },
    { [image]: { [b]: map({ [b]: { icons: [] } }) } },
    { [image]: { [b]: map({ [a]: { icons: ['a.webp'] }, [b]: { icons: ['a.webp'] } }) } },
  ]) assert.throws(() => validateMediaDelivery(maps), /Invalid/);
});
