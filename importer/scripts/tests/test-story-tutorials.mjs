import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { tutorialPaths, tutorialRows } from '../imports/story-tutorials.mjs';

const edition = language => JSON.parse(fs.readFileSync(new URL('../../story-tutorials/' + language + '.json', import.meta.url)));

test('only the ordered dialogue actions in the three activity stages establish the eight transcript positions', () => {
  const stages = {}, files = {};
  for (const [stageId, code, suffixes] of [
    ['act3fun_01','BF-1',['act3fun_guide_01_a','act3fun_guide_01_b']],
    ['act3fun_03','BF-3',['act3fun_guide_03']],
    ['act4fun_tr01','UO-TR-1',[...'abcde'].map(c => 'training_act4fun_01_' + c)],
  ]) {
    const base = 'activities/' + stageId.split('_')[0] + '/';
    const levelId = base + 'level_' + stageId;
    stages[stageId] = { stageId, code, levelId };
    const actions = suffixes.map(name => ({ actionType:'STORY', key:base + 'training/' + name }));
    files['levels/' + levelId + '.json'] = { waves:[{ fragments:[{ actions }] }] };
  }
  const source = { table:() => ({ actFunData:{ stages } }), read:file => JSON.stringify(files[file]) };
  assert.deepEqual(tutorialPaths(source).map(stage => stage.paths.length), [2,1,5]);
  files['levels/activities/act4fun/level_act4fun_tr01.json'].waves[0].fragments[0].actions.reverse();
  assert.throws(() => tutorialPaths(source));
});

test('separate signed dialogue from instructions, strip markup and reject unknown voices or commands', () => {
  const identify = head => head === '$avatar_closure' ? 'Closure' : undefined;
  const raw = '[HEADER] internal\n[Battle.Pause]\n[PopupDialog(dialogHead="$avatar_closure")] Hi.\n' +
    '[Tutorial(dialogHead="$avatar_closure",target="ui")] \\\n<@tu.kw>Select</> this.';
  assert.deepEqual(tutorialRows(raw, identify), [
    { speaker:'Closure', text:'Hi.' }, { speaker:'Closure', text:'Select this.', instruction:true },
  ]);
  assert.throws(() => tutorialRows(raw, () => undefined));
  assert.throws(() => tutorialRows('[Decision] Select.', identify));
  assert.throws(() => tutorialRows('[Tutorial(dialogHead="$avatar_closure")] {@nickname}', identify));
});

test('five localized sets keep 53 turns, instruction positions and their own four verified labels', () => {
  for (const [language, cast] of Object.entries({
    en:['Conviction','Closure','Click','U-Official'], jp:['コンビクション','クロージャ','カシャ','U-Official'],
    kr:['컨빅션','클로저','클릭','U-Official'], cn:['断罪者','可露希尔','卡达','U-Official'],
    tw:['斷罪者','可露希爾','卡達','U-Official'],
  })) {
    const data = edition(language);
    assert.equal(data.language, language);
    assert.equal(data.revision, '40b8daff438a09f3b560b807a8b1c69f16545fda');
    assert.deepEqual(Object.keys(data.chapters), ['act3fun','act4fun']);
    const rows = Object.values(data.chapters).flatMap(chapter => chapter.guide);
    assert.equal(new Set(rows.map(row => row.id)).size, 8);
    assert.deepEqual(rows.map(row => row.lines.length), [19,5,4,8,2,6,3,6]);
    assert.deepEqual(rows.map(row => row.lines.filter(line => line.instruction).length), [5,0,0,4,2,3,3,4]);
    const lines = rows.flatMap(row => row.lines);
    assert.deepEqual(new Set(lines.map(line => line.speaker)), new Set(cast));
    assert.ok(lines.every(line => line.text && !/[@<>\\]|\[Tutorial/.test(line.text)));
  }
  assert.match(edition('en').chapters.act3fun.guide[2].lines[3].text, /The Big, Ugly Thing/);
});
