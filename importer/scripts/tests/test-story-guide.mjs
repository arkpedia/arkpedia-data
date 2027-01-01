import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { guidePaths, guideRows, verifyStart } from '../imports/story-guide.mjs';

const source = JSON.parse(fs.readFileSync(new URL('../../story-guide.json', import.meta.url)));
const beg = 'obt/guide/beg/';
const ids = ['0_welcome_to_guide','1a_guide_1to2','1b_guide_1to2','2_guide_to_home'].map(s => beg + s);
const active = id => ({ stageId:id,minState:'UNLOCKED',maxState:'PLAYED' });

test('the two bridges have different prerequisites and the level itself determines file order', () => {
  const story = {}, stages = {}, levels = {};
  for (const [index, type, key, requiredStages] of [
    [0,'GAME_START',null,[active('guide_01')]],
    [1,'AFTER_BATTLE','guide_01',[active('guide_02')]],
    [2,'GAME_START',null,[active('guide_02'),{ stageId:'guide_01',minState:'PASS',maxState:'COMPLETE' }]],
    [3,'AFTER_BATTLE','guide_02',{}],
  ]) {
    const id = ids[index];
    story[id] = { id, disabled:false, videoResource:false, trigger:{ type,key,useRegex:false },
      condition:{ minProgress:0,maxProgress:-1,minPlayerLevel:1,requiredFlags:{},excludedFlags:{},requiredStages } };
  }
  for (const [stageId, group] of [['guide_01','first'],['guide_02','second']]) {
    const levelId = 'obt/guide/level_' + stageId;
    stages[stageId] = { stageId, levelId, stageType:'GUIDE' };
    levels['levels/' + levelId + '.json'] = source.editions.en.groups[group].map(p => ({ actionType:'STORY',key:p.path }));
  }
  const input = { table:key => ({ story, stage:{ stages } })[key],
    read:file => JSON.stringify({ waves:[{ fragments:[{ actions:levels[file] }] }] }) };
  const paths = guidePaths(input);
  assert.deepEqual(paths.after,[ids[1]]);
  assert.deepEqual(paths.restart,[ids[2]]);
  assert.deepEqual([paths.first.length, paths.second.length],[4,9]);
  const restart = story[ids[2]];
  restart.trigger.type = 'AFTER_BATTLE';
  assert.throws(() => guidePaths(input));
  restart.trigger.type = 'GAME_START';
  const passed = restart.condition.requiredStages.pop();
  assert.throws(() => guidePaths(input));
  restart.condition.requiredStages.push(passed);
  levels['levels/obt/guide/level_guide_02.json'].reverse();
  assert.throws(() => guidePaths(input));
});

test('accept only an exact terminal start and wait, then keep visible instructions separate from game actions', () => {
  const trigger = '[SkipToThis]\n[StartBattle(stageId="guide_01")]\n[Tutorial(waitForSignal="battle_start")]';
  verifyStart(trigger,'guide_01');
  assert.throws(() => verifyStart(trigger,'guide_02'));
  assert.throws(() => verifyStart(trigger + '\n[GotoPage(dest="home")]','guide_01'));
  const raw = '[Battle.Pause]\n[PopupDialog(dialogHead="$a")] Hello.\n' +
    '[Tutorial(dialogHead="$a", waitForSignal="place")] \\\nMove <@tu.kw>here</>.\n[InputBlocker(blockInput=false)]';
  assert.deepEqual(guideRows(raw,h => h === '$a' ? 'A' : undefined), [
    { speaker:'A',runs:['Hello.'] }, { speaker:'A',runs:['Move ','here','.'],instruction:true },
  ]);
  assert.throws(() => guideRows(raw,() => undefined));
  for (const line of ['[Unknown] Text', '[PopupDialog] <b>untrusted</b>', '[Decision(options="A",values="1")]']) {
    assert.throws(() => guideRows(line,() => 'A'));
  }
});

test('all five editions contain only the 13 tactical files and the two mutually exclusive transitions', () => {
  assert.equal(source.revision,'40b8daff438a09f3b560b807a8b1c69f16545fda');
  assert.deepEqual(Object.keys(source.editions),['en','jp','kr','cn','tw']);
  for (const [language,edition] of Object.entries(source.editions)) {
    assert.equal(edition.language,language);
    assert.equal(edition.revision,source.revision);
    const { first, after, restart, second } = edition.groups;
    assert.deepEqual([first,after,restart,second].map(files => files.flatMap(f => f.rows).length),[30,1,3,31]);
    assert.deepEqual([after[0].path,restart[0].path],ids.slice(1,3));
    const files = [...first,...after,...restart,...second];
    assert.equal(new Set(files.map(f => f.path)).size,15);
    assert.ok(files.every(f => /^[0-9a-f]{40}$/.test(f.oid)));
    const rows = files.flatMap(f => f.rows);
    assert.equal(rows.filter(r => r.instruction).length,26);
    assert.equal(rows.reduce((n,r) => n + (r.runs.length-1)/2,0),language === 'jp' ? 20 : 19);
    assert.deepEqual(rows.filter(r => r.runs.join('').includes('{@nickname}')),[restart[0].rows[1]]);
    assert.ok(rows.every(r => r.speaker && r.runs.join('').trim() &&
      Object.keys(r).every(k => ['speaker','runs','instruction'].includes(k))));
  }
});
