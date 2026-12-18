import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMedalCatalogue, cnEventMedals, holdIncompleteSets } from '../build/build-medal-catalogue.mjs';

test('official catalogue preserves descriptions, grouping, trim variants, and published icons only', () => {
  const table = { medalList: [
    { medalId: 'medal_a', medalName: 'A', medalType: 'activityMedal', rarity: 'T1', getMethod: 'Clear the stage', description: 'Official description', advancedMedal: 'medal_a_trim' },
    { medalId: 'medal_a_trim', medalName: 'A trimmed', medalType: 'activityMedal', rarity: 'T1', originMedal: 'medal_a' },
  ], medalTypeData: { activity: { medalGroupId: 'activityMedal', medalName: 'Event Medal', sortId: 1, groupData: [{ groupId: 'group_a', groupName: 'A set', medalId: ['medal_a'], groupBackColor: '5b3100' }] } } };
  const result = buildMedalCatalogue(table, new Set(['profile-medals/medal_a.webp']));
  assert.equal(result.medals[0].icon, '/profile-medals/medal_a.webp');
  assert.equal(result.medals[1].icon, null);
  assert.equal(result.medals[0].advanced, 'medal_a_trim');
  assert.equal(result.medals[0].description, 'Official description');
  assert.equal(result.medals[0].requirement, 'Clear the stage');
  assert.deepEqual(result.sets[0].medals, ['medal_a']);
  assert.equal(result.sets[0].color, '#5b3100');
  assert.throws(() => buildMedalCatalogue({}, new Set()));
  assert.throws(() => buildMedalCatalogue({ ...table, medalList: [table.medalList[1]] }, new Set()), /unknown medal/);
});

const layout = id => ({ width: 10, height: 10, positions: [{ id, x: 1, y: 1 }] });
const set = (id, medal, extra = {}) => ({ id, name: id, description: '', type: 'activityMedal', medals: [medal], color: '#394b54', background: null, ...extra });
const catalogue = sets => ({ version: 1, medals: [{ id: 'medal_a' }, { id: 'medal_b' }, { id: 'medal_c' }], sets, categories: [] });

test('the separate CN preview keeps only event medals, their trims and client sets until Global catches up', () => {
  const global = catalogue([set('existing', 'medal_a')]);
  const base = { id: 'medal_activity_53side_10', type: 'activityMedal', advanced: 'medal_activity_53side_105' };
  const trim = { id: base.advanced, type: 'activityMedal', origin: base.id };
  const hidden = { id: 'medal_hidden_54side_01', type: 'hiddenMedal' };
  const group = set('new', base.id, { layout: layout(base.id), background: '/profile-medals/new-background.webp' });
  const cn = {
    medals: [{ id: 'medal_a', type: 'activityMedal' }, base, trim, hidden,
      { id: 'medal_hidden_tower_21', type: 'hiddenMedal' }, { id: 'medal_rogue_06', type: 'rogueMedal' }],
    sets: [set('existing', 'medal_a'), group, set('rogue', 'medal_rogue_06', { type: 'rogueMedal' })],
  };
  assert.deepEqual(cnEventMedals(global, cn), { medals: [base, trim, hidden], sets: [group] });
  assert.equal(global.medals.length, 3);
  assert.deepEqual(cnEventMedals({ ...global, medals: [...global.medals, base, trim] }, cn), { medals: [hidden], sets: [] });
});

test('a set without its published background or client positions is held, never published incomplete', () => {
  const complete = set('done', 'medal_a', { layout: layout('medal_a'), background: '/profile-medals/done-background.webp' });
  const fresh = set('fresh', 'medal_b', { layout: layout('medal_b') });
  const regressed = set('regressed', 'medal_c');
  const previous = { sets: [set('regressed', 'medal_c', { layout: layout('medal_c'), background: '/profile-medals/regressed-background.webp' })] };
  const { catalogue: result, held } = holdIncompleteSets(catalogue([complete, fresh, regressed]), previous);
  assert.deepEqual(result.sets.map(s => s.id), ['done', 'regressed']);
  assert.equal(result.sets[1].background, '/profile-medals/regressed-background.webp', 'a set complete before keeps that version');
  assert.equal(result.medals.length, 3, "a held set's medals stay in the catalogue");
  assert.deepEqual(held, [
    { key: 'medal-set:fresh', action: 'omitted-new', reason: 'the image sync has not published its set background' },
    { key: 'medal-set:regressed', action: 'kept-previous', reason: 'the image sync has not published its set background; the Global client has no medal positions for it' },
  ]);
  // A previous version naming a medal the table no longer has is not kept.
  const stale = { sets: [set('regressed', 'medal_gone', { layout: layout('medal_gone'), background: '/profile-medals/regressed-background.webp' })] };
  assert.deepEqual(holdIncompleteSets(catalogue([regressed]), stale).held.map(h => h.action), ['omitted-new']);
  assert.deepEqual(holdIncompleteSets(catalogue([complete]), null).held, []);
});

test('the stage command holds an incomplete set in data/quarantine.json and publishes the rest', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'medal-catalogue-'));
  try {
    const en = path.join(root, 'en-gamedata');
    fs.mkdirSync(path.join(en, 'en/gamedata/excel'), { recursive: true });
    fs.mkdirSync(path.join(root, 'data/assets'), { recursive: true });
    fs.mkdirSync(path.join(root, 'public'), { recursive: true });
    fs.writeFileSync(path.join(en, 'en/gamedata/excel/medal_table.json'), JSON.stringify({
      medalList: [{ medalId: 'medal_a', medalName: 'A', medalType: 'activityMedal' }, { medalId: 'medal_b', medalName: 'B', medalType: 'activityMedal' }],
      medalTypeData: { activity: { medalGroupId: 'activityMedal', medalName: 'Event Medal', sortId: 1, groupData: [
        { groupId: 'groupDone', groupName: 'Done', medalId: ['medal_a'] }, { groupId: 'groupNew', groupName: 'New', medalId: ['medal_b'] }] } } }));
    fs.writeFileSync(path.join(root, 'data/assets/external-asset-index.json'), JSON.stringify({ files: ['profile-medals/groupdone-background.webp'] }));
    fs.writeFileSync(path.join(root, 'data/medal-set-layouts.json'), JSON.stringify({ bundles: { 'ui/medal/[uc]groupframe.ab': { layouts: { groupDone: layout('medal_a'), groupNew: layout('medal_b') } } } }));
    fs.writeFileSync(path.join(root, 'data/quarantine.json'), `${JSON.stringify({ version: 1, entries: [] }, null, 2)}\n`);
    const script = fileURLToPath(new URL('../build/build-medal-catalogue.mjs', import.meta.url));
    execFileSync(process.execPath, [script], { cwd: root, env: { ...process.env, ARKPEDIA_EN: en, ARKPEDIA_NOW: '2026-12-11T05:00:00Z' } });
    const written = JSON.parse(fs.readFileSync(path.join(root, 'public/medal-catalogue.json'), 'utf8'));
    assert.deepEqual(written.sets.map(s => s.id), ['groupDone']);
    assert.ok(written.sets.every(s => s.layout && s.background));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'data/quarantine.json'), 'utf8')).entries, [
      { key: 'medal-set:groupNew', stage: 'medal-catalogue', reason: 'the image sync has not published its set background', action: 'omitted-new', firstSeen: '2026-12-11' }]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the nightly import builds the catalogue after the client positions it reads', () => {
  const imports = fs.readFileSync('scripts/content/run-imports.sh', 'utf8');
  assert.match(imports, /stage medal-layouts -- python3 scripts\/imports\/import-medal-layouts\.py/);
  assert.match(imports, /stage medal-catalogue -- node scripts\/build\/build-medal-catalogue\.mjs/);
  assert.ok(imports.indexOf('stage medal-layouts') < imports.indexOf('stage medal-catalogue'), 'the layouts are imported before the catalogue that carries them');
  assert.match(imports, /stage medal-layouts-cn -- python3 scripts\/imports\/import-medal-layouts\.py --cn/);
  assert.ok(imports.indexOf('stage medal-layouts-cn') < imports.indexOf('stage medal-catalogue'));
});
