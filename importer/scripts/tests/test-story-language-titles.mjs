import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { reviewTitles } from '../imports/story-language-titles.mjs';

const root = new URL('../../../', import.meta.url);
const read = name => JSON.parse(fs.readFileSync(new URL(name + '.json', root)));
const data = read('importer/story-language-titles');
const { chapters } = read('source/data/story-reader-chapters');
for (const { id, sections } of read('importer/story-catalogue-supplement').entries) {
  for (const row of sections) {
    const slot = chapters[id].find(([i]) => i === row.index);
    assert.ok(slot && (!slot[2] || slot[2] === row.title));
    slot[2] = row.title;
  }
}

test('localized titles bind to exact client identities, including reordered and sparse chapters', () => {
  const row = (id, name) => ({ storyId:id, storyTxt:'path/' + id, storyGroup:'group', storyName:name });
  const en = { id:'group', infoUnlockDatas:[row('a','First'),row('b','Second')] };
  const other = { id:'group', infoUnlockDatas:[row('b','Two'),row('a','One')] };
  const slots = [[1,'','First',''],[7,'','Second',''],[9,'','Note 1','']];
  assert.deepEqual([...reviewTitles('group',slots,en,other)], [[1,'One'],[7,'Two']]);
  assert.deepEqual([...reviewTitles('group',slots,en,{ ...other, infoUnlockDatas:[row('b','Two')] })], [[7,'Two']]);
  const bad = rows => reviewTitles('group',slots,en,{ ...other, infoUnlockDatas:rows });
  assert.throws(() => bad([row('a','One'),row('a','Two')]), /duplicate/);
  assert.throws(() => bad([{ ...row('b','Two'), storyTxt:'path/a' }]), /identity/);
  assert.throws(() => bad([{ ...row('b','Two'), storyGroup:'other' }]), /identity/);
  const duplicate = { ...en, infoUnlockDatas:[row('a','First'),row('b','First')] };
  assert.throws(() => reviewTitles('group',slots,duplicate,other), /Ambiguous/);
  const pair = [[0,'','First',''],[3,'','First','']];
  assert.throws(() => reviewTitles('group',pair,duplicate,{ ...other, infoUnlockDatas:[row('a','One')] }), /Incomplete/);
});

test('all regional titles preserve the English address and label, without unrelated prose or generic guesses', () => {
  assert.equal(data.version,1);
  assert.equal(data.package, 'cd758bf6e2f24b61805c019f63c70f64c2940dc2');
  assert.equal(data.revision, '40b8daff438a09f3b560b807a8b1c69f16545fda');
  assert.deepEqual(Object.keys(data.editions), ['jp','kr','cn','tw']);
  for (const [language, edition] of Object.entries(data.editions)) {
    assert.equal(edition.language, language);
    assert.equal(edition.revision, data.revision);
    const { groups } = edition;
    assert.equal(Object.keys(groups).length, language === 'tw' ? 1010 : 1021);
    assert.equal(groups.limbus_pilgrimage, undefined);
    let total = 0;
    for (const [id, group] of Object.entries(groups)) {
      assert.deepEqual(Object.keys(group), ['title','sections']);
      assert.ok(Object.hasOwn(chapters,id) && group.title.trim());
      const seen = new Set();
      for (const row of group.sections) {
        assert.deepEqual(Object.keys(row), ['index','code','original','title']);
        assert.ok(!seen.has(row.index) && row.title.trim());
        seen.add(row.index);
        const slot = chapters[id].find(([part]) => part === row.index);
        assert.ok(slot && row.code === slot[1] && row.original === slot[2].trim(), id + '/' + row.index);
        total++;
      }
    }
    assert.equal(total, language === 'tw' ? 2813 : 2843);
    assert.equal(groups.main_10.sections.some(s => /^Note \d+$/.test(s.original)), false);
    assert.equal(groups.sandbox_2.sections.length, 0);
    assert.equal(groups.rogue_0.sections.length, 3);
    assert.equal(groups.rogue_1_month_team_2.sections.length, 3);
    assert.equal(groups.act13mini.sections.length, 6);
    assert.equal(groups.act21side.sections.filter(row => row.index >= 25).length, 108);
    assert.equal(groups.act29side.sections.filter(row => row.index >= 24).length, 35);
    assert.equal(groups.main_14.sections.find(row => row.index === 39).code, '14-22');
  }
});

test('Traditional Chinese keeps its own client titles and absences', () => {
  const { groups } = data.editions.tw;
  assert.equal(groups.main_1.title, '黑暗時代·下');
  assert.equal(groups.main_1.sections[0].title, '孤島');
  assert.equal(groups.legion.title, '保全派駐');
  assert.equal(groups.rogue_0.sections[0].title, '迷塵幻夢');
  assert.equal(groups.uniequip_002_haak.sections[0].title, '什錦果味醫用箱');
  assert.equal(groups.rogue_1_month_team_2.sections[0].title, '1 · 迷霧歧途');
  for (const id of ['act21mini','story_tanya_set_1','rogue_6','rogue_6_month_team_1','uniequip_002_aphris']) {
    assert.equal(groups[id], undefined);
  }
});
