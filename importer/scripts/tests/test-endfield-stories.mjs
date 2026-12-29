import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { storyMatches, syncStories } from '../sync/sync-endfield-stories.mjs';

const event = { id: '2-1-new-day', group: 'event', kind: 'Narrative Event', name: 'New Day' };
const operator = { id: 'chr_0100_example' };
const medal = { achieveId: 'achv_quest_example', groupId: 'achv_group_quest_side', name: { id: '-5189899475146224650' } };
const tables = { AchievementTable: { achv_quest_example: medal }, I18nTextTable_EN: { [medal.name.id]: '"New Day"' } };

test('identity needs an exact side mission medal, one roster match and one named narrative event', () => {
  const match = (entries, operators = [operator], data = tables) => storyMatches(operators, entries, data);
  assert.deepEqual(match([event]), [{ operatorId: operator.id, event }]);
  assert.deepEqual(match([{ ...event, name: 'New Days' }]), []);
  assert.deepEqual(match([{ ...event, kind: 'Operator Trial Event' }]), []);
  assert.deepEqual(match([event, { ...event, id: 'rerun' }]), []);
  assert.deepEqual(match([event], [{ id: 'chr_0200_other' }]), []);
  assert.deepEqual(match([event], [operator, { id: 'chr_0200_example' }]), []);
  assert.deepEqual(match([event], [operator], { ...tables, I18nTextTable_EN: {} }), []);
  assert.deepEqual(match([event], [operator], { ...tables, AchievementTable: {
    achv_quest_example: { ...medal, groupId: 'achv_group_quest_main' },
  } }), []);
});

test('later art unlocks a story, a better strip replacement updates dimensions and repeat imports preserve history', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'endfield-stories-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'data/assets'), { recursive: true });
  const write = (file, value) => fs.writeFileSync(path.join(root, 'data', file + '.json'), JSON.stringify(value));
  const read = file => JSON.parse(fs.readFileSync(path.join(root, 'data', file + '.json')));
  const guide = {
    operatorStories: [{ operatorId: 'chr_0006_wolfgd', eventId: '1-0-lone-wolf' }],
    videos: [{ version: '2.0' }],
    previews: [{ version: '2.0', trailerId: 'NC2nKEKIUHE' }],
    skins: [{ id: 'perlica-2-0', operatorId: 'chr_0004_pelica', version: '2.0' }],
  };
  write('endfield-patches', guide);
  write('endfield-tier-list', { operators: [operator] });
  write('endfield-events', { versions: [{ version: '2.1', entries: [event] }] });
  write('assets/revisions', { 'arkpedia-image-assets': 'b'.repeat(40) });
  const key = 'endfield/events/new-day.webp';
  const manifest = { files: {} }, sources = {};
  const fetcher = async url => {
    if (url.includes('/' + 'a'.repeat(40) + '/TableCfg/')) {
      if (url.endsWith('AchievementTable.json')) return new Response(JSON.stringify(tables.AchievementTable).replace('"' + medal.name.id + '"', medal.name.id));
      assert.ok(url.endsWith('I18nTextTable_EN.json'));
      return Response.json(tables.I18nTextTable_EN);
    }
    assert.ok(url.includes('/' + 'b'.repeat(40) + '/'));
    return Response.json(url.endsWith('asset-manifest.json') ? manifest : sources);
  };
  const sync = dryRun => syncStories({ root, fetcher, dryRun, env: { ARKPEDIA_PIN_RMXLINUX_ENDFIELDDATA: 'a'.repeat(40) } });
  assert.deepEqual((await sync()).waiting, [event.id]);
  manifest.files[key] = { width: 1200, height: 218, bytes: 100 };
  sources[key] = { title: 'File:Someone Else narrative event big.png' };
  assert.deepEqual((await sync()).waiting, [event.id]);
  sources[key].title = 'File:New Day narrative event.png';
  assert.deepEqual((await sync(true)).added, [operator.id]);
  assert.deepEqual(read('endfield-patches'), guide);
  assert.deepEqual((await sync()).added, [operator.id]);
  const entry = () => read('endfield-events').versions[0].entries[0];
  assert.equal(entry().cover, '/' + key);
  assert.equal(entry().coverHeight, 218);
  sources[key].title = 'File:New Day narrative event big.png';
  manifest.files[key].height = 675;
  assert.deepEqual((await sync()).covers, [event.id]);
  assert.equal(entry().coverHeight, 675);
  assert.deepEqual(await sync(), { matched: 1, added: [], covers: [], waiting: [] });
  assert.deepEqual(read('endfield-patches'), { ...guide, operatorStories: [...guide.operatorStories, { operatorId: operator.id, eventId: event.id }] });
});
