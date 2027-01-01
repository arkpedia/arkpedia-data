import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { battleTitles, questTitles, reviewTitles, zoneTitles } from '../imports/story-language-titles.mjs';

const root = new URL('../../../', import.meta.url);
const read = name => JSON.parse(fs.readFileSync(new URL(name + '.json', root)));
const data = read('importer/story-language-titles');
const battles = read('importer/story-battle/en').chapters;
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

test('battle titles require a unique matching level, stage ID, code and event despite rerun zones', () => {
  const source = { stageId:'a', code:'TR-1', levelId:'Activities/Act1side/Level_A', zoneId:'act1side_zone1', name:'One' };
  const local = { ...source, zoneId:'act1sre_zone1', name:' Uno ' };
  const row = { stageId:'a', code:'TR-1', title:'One', level:'activities/act1side/level_a' };
  const match = (other, rows = [row]) => battleTitles({ chapter:rows }, { a:source }, { a:other });
  assert.deepEqual(match(local).get('chapter'), [{ stageId:'a', code:'TR-1', original:'One', title:'Uno' }]);
  for (const wrong of [{ stageId:'b' },{ code:'TR-2' },{ levelId:'other' },{ zoneId:'act2sre_zone1' },{ name:' ' }]) {
    assert.throws(() => match({ ...local, ...wrong }), /Unverified battle title/);
  }
  assert.throws(() => match(local, [row,row]), /Unverified battle title/);
  assert.throws(() => match(local, [{ ...row, title:'Different' }]), /Unverified battle title/);
});

test('Reclamation episode names follow unique script paths and quest IDs regardless of order', () => {
  const a = { avgId:'Obt/A', avgName:'One' }, b = { avgId:'Obt/B', avgName:'Two' };
  const en = { story:{ avgDataList:[a,b] } };
  const other = { avgId:'obt/a', avgName:'Uno' };
  const match = (rows, key = 'story') => questTitles(en, { [key]:{ avgDataList:rows } });
  assert.equal(match([b,other]).get('obt/a'), 'Uno');
  for (const invalid of [[b],[b,b],[b,{ ...other, avgName:' ' }],[b,{ ...other, avgId:'other' }]]) {
    assert.throws(() => match(invalid));
  }
  assert.throws(() => match([b,other],'another'));
});

test('zone titles require the original recap and exact archive record, stage and script', () => {
  const recap = { zoneId:'main_9', buttonStyle:'RECAP', buttonName:'Recap', recapId:'Obt/recap' };
  const zone = { mainlineAdditionInfo:{ main_9:recap }, zoneRecordGroupedData:{} };
  for (const zoneId of ['main_10','main_11','main_12','main_13']) {
    zone.zoneRecordGroupedData[zoneId] = { zoneId, records:[{ zoneId, recordId:'note', nodeTitle2:'First',
      recordTitleName:'11-1', rewards:[{ bindStageId:'main_11-01', textPath:'Obt/Note' }] }] };
  }
  const local = structuredClone(zone);
  local.mainlineAdditionInfo.main_9.buttonName = 'Summary';
  const row = local.zoneRecordGroupedData.main_11.records[0];
  row.nodeTitle2 = 'Local';
  assert.equal(zoneTitles(zone,local).get('main_9').get('obt/recap'), 'Summary');
  assert.equal(zoneTitles(zone,local).get('main_11').get('obt/note'), 'Local');
  row.rewards[0].bindStageId = 'main_11-02';
  assert.throws(() => zoneTitles(zone,local), /archive note/);
  row.rewards[0].bindStageId = 'main_11-01';
  row.rewards[0].textPath = 'obt/other';
  assert.throws(() => zoneTitles(zone,local), /archive note/);
  local.mainlineAdditionInfo.main_9.recapId = 'other';
  assert.throws(() => zoneTitles(zone,local));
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
      assert.deepEqual(Object.keys(group), battles[id] ? ['title','sections','battles'] : ['title','sections']);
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
    assert.equal(total, language === 'tw' ? 2850 : 2880);
    assert.equal(groups.main_9.sections[0].title, { jp:'振り返り', kr:'지난 줄거리', cn:'前情提要', tw:'前情提要' }[language]);
    assert.equal(groups.main_10.sections.some(s => /^Note \d+$/.test(s.original)), false);
    assert.deepEqual(['main_11','main_12','main_13'].map(id =>
      groups[id].sections.filter(s => /^Note \d+$/.test(s.original)).length), [5,9,9]);
    assert.deepEqual(groups.sandbox_1.sections.map(row => row.index), [0,1,3,5,7]);
    assert.deepEqual(groups.sandbox_2.sections.map(row => row.index), [0,1,2,3,4,5,6]);
    assert.equal(groups.act1sandbox.sections.length, 0);
    assert.equal(groups.act12side.sections.find(row => row.index === 20).title,
      'DH-TR-1 · ' + groups.act12side.battles.find(row => row.stageId === 'act12side_tr01').title);
    assert.equal(groups.rogue_0.sections.length, 3);
    assert.equal(groups.rogue_1_month_team_2.sections.length, 3);
    assert.equal(groups.act13mini.sections.length, 6);
    assert.equal(groups.act21side.sections.filter(row => row.index >= 25).length, 108);
    assert.equal(groups.act29side.sections.filter(row => row.index >= 24).length, 35);
    assert.equal(groups.main_14.sections.find(row => row.index === 39).code, '14-22');
  }
});

test('every chapter binds all and only its battle labels, including repeated codes and chapter-specific titles', () => {
  assert.equal(Object.keys(battles).length,71);
  for (const { groups, language } of Object.values(data.editions)) {
    for (const [id, rows] of Object.entries(battles)) {
      assert.deepEqual(groups[id].battles.map(({ stageId, code, original, title }) => {
        assert.ok(title && title.trim() === title);
        return [stageId, code, original];
      }), rows.map(row => [row.stageId,row.code,row.title]));
    }
    const titles = Object.values(groups).flatMap(group => group.battles ?? []);
    assert.equal(new Set(titles.map(row => row.stageId)).size,180);
    assert.equal(new Set(titles.filter(row => row.code === 'TR-1').map(row => row.title)).size,2);
    if (language === 'jp') assert.equal(titles.find(row => row.stageId === 'main_17-17').title, '魂はひっそりと');
    if (language === 'cn' || language === 'tw') assert.notEqual(titles.find(row => row.stageId === 'act24side_tr01').title,
      groups.act24side.sections.find(row => row.code === 'CF-TR-1').title);
  }
  assert.equal(data.editions.kr.groups.sandbox_1.sections[1].title, '과거 목격');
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
