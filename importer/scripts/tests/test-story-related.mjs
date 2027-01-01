import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { buildRelated, furnitureIndex, furnitureText, storyOwners } from '../imports/story-related.mjs';

const source = fs.readFileSync(new URL('../../story-related.json', import.meta.url), 'utf8');
const data = JSON.parse(source);
const { entries } = JSON.parse(fs.readFileSync(new URL('../../../source/data/story-reader-library.json', import.meta.url)));

test('the package covers all operator records, modules and exact review event titles', () => {
  const operators = entries.filter(({ category }) => category === 'module' || category === 'record');
  assert.deepEqual(Object.keys(data.operators), operators.map(row => row.id));
  assert.equal(operators.length, 869);
  assert.equal(data.operators.uniequip_002_amiya2, 'char_1001_amiya2');
  assert.equal(data.operators.uniequip_002_amiya3, 'char_1037_amiya3');
  assert.equal(data.operators.story_ash_set_1, 'char_456_ash');
  assert.equal(Object.keys(data.events).length, 73);
  assert.equal(data.events.limbus_pilgrimage, undefined);
});

test('furniture uses stable identities and explicitly marks regional gaps', () => {
  assert.equal(data.themes.length, 133);
  assert.equal(data.pieces.length, 2730);
  assert.equal(data.pieces.filter(([, theme]) => !theme).length, 359);
  const ids = new Set();
  for (const [id, ...fields] of [...data.themes, ...data.pieces]) {
    assert(!ids.has(id));
    ids.add(id);
    assert(fields.at(-1).trim() && fields.at(-2).trim());
  }
  for (const [lang, missing] of Object.entries({ jp: 0, kr: 0, cn: 2, tw: 27 })) {
    const text = data.languages[lang];
    assert.equal(text.length, ids.size);
    assert.equal(text.filter(row => row === null).length, missing);
    assert(text.every(row => row === null || row.length === 2 && row.every(s => s.trim())));
  }
  assert.equal(data.languages.jp[data.themes.length][0], '大型棚');
});

test('reject a repeated or unconfirmed class owner and mismatched record scripts', () => {
  const handbook = { handbookDict: {} };
  const equip = { charEquip: { guard: ['a'] }, equipDict: { a: { uniEquipId: 'a', charId: 'caster' } } };
  const module = () => storyOwners([{ id: 'a', category: 'module' }], {}, handbook, equip, { infos: {} });
  assert.throws(module, /Unconfirmed module owner/);
  equip.charEquip.caster = ['a'];
  assert.throws(module, /Ambiguous/);
  const set = { storySetId: 'b', charId: 'ash', avgList: [{ storyId: '1', storyTxt: 'one' }] };
  handbook.handbookDict.ash = { handbookAvgList: [set] };
  const reviews = { b: { infoUnlockDatas: [{ storyId: '1', storyTxt: 'another' }] } };
  assert.throws(() => storyOwners([{ id: 'b', category: 'record' }], reviews, handbook, { charEquip: {} }, {}),
    /Mismatched record scripts/);
});

test('regional rows use IDs, preserve missing slots and reject wrong set membership', () => {
  const table = {
    themes: { w: { id: 'w', name: 'Warehouse', desc: 'Depot', furnitures: ['b', 'a'] } },
    furnitures: {
      a: { id: 'a', themeId: 'w', name: 'A', description: 'First' },
      b: { id: 'b', themeId: 'w', name: 'B', description: 'Next' },
    },
  };
  const index = furnitureIndex(table);
  assert.deepEqual(index.pieces.map(([id]) => id), ['b', 'a']);
  delete table.furnitures.b;
  assert.deepEqual(furnitureText(index, table), [['Warehouse', 'Depot'], null, ['A', 'First']]);
  table.furnitures.a.themeId = '';
  assert.throws(() => furnitureText(index, table), /Wrong regional/);
  assert.throws(() => furnitureIndex(table), /Wrong furniture/);
});

test('regenerate from the exact local source trees', { skip: !process.env.ARKPEDIA_EN }, () => {
  const actual = buildRelated(process.env.ARKPEDIA_EN, process.env.STORY_TEXT_OBJECTS);
  assert.equal(JSON.stringify(actual) + '\n', source);
});
