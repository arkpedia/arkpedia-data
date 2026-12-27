import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { importOfficialArt } from '../imports/import-official-art.mjs';
import { officialArtPath } from '../lib/official-art.mjs';
import { fingerprint } from '../sync/sync-global-social-news.mjs';
import { stageSelection } from '../content/run-stage.mjs';

const art = 'https://webusstatic.yo-star.com/example.JPG';
const photo = 'https://pbs.twimg.com/media/Ab-c_5.jpg?name=orig';
const board = 'https://ark-kr-static-online-1300509597.yo-star.com/abc.jpg?imageMogr2/cut/300x80';
const published = 'regional-board-art/kr/image.webp';
const source = 'https://www.arknights.global/news/4980';
const mode = { title: 'Example', source, panels: [{ image: photo }, { image: art }] };
const global = { startAt: '2026-11-01T13:00:00Z' };

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'official-art-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = name => path.join(root, 'data', name + '.json');
  const read = name => JSON.parse(fs.readFileSync(file(name)));
  const write = (name, data) => {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true });
    fs.writeFileSync(file(name), JSON.stringify(data));
  };
  write('event-rewards', { events: { Example: { groups: [
    { kind: 'news', source, postArt: art, art: [{ url: art, at: 1 }] }, { kind: 'board', image: board },
  ] } } });
  write('community-web-events', [{ image: art, url: source }, { image: 'https://evil.example/image.png' }]);
  write('mode-details', { modes: { Example: mode } });
  write('events/events_2026', [{ name: 'Example', global }]);
  write('global-social-news', { launches: [{ name: 'Example', startAt: global.startAt, fingerprint: fingerprint(mode, global) }] });
  write('regional-schedules', { servers: { kr: { events: { Example: { art: { url: board, path: published } } } } } });
  const files = [published, 'content-art/mode-guides/Ab-c_5.jpg', 'content-art/mode-guides/Ab-c_5-thumb.webp'];
  write('assets/external-asset-index', { files });
  return { root, files, read, write };
}

test('official-art runs on partial refreshes of its producers and checks both the host and the crop', () => {
  for (const name of ['event-rewards', 'global-social-news', 'community-web-events']) assert.ok(stageSelection(process.cwd(), name).has('official-art'));
  assert.notEqual(officialArtPath(board), officialArtPath(board.split('?')[0]));
  for (const url of ['https://pbs.twimg.com/profile/other.jpg', 'https://webusstatic.yo-star.com.example/x',
    'http://webusstatic.yo-star.com/x.jpg', 'https://guest@webusstatic.yo-star.com/x.jpg']) assert.equal(officialArtPath(url), null);
});

test('failed and staged images stay out of display fields, then adopt without losing guide order or ownership', async t => {
  const { root, files, read, write } = fixture(t);
  const requests = [];
  await importOfficialArt({ root, fetchImage: async url => { requests.push(url); throw Error('offline'); } });
  assert.deepEqual(requests, [art]);
  const groups = () => read('event-rewards').events.Example.groups;
  const current = () => read('mode-details').modes.Example;
  const launch = () => read('global-social-news').launches[0];
  assert.equal(groups()[0].postArt, undefined);
  assert.deepEqual(groups()[0].art, []);
  assert.equal(groups()[1].image, '/' + published);
  assert.equal(read('community-web-events')[0].image, undefined);
  assert.equal(read('community-web-events')[1].image, undefined);
  assert.deepEqual(current().panels, [{ image: '/' + files[1] }]);
  assert.equal(launch().fingerprint, fingerprint(current(), global));
  const bytes = execFileSync('python3', ['-c', 'import sys; from PIL import Image; Image.new("RGB", (12, 8)).save(sys.stdout.buffer,"PNG")']);
  const staged = await importOfficialArt({ root, fetchImage: async () => bytes });
  const target = officialArtPath(art);
  assert.equal(staged[target].source, art);
  assert.equal(groups()[0].postArt, undefined);
  write('assets/external-asset-index', { files: [...files, target] });
  const restored = await importOfficialArt({ root, fetchImage: async source => requests.push(source) });
  assert.deepEqual(restored, {});
  assert.deepEqual(requests, [art]);
  assert.equal(groups()[0].source, source);
  assert.equal(groups()[0].postArt, '/' + target);
  assert.deepEqual(groups()[0].art, [{ url: '/' + target, at: 1 }]);
  assert.deepEqual(read('community-web-events')[0], { image: '/' + target, url: source });
  assert.deepEqual(current().panels, [{ image: '/' + files[1] }, { image: '/' + target }]);
  assert.equal(current().pendingPanels, undefined);
  assert.equal(launch().fingerprint, fingerprint(current(), global));
  assert.deepEqual(read('quarantine').entries, []);
});

test('stamping an editor’s revised guide cannot return it to automatic social ownership', async t => {
  const { root, files, read, write } = fixture(t);
  write('mode-details', { modes: { Example: { ...mode, title: 'Edited' } } });
  write('assets/external-asset-index', { files: [...files, officialArtPath(art)] });
  await importOfficialArt({ root });
  assert.notEqual(read('global-social-news').launches[0].fingerprint, fingerprint(read('mode-details').modes.Example, global));
});
