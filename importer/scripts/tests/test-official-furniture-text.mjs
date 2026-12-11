import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { furnitureCatalogue, officialFurnitureText, syncOfficialFurnitureText } from '../sync/sync-official-furniture-text.mjs';

const rewards = { events: { 'Fixture event': { groups: [
  { kind: 'furniture-set', themeId: 'furni_set_a', description: 'A room.', pieces: [
    { id: 'furni_a_rack', name: 'Rack', obtain: 'Event Reward' },
    { id: 'furni_a_lamp', name: 'Lamp', obtain: 'Site wording' },
    { id: 'furni_a_cn', name: 'CN only', obtain: '活动获得' },
  ] },
  { kind: 'furniture-set', themeId: 'furni_set_global', description: 'Global only.', pieces: [] },
  { kind: 'furniture-set', themeId: 'furni_set_b', description: 'Site wording.', pieces: [] },
  { kind: 'furniture-set', themeId: 'furni_set_c', pieces: [] },
  { items: [{ kind: 'furniture', id: 'furni_a_rack', name: 'Rack' }] },
] } } };
const english = { customData: {
  themes: { furni_set_a: { name: 'Room', desc: 'A room.' }, furni_set_global: { name: 'Global', desc: 'Global only.' }, furni_set_b: { name: 'B', desc: 'Client wording.' }, furni_set_c: { name: 'C', desc: 'C.' } },
  furnitures: { furni_a_rack: { name: 'Rack', obtainApproach: 'Event Reward' }, furni_a_lamp: { name: 'Lamp', obtainApproach: 'Event Reward' } },
} };
const japanese = { customData: {
  themes: { furni_set_a: { name: '部屋', desc: '部屋だ。' }, furni_set_b: { name: 'B部屋', desc: 'B。' }, furni_set_c: { name: 'C部屋', desc: 'C。' } },
  furnitures: { furni_a_rack: { name: 'ラック', obtainApproach: 'イベント報酬' }, furni_a_lamp: { name: 'ランプ', obtainApproach: 'イベント報酬' }, furni_a_cn: { name: 'CNのみ', obtainApproach: '入手' } },
} };

test('joins themes and pieces by id, keeping a line only where the EN client prints the record\'s English', () => {
  const catalogue = furnitureCatalogue(rewards);
  assert.deepEqual([...catalogue.themes.keys()], ['furni_set_a', 'furni_set_global', 'furni_set_b', 'furni_set_c']);
  assert.equal(catalogue.pieces.get('furni_a_rack'), 'Event Reward', 'a reward list item does not blank the set\'s line');
  const loose = officialFurnitureText(catalogue, english, japanese, 'ja');
  assert.deepEqual(loose, {
    themes: { furni_set_a: { name: '部屋', description: '部屋だ。' }, furni_set_b: { name: 'B部屋' }, furni_set_c: { name: 'C部屋' } },
    furniture: { furni_a_cn: { name: 'CNのみ' }, furni_a_lamp: { name: 'ランプ' }, furni_a_rack: { name: 'ラック', obtain: 'イベント報酬' } },
  });
});

test('a table that names too few of the site\'s themes, or is not building_data, fails', () => {
  const catalogue = furnitureCatalogue(rewards);
  assert.throws(() => officialFurnitureText(catalogue, english, { customData: { themes: {}, furnitures: {} } }, 'ko'), /only 0 of 4 furniture themes/);
  assert.throws(() => officialFurnitureText(catalogue, english, {}, 'ko'), /no customData/);
});

test('the stage writes all three languages, or nothing', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'furniture-text-'));
  try {
    fs.mkdirSync(path.join(root, 'data'));
    fs.writeFileSync(path.join(root, 'data/event-rewards.json'), JSON.stringify(rewards));
    const file = name => { const at = path.join(root, `${name}.json`); fs.writeFileSync(at, JSON.stringify(name === 'en' ? english : japanese)); return at; };
    const tables = { en: file('en'), ja: file('ja'), ko: file('ko'), 'zh-CN': file('zh') };
    syncOfficialFurnitureText(root, tables);
    const written = JSON.parse(fs.readFileSync(path.join(root, 'data/official-furniture-text.json'), 'utf8'));
    assert.deepEqual(Object.keys(written.text), ['ja', 'ko', 'zh-CN']);
    const before = fs.readFileSync(path.join(root, 'data/official-furniture-text.json'), 'utf8');
    assert.throws(() => syncOfficialFurnitureText(root, { ...tables, ko: path.join(root, 'missing.json') }), /ENOENT/);
    assert.equal(fs.readFileSync(path.join(root, 'data/official-furniture-text.json'), 'utf8'), before, 'yesterday\'s file stays');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('the nightly stage runs after official names, whose JP and KR checkout it reuses', () => {
  const run = fs.readFileSync('scripts/content/run-imports.sh', 'utf8');
  assert.match(run, /^stage official-furniture-text --needs upstream-cn,upstream-en,official-names -- node scripts\/sync\/sync-official-furniture-text\.mjs$/m);
  assert.ok(run.indexOf('stage official-furniture-text ') > run.indexOf('stage official-names '));
  assert.ok(JSON.parse(fs.readFileSync('config/import-stages.json', 'utf8')).stages.includes('official-furniture-text'));
});
