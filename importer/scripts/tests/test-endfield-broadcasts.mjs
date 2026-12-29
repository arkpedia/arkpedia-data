import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { broadcastChanges, CATALOGUE, FILE, syncEndfieldBroadcasts } from '../sync/sync-endfield-broadcasts.mjs';

const stream = {
  id: 'youtube:-VuvS4nX5qs', url: 'https://www.youtube.com/watch?v=-VuvS4nX5qs',
  source: 'endfield-global', game: 'endfield', region: 'global', status: 'upcoming',
  title: 'Arknights: Endfield Anniversary Celebration & Version 2.0 Preview Special Program',
  startsAt: '2026-12-29T11:30:00.000Z', groupKey: 'endfield:global:version:2.0',
};
const catalogue = { patches: [{ version: '1.6', title: 'Sanctuary of Ink' }] };
const changes = (...rows) => broadcastChanges(rows, {}, catalogue);

test('a named program can match a full catalogue title, but split reveals and ambiguous versions cannot', () => {
  const named = { ...stream, title: 'Arknights: Endfield "Sanctuary of Ink" Special Program', groupKey: 'endfield:global:unique:youtube:abc' };
  assert.equal(changes(named)[0].version, '1.6');
  for (const title of ['New Version & 2.0 Reveal Special Program', 'Version 2.0 and V2.1 Preview',
    'Version 2.0 Sanctuary of Ink Preview', 'Version 2.0 Preview Trailer', 'Sanctuary of Inkwells Preview', 'Version 2.0 Radio']) {
    assert.deepEqual(changes({ ...stream, title }), []);
  }
  assert.deepEqual(changes(stream, named), []);
  assert.deepEqual(changes(stream, { ...stream, id: 'youtube:abcdefghijk', url: 'https://www.youtube.com/watch?v=abcdefghijk' }), []);
  for (const invalid of [{ source: 'arknights-global' }, { region: 'jp' }, { game: 'arknights' },
    { startsAt: 'invalid' }, { url: 'https://example.com' }, { id: 'youtube:invalid' }]) {
    assert.deepEqual(changes({ ...stream, ...invalid }), []);
  }
});

test('the checker archives a new numbered stream before any catalogue record, retains replay and respects editorial changes', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkpedia-streams-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, FILE), read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(path.join(root, CATALOGUE), JSON.stringify(catalogue));
  const original = {
    versions: [{ version: '1.6' }],
    previews: [{ version: '2.0', trailerId: 'NC2nKEKIUHE' }],
    skins: [{ id: 'perlica-2-0', operatorId: 'chr_0004_pelica', version: '2.0' }],
  };
  fs.writeFileSync(file, JSON.stringify(original));
  const sync = (broadcasts, dryRun = false) => syncEndfieldBroadcasts({ root, dryRun,
    fetcher: async () => ({ ok: true, json: async () => ({ degraded: true, broadcasts }) }) });
  const [video] = await sync([stream], true);
  assert.deepEqual(read(), original);
  assert.deepEqual(video, { version: '2.0', youtubeId: '-VuvS4nX5qs', kind: 'livestream', startsAt: stream.startsAt });
  await sync([stream]);
  assert.deepEqual(await sync([stream]), []);
  const startsAt = '2026-12-30T12:00:00.000Z';
  await sync([{ ...stream, startsAt }]);
  await sync([{ ...stream, startsAt, status: 'ended' }]);
  await sync([]);
  await assert.rejects(sync(null));
  await assert.rejects(syncEndfieldBroadcasts({ root, fetcher: async () => ({ ok: false, status: 503 }) }));
  assert.deepEqual(read(), { ...original, videos: [{ ...video, startsAt }] });
  for (const edited of [{ ...video, startsAt, youtubeId: 'abcdefghijk' }, { ...video, startsAt, kind: 'preview' },
    { ...video, startsAt: undefined }, { ...video, version: '1.7' }]) {
    assert.deepEqual(broadcastChanges([stream], { videos: [edited] }, catalogue), []);
  }
});
