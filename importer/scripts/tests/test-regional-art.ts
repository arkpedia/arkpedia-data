import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error JavaScript importer is also run directly by the refresh job.
import { keepMirroredArt } from '../sync/sync-regional-schedules.mjs';
// @ts-expect-error JavaScript importer is also run directly by the refresh job.
import { artPath, stampRegionalArt, stampRegionalArtFiles, INDEX, SCHEDULES } from '../sync/stamp-regional-art.mjs';

/* JP's and KR's own key art: an address and hash from the board (regional-board.mjs), copied into
   arkpedia-image-assets (scripts/sync_regional_board_art.py) and stamped with its path here. */
const SHA = { a: 'a'.repeat(40), b: 'b'.repeat(40), c: 'c'.repeat(40) };
const art = (sha1: string, extra: object = {}) => ({ url: `https://ark-jp-static-online.yo-star.com/announce/images/${sha1.slice(0, 8)}.png`, sha1, ...extra });

test('a copied picture is stamped with its path, once the asset index has it', () => {
  const schedules = { servers: {
    en: { events: { E: { art: art(SHA.a) } } },
    jp: { events: { E: { art: art(SHA.a) }, Waiting: { art: art(SHA.b) }, Plain: {} }, banners: { B: { art: art(SHA.c, { path: 'kept' }) } } },
    kr: { events: {}, banners: { B: { art: art(SHA.a) } } },
  } };
  const stamped = stampRegionalArt(schedules, [artPath('jp', SHA.a), artPath('kr', SHA.a), artPath('jp', SHA.c)]);
  assert.equal(stamped, 2);
  assert.equal(schedules.servers.jp.events.E.art.path, `regional-board-art/jp/${SHA.a}.webp`);
  assert.equal(schedules.servers.kr.banners.B.art.path, `regional-board-art/kr/${SHA.a}.webp`, 'each server its own copy');
  assert.equal((schedules.servers.jp.events.Waiting.art as { path?: string }).path, undefined, 'not copied yet');
  assert.equal(schedules.servers.jp.banners.B.art.path, 'kept', 'a stamp is never redone');
  assert.equal((schedules.servers.en.events.E.art as { path?: string }).path, undefined, 'Global\'s art is not this');
});

test('the stamp writes the schedule only when it stamps, and needs the index\'s file list', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'regional-art-'));
  try {
    fs.mkdirSync(path.join(root, 'data/assets'), { recursive: true });
    fs.writeFileSync(path.join(root, SCHEDULES), JSON.stringify({ version: 1, servers: { jp: { events: { E: { art: art(SHA.a) } }, banners: {} } } }));
    fs.writeFileSync(path.join(root, INDEX), JSON.stringify({ files: [] }));
    const before = fs.readFileSync(path.join(root, SCHEDULES), 'utf8');
    assert.equal(stampRegionalArtFiles(root), 0);
    assert.equal(fs.readFileSync(path.join(root, SCHEDULES), 'utf8'), before);
    fs.writeFileSync(path.join(root, INDEX), JSON.stringify({ files: [artPath('jp', SHA.a)] }));
    assert.equal(stampRegionalArtFiles(root), 1);
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, SCHEDULES), 'utf8')).servers.jp.events.E.art.path, artPath('jp', SHA.a));
    fs.writeFileSync(path.join(root, INDEX), JSON.stringify({ hashes: {} }));
    assert.throws(() => stampRegionalArtFiles(root), /no file list/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('copied art outlives the board, and the board can still replace it', () => {
  const previous = { events: {
    Gone: { art: art(SHA.a, { path: artPath('jp', SHA.a) }) },
    Same: { art: art(SHA.a, { path: artPath('jp', SHA.a) }) },
    Changed: { art: art(SHA.a, { path: artPath('jp', SHA.a) }) },
    Uncopied: { art: art(SHA.b) },
    Ended: { art: art(SHA.c, { path: artPath('jp', SHA.c) }) },
  }, banners: {} };
  const next = { events: { Gone: { startAt: 'x' }, Same: { art: art(SHA.a) }, Changed: { art: art(SHA.b) }, Uncopied: {} } as Record<string, { art?: object }>, banners: {} };
  keepMirroredArt(next, previous);
  assert.deepEqual(next.events.Gone.art, previous.events.Gone.art, 'the board no longer shows it: the copy stays');
  assert.deepEqual(next.events.Same.art, previous.events.Same.art, 'the same picture keeps its stamp');
  assert.deepEqual(next.events.Changed.art, art(SHA.b), 'another picture replaces it, to be copied and stamped');
  assert.equal(next.events.Uncopied.art, undefined, 'art never copied is not kept');
  assert.equal(next.events.Ended, undefined, 'no window, nothing to keep');
  keepMirroredArt(next, undefined);
});
