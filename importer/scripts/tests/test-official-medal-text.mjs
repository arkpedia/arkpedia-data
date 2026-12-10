import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { officialMedalText, syncOfficialMedalText } from '../sync/sync-official-medal-text.mjs';

const catalogue = {
  version: 1,
  medals: [{ id: 'medal_a', name: 'Global title' }],
  sets: [{ id: 'set_a', name: 'Global set' }],
  categories: [{ id: 'event', name: 'Global category' }, { id: 'other', name: 'Global only' }],
};
const table = {
  medalList: [
    { medalId: 'medal_a', medalName: '物資調達勲章', getMethod: ' 要件 ', description: '' },
    { medalId: 'newer_medal', medalName: 'Other client only' },
  ],
  medalTypeData: {
    empty: { medalGroupId: 'empty', medalName: 'Empty category', groupData: {} },
    event: { medalGroupId: 'event', medalName: 'イベント', groupData: [{ groupId: 'set_a', groupName: '勲章セット', groupDesc: '説明' }] },
  },
};
const expected = {
  medals: { medal_a: { name: '物資調達勲章', requirement: '要件' } },
  sets: { set_a: { name: '勲章セット', description: '説明' } },
  categories: { event: { name: 'イベント' } },
};

test('joins only Global IDs and omits empty fields and absent categories', () => {
  assert.deepEqual(officialMedalText(catalogue, table, 'ja'), expected);
  assert.throws(() => officialMedalText(catalogue, { ...table, medalList: [table.medalList[0], table.medalList[0]] }, 'ja'), /duplicate medalId/);
  assert.throws(() => officialMedalText(catalogue, { ...table, medalList: [table.medalList[1]] }, 'ja'), /only 0 of 1 medals/);
  assert.throws(() => officialMedalText(catalogue, { ...table, medalList: [{ ...table.medalList[0], getMethod: true }] }, 'ja'), /invalid.*getMethod/);
});

test('the nightly stage runs after official names and the Global medal catalogue', () => {
  const stages = fs.readFileSync('scripts/content/run-imports.sh', 'utf8');
  assert.match(stages, /stage official-medal-text --needs official-names,medal-catalogue -- node scripts\/sync\/sync-official-medal-text\.mjs/);
  assert.ok(stages.indexOf('stage medal-catalogue ') < stages.indexOf('stage official-medal-text '));
});

test('a missing client cannot replace the previous complete output', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'medal-text-'));
  try {
    fs.mkdirSync(path.join(root, 'public'));
    fs.mkdirSync(path.join(root, 'data'));
    fs.writeFileSync(path.join(root, 'public/medal-catalogue.json'), JSON.stringify(catalogue));
    const client = path.join(root, 'client.json');
    fs.writeFileSync(client, JSON.stringify(table));
    const tables = { ja: client, ko: client, 'zh-CN': client };
    assert.deepEqual(syncOfficialMedalText(root, tables), { ja: expected, ko: expected, 'zh-CN': expected });
    const out = path.join(root, 'data/official-medal-text.json');
    const first = fs.readFileSync(out, 'utf8');
    assert.throws(() => syncOfficialMedalText(root, { ...tables, 'zh-CN': path.join(root, 'missing.json') }), /ENOENT/);
    assert.equal(fs.readFileSync(out, 'utf8'), first);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
