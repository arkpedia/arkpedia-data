import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { levelScripts, structure, transcript } from '../imports/story-battle.mjs';

const read = file => JSON.parse(fs.readFileSync(new URL(file, import.meta.url)));
const english = read('../../story-battle/en.json');
const chapters = read('../../../source/data/story-chapters.json').chapters;
const chapter = (id, code) => english.chapters[id].find(stage => stage.code === code);

test('independent stage transcripts preserve published section addresses and exclude empty and unrelated scripts', () => {
  const stages = Object.values(english.chapters).flat();
  const parts = stages.flatMap(stage => stage.parts);
  const rows = parts.flatMap(part => part.rows);
  assert.deepEqual([Object.keys(english.chapters).length, stages.length, parts.length, rows.length], [71,180,506,1898]);
  assert.equal(new Set(stages.map(stage => stage.stageId)).size, stages.length);
  assert.equal(new Set(parts.map(part => part.path)).size, parts.length);
  for (const [id, entries] of Object.entries(english.chapters)) for (const stage of entries) {
    assert.ok(chapters[id].some(slot => slot[0] === stage.anchor));
    assert.ok(stage.parts.length && stage.code && stage.title);
    assert.equal(stage.index, undefined);
    for (const part of stage.parts) {
      assert.match(part.oid, /^[a-f0-9]{40}$/);
      assert.ok(part.rows.length);
      assert.doesNotMatch(part.path, /(?:\/guide\/|main_15-17_g$|main_17-15_c$|act33side_09_d$)/);
    }
  }
  assert.deepEqual(stages.filter(s => s.source === 'story').map(s => s.code).sort(), ['16-17', 'GT-4']);
  assert.equal(chapter('main_17', '17-17'), undefined);
  assert.deepEqual(stages.filter(s => s.source === '14-11').map(s => [s.stageId,s.code,s.anchor]),
    [['main_14-10','14-11',20]]);
  assert.equal(chapter('main_17', 'H17-1'), undefined);
});

test('stage identity, named and system text, TR-6 ending and ordered board triggers follow sources', () => {
  const ambush = chapter('main_7', 'S7-1');
  assert.equal(ambush.stageId, 'sub_07-1-1');
  assert.equal(ambush.parts[0].path, 'obt/tutorial/level/sub_07-1-1');
  assert.equal(ambush.parts[0].rows[0].speaker, '12F');
  assert.equal(ambush.parts[0].rows[2].speaker, undefined);
  const training = chapter('main_0', 'TR-6');
  assert.deepEqual(training.parts.map(part => part.path.split('/').at(-1)), ['training_6_a','training_6_b','training_6_c']);
  assert.deepEqual(training.parts.map(part => part.rows.length), [2,7,4]);
  assert.deepEqual(chapter('act38side', 'PV-10').parts.map(p => p.path.split('/').at(-1)),
    ['act38side_10_w','act38side_10','act38side_10_f']);
  assert.deepEqual(levelScripts({
    waves:[{ fragments:[{ actions:[{ actionType:'STORY', key:'Obt\\A.txt' },
      { actionType:'DIALOG', key:'OBT/B' }, { actionType:'SPAWN', key:'obt/c' }] }] }],
    runes:[{ blackboard:[{ key:'dialog_after_battle', valueStr:'obt/d' }] }],
    options:{ configBlackBoard:[{ key:'dialog_before_battle', valueStr:'obt/before' }] },
  }, () => true), ['obt/before','obt/a','obt/b','obt/d']);
});

test('decision choices are kept separately and unimplemented branches or markup stop the import', () => {
  const rows = chapter('main_17', '17-18').parts[0].rows;
  assert.equal(rows.filter(row => row.choices).length, 13);
  assert.equal(rows.flatMap(row => row.choices ?? []).length, 18);
  const ask = '[Decision(options="A;B", values="1;2")]\n';
  const join = '[Predicate(references="1;2")]';
  assert.deepEqual(transcript(ask + join), [{ choices:[{ value:'1',label:'A' }, { value:'2',label:'B' }] }]);
  assert.throws(() => transcript(ask));
  assert.throws(() => transcript(ask + '[Predicate(references="1")]\nText\n' + join));
  assert.throws(() => transcript(ask + 'Text\n' + join));
  assert.throws(() => transcript('[Unknown] Visible'));
  assert.deepEqual(transcript('[Delay(time=2)]\n[Tutorial(waitForSignal="done")]'), []);
  assert.deepEqual(transcript('[Tutorial] \\\n\n[battle.unlockfunction(mask="SYSTEM_MENU_INTERACT")]'), []);
  assert.equal(chapter('main_17', 'TR-28').parts.find(p => p.path.endsWith('_28_f')).rows.length, 1);
  assert.throws(() => transcript('[Tutorial] [battle.unlockfunction(mask="SYSTEM_MENU_INTERACT")]'));
});

test('BW-S-1 follows Chill Out with both verified wave scripts and the exact signed Ink Spirit line', () => {
  assert.deepEqual(chapters.act13mini.at(-1), [5, '', 'Chill Out', '']);
  const actual = chapter('act13mini','BW-S-1');
  assert.deepEqual([actual.stageId, actual.level, actual.anchor, actual.title],
    ['act13mini_s01','activities/act13mini/level_act13mini_sub-1-1',5,'Protect Ah Gen']);
  assert.deepEqual(actual.parts.map(p => [p.path, p.rows.length, p.oid]), [
    ['activities/act13mini/level/act13mini_sub1-1_a',3,'e48fbab6a1575eebaa594f59de9dc2a459ca236b'],
    ['activities/act13mini/level/act13mini_sub1-1_b',2,'9aa20bcb496c540f215a225e31abada34f89060b'],
  ]);
  assert.deepEqual(actual.parts.flatMap(p => p.rows.map(row => row.speaker)),
    ['Luo Xiaohei','Ink Spirit','Dusk','Luo Xiaohei','Dusk']);
});

for (const language of ['en','jp','kr','cn','tw']) {
  test(language + ' follows verified stage and choice addresses, no open commands or guessed links', () => {
    const data = read('../../story-battle/' + language + '.json');
    assert.equal(data.language, language);
    assert.equal(data.revision, '40b8daff438a09f3b560b807a8b1c69f16545fda');
    const expected = structure(english);
    const stage = data.chapters.act13mini[0];
    const archive = language === 'tw' ? '4fca9d4bb1fe0e7594e3004b9bb7326a19939ffc' :
      language === 'cn' ? 'c9e02612fd2129653135c27b6e4409440caf14cf' : 'e51a17c62db332f19f1b031095c3cd6d2472d5c4';
    assert.ok(stage.parts.every(part => part.archiveRevision === archive));
    assert.equal(stage.parts[0].rows[1].speaker, { en:'Ink Spirit', jp:'墨魎', kr:'묵량', cn:'墨魉', tw:'墨魎' }[language]);
    if (language === 'tw') {
      assert.deepEqual(stage.parts.map(part => part.oid),
        ['5558af766300f4ee8bc49a4137dc771575992d0f','e331024bfdaca8ca7cb28a4de8809a1e8d12feb2']);
      assert.deepEqual(stage.parts.flatMap(part => part.rows.map(row => row.speaker)), ['羅小黑','墨魎','夕','羅小黑','夕']);
    }
    assert.deepEqual(structure(data), expected);
    const rows = Object.values(data.chapters).flat().flatMap(stage => stage.parts).flatMap(part => part.rows);
    assert.equal(rows.filter(row => row.speaker).length, 1673);
    const babel = data.chapters.act33side.find(s => s.stageId === 'act33side_09');
    assert.deepEqual([babel.anchor, babel.code], [18, 'BB-9']);
    assert.deepEqual(babel.parts.map(p => p.path.split('_').at(-1)), ['a1','a2','b','c','e','s','f']);
    assert.deepEqual(babel.parts.map(p => p.rows.length), [2,4,2,3,2,3,1]);
    assert.equal(new Set(babel.parts[5].rows.map(row => row.speaker)).size, 1);
    const cycle = data.chapters.act49side.find(s => s.stageId === 'act49side_11');
    assert.deepEqual([cycle.anchor, cycle.code, cycle.parts.length], [22, 'TA-11', 1]);
    assert.equal(cycle.parts[0].path, 'activities/act49side/level/act49side_11_a');
    assert.equal(cycle.parts[0].rows.length, 25);
    if (language === 'en') {
      assert.ok(babel.parts[5].rows.every(row => row.speaker === 'Theresa'));
      assert.equal(cycle.parts[0].rows[0].speaker, 'Sui');
      assert.equal(cycle.parts[0].rows.at(-1).speaker, 'Wang');
    }
    const operation = data.chapters.main_14.find(s => s.stageId === 'main_14-10');
    assert.deepEqual(operation.parts.map(p => [p.path, p.rows.length]), [
      ['obt/tutorial/level/main_14-10_a', 1], ['obt/tutorial/level/main_14-10_b', 3],
    ]);
    const speakers = operation.parts.flatMap(p => p.rows.map(r => r.speaker));
    assert.equal(new Set(speakers).size, 2);
    assert.equal(new Set(speakers.slice(1)).size, 1);
    if (language === 'en') {
      assert.equal(speakers[0], 'Logos');
      assert.match(speakers[1], /^Nezzsalem/);
    }
    for (const row of rows) {
      assert.ok(Object.keys(row).every(key => ['text','speaker','choices'].includes(key)));
      assert.ok(row.choices?.length || row.text?.trim());
      assert.doesNotMatch(row.text ?? '', /<@|<\/>|<color|^\/\//);
      assert.doesNotMatch(row.speaker ?? '', /\$avatar|system_100_mys|^char_|^npc_/i);
      if (row.choices) assert.ok(row.choices.every(choice => choice.value && choice.label.trim()));
    }
  });
}
