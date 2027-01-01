import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { chatLines, legacyRogue, popupLines } from '../imports/story-catalogue-supplement.mjs';
import { normalizeStoryCommand } from '../imports/story-command.mjs';

const data = JSON.parse(fs.readFileSync(new URL('../../story-catalogue-supplement.json', import.meta.url)));
const groups = new Map(data.entries.map(row => [row.id, row]));
const section = (id, i) => groups.get(id).sections.find(s => s.index === i);

test('a pinned companion contains readable, silent sections without modifying People', () => {
  assert.equal(data.package, 'cd758bf6e2f24b61805c019f63c70f64c2940dc2');
  assert.equal(data.revision, '40b8daff438a09f3b560b807a8b1c69f16545fda');
  assert.equal(data.artRevision, 'c3e445e67f358120b445f98e9f59cc3ca65d0a5d');
  assert.equal(groups.size, 558);
  assert.equal(data.entries.length, groups.size);
  const counts = {};
  for (const { id, category, sections } of data.entries) {
    assert.match(id, /^[a-z0-9_]+$/);
    counts[category] = (counts[category] || 0) + sections.length;
    let previous = -1;
    for (const { index, title, path, lines } of sections) {
      assert.ok(Number.isSafeInteger(index) && index > previous);
      previous = index;
      assert.ok(title?.trim() && lines.length);
      if (category === 'module') assert.equal(path, id);
      else assert.match(path, /^(?:obt|activities)\/[a-z0-9_/-]+$/);
      for (const row of lines) {
        assert.ok(row.text?.trim());
        assert.equal(row.person, undefined);
        for (const cue of [...row.cues ?? [], ...row.endCues ?? []]) assert.doesNotMatch(cue.kind, /music|sound/i);
      }
    }
  }
  assert.deepEqual(counts, { module:490, rogue:224, sandbox:9, main:36, side:149, extra:32, mini:6 });
});

test('the archived sources supply only the three absent event groups and keep their sparse bookmarks', () => {
  const archived = data.entries.filter(group => group.archiveRevision);
  assert.deepEqual(archived.map(group => group.id), ['act1sandbox', 'act17d1', 'act13mini']);
  for (const group of archived.slice(0, 2)) assert.equal(group.archiveRevision, '0d714c5426d7f3d947607122eab688fa72d5f4eb');
  assert.equal(groups.get('act13mini').archiveRevision, 'e51a17c62db332f19f1b031095c3cd6d2472d5c4');
  for (let i = 0; i < 6; i++) assert.equal(section('act13mini', i).path, 'activities/act13mini/level_act13mini_st0' + (i + 1));
  assert.deepEqual(groups.get('act1sandbox').sections.map(s => s.index), [0,2,3,4]);
  assert.equal(section('act1sandbox', 4).path, 'activities/act1sandbox/level_act1sandbox_ending_3');
  assert.equal(section('act17d1', 0).path, 'activities/act17d1/level_act17d1_entry');
});

test('the archived Luo cutaways reuse the first illustration, and retain both misspelled cast fades', () => {
  let background;
  const expressions = new Set();
  for (const episode of groups.get('act13mini').sections) {
    for (const line of episode.lines) {
      const changes = [...line.cues ?? [], ...line.endCues ?? []];
      for (const frame of [line.frame, ...changes.map(c => c.kind === 'tableau' ? c : c.frame)]) {
        for (const slot of ['l','m','r']) {
          const file = frame?.[slot];
          if (/^avg_npc_(?:598|604)_1#/.test(file)) expressions.add(file);
        }
      }
    }
  }
  assert.equal(expressions.size, 17);
  for (const [id, count] of [[598,10],[604,7]]) {
    for (let i = 1; i <= count; i++) assert.ok(expressions.has('avg_npc_' + id + '_1#' + i + '$1.png'));
  }
  const art = section('act13mini', 0).lines.map(row => {
    if (row.frame) background = row.frame.bg;
    return background;
  });
  for (const index of [238,244,247]) assert.equal(art[index], 'images/31_luo_i1.png');
  const episode = section('act13mini', 4).lines;
  assert.equal(episode[6].frame.bg, 'images/31_luo_i2.png');
  assert.deepEqual(episode[44].cues.filter(c => c.kind === 'scene' && c.plane === 'cast')
    .slice(0, 2).map(c => c.duration), [.3, .5]);
  assert.equal(normalizeStoryCommand('[Character(fadeime=0.3)]'), '[Character(fadetime=0.3)]');
  for (const raw of ['[Character(fadeime=0.3,fadetime=1)]', '[name="X"]fadeime=0.3', '[Character(name="fadeime=1")]']) {
    assert.equal(normalizeStoryCommand(raw), raw);
  }
});

test('popup continuations retain their own speaker, emphasis, waits and addresses', () => {
  const names = { user:'Reader' };
  const line = (text, speaker) => ({ text, speaker });
  const popup = '[PopupDialog(dialogHead="$avatar_user", animStyle="NoWait")]';
  const input = [popup + 'First.', '[Delay(time=2)]', popup + '\\', 'Second.', '[Delay(time=2)]'].join('\r\n');
  assert.deepEqual(popupLines(input, names, line), [
    { text:'First.', speaker:'Reader' },
    { text:'Second.', speaker:'Reader', textAt:2, endCues:[{ kind:'textEnd', at:2 }] },
  ]);
  assert.throws(() => popupLines(popup + '\\\n[Delay(time=1)]', names, line), /Malformed/);
  assert.throws(() => popupLines(popup + '\\\n\nText.', names, line), /Malformed/);
  assert.throws(() => popupLines(popup + 'Text.', {}, line), /speaker/);
  for (const [part, n] of [[2,12],[3,2]]) {
    const rows = section('act17d7', part).lines;
    assert.equal(rows.length, n);
    assert.equal(rows[0].textAt, undefined);
    assert.ok(rows.slice(1).every(row => row.textAt === 2));
    assert.deepEqual(rows.at(-1).endCues, [{ kind:'textEnd', at:2 }]);
    assert.ok(rows.every(row => row.text.length > 1 && !/\\$|<@|<\/>/.test(row.text)));
    for (const row of part === 2 ? rows.slice(4, 8) : rows) assert.equal(row.speaker, 'Rat King');
    if (part === 2) for (const row of rows.slice(-2)) assert.ok(row.stageText[0].ink[0].bold);
  }
  const module = section('uniequip_003_lumen', 0).lines[8];
  assert.ok(!module.text.includes('</>'));
  assert.deepEqual(module.stageText[0].ink, [{ start:258, end:260, italic:true }]);
});

test('chat and award delays apply once per displayed row, including the selected reply', () => {
  const line = (text, speaker) => ({ text, speaker });
  const options = { first:{ optionScript:'intro', optionDesc:'Open', optionGoToScript:'activities/act21side/task/text_result' } };
  const script = () => '[Obtain(id="key", delay=1.5)]';
  const source = ['[Dialog(head="a",delay=0)]Next.', '[VoiceWithin(head="a",delay=0.5)]Here.',
    '[Narration(delay=1)]Then.', '[OptionBranch(option0="first",delay=2)]'].join('\n');
  const rows = chatLines(source, { a:'A' }, line, { item:{ key:'Key' }, options, script, key:'intro' });
  assert.deepEqual(rows.map(row => row.textAt), [undefined, .5, 1, 2, undefined, 1.5]);
  assert.ok(rows.every(row => !row.stageText));
  for (const value of ['6', '-1', 'NaN']) {
    assert.throws(() => chatLines('[Dialog(delay=' + value + ')]Wait.', {}, line));
  }
  const delays = data.entries.flatMap(group => group.sections)
    .filter(row => /^(obt\/rogue\/month_chat_|activities\/(?:act29side\/chat_|act21side\/task\/))/.test(row.path))
    .flatMap(row => row.lines).filter(row => row.textAt);
  assert.equal(delays.length, 2415);
  assert.ok(delays.every(row => row.textAt > 0 && row.textAt <= 5 && !row.branch));
  assert.equal(delays.filter(row => row.decision).length, 17);
});

test('catalogue labels and holes retain their original indices', () => {
  assert.deepEqual(groups.get('sandbox_1').sections.map(s => s.index), [0,1,3,5,7]);
  assert.ok(!groups.has('sandbox_2') && !groups.has('rogue_6') && !groups.has('main_14'));
  assert.equal(section('main_9', 0).path, 'obt/main/level_main_9_chapter_recap');
  assert.equal(section('main_10', 29).path, 'obt/record/main_10/text_main_10_note_1');
  assert.equal(section('act29side', 24).path, 'activities/act29side/chat_1');
  assert.equal(section('act29side', 52).path, 'activities/act29side/mark/mark1');
  assert.equal(section('act42side', 29).path, 'activities/act42side/mark/mark5');
  assert.equal(section('act5d1', 0).path, 'obt/rune/ui_rune_overall_cc');
  assert.equal(section('act5d1', 0).lines.length, 20);
  assert.equal(section('act5d1', 0).lines.at(-1).text, "——'Contingency Contract'");
  assert.equal(section('act5d1', 1).path, 'activities/act5d1/ui_act5d1_cc');
  assert.equal(section('act5d1', 1).lines.length, 93);
  assert.equal(section('act17d7', 2).lines.length + section('act17d7', 3).lines.length, 14);
  assert.equal(section('rogue_1', 0).path, section('rogue_1', 5).path);
  assert.ok(section('uniequip_003_agoat2', 0).lines.some(row => row.text.startsWith('[Name]')));
  assert.ok(section('uniequip_002_mcnist', 0).lines.every(row => row.kind === 'narration'));
});

test('IS opens only with a real prologue, preserving monthly floor and script identity', () => {
  const detail = { archiveComp: { chat: { chat: { a: { clientChatItemData: [
    { chatStoryId:'Obt/Rogue/Month', chatFloor:3 },
  ] } } } }, endings: { ending_1: { name:'Return' } }, monthSquad: { month_team_1: { chatId:'a', teamName:'Week' } } };
  const [theme, monthly] = legacyRogue('rogue_2', { name:'Depths' }, detail, {}, () => false);
  assert.deepEqual(theme.rows.map(row => row.storyTxt), ['obt/roguelike/ro2/level_rogue2_ending_1']);
  assert.deepEqual(monthly.rows, [{ storyName:'Floor 3', storyTxt:'Obt/Rogue/Month' }]);
  const rows = section('rogue_1_month_team_1', 0).lines;
  assert.ok(!rows.some(row => row.text.includes('MAIN_LOG_')));
  assert.ok(rows.some(row => row.speaker));
});

test('companion options follow exact table targets and reject foreign scripts and unrecognized commands', () => {
  const key = 'activities/act21side/task/text_a';
  const options = { answer: { optionScript:key, optionDesc:'Reply', optionGoToScript:key + '_b' } };
  const line = (text, speaker) => ({ text, speaker });
  const script = path => { assert.equal(path, key + '_b'); return '[Dialog(head="known")]Response'; };
  const raw = '[Narration]Start\n[OptionBranch(option0="answer")]';
  const rows = chatLines(raw, { known:'Name' }, line, { key, options, script });
  assert.deepEqual(rows[1].decision, [{ label:'Reply', value:'1' }]);
  assert.deepEqual(rows[2].branch, { decision:1, values:['1'] });
  assert.deepEqual(rows[3], { speaker:'Name', text:'Response' });
  options.answer.optionGoToScript = 'activities/other/text_b';
  assert.throws(() => chatLines(raw, {}, line, { key, options, script }));
  assert.throws(() => chatLines('[Unknown]no', {}, line), /Unknown archive directive/);
  const choices = groups.get('act21side').sections.flatMap(s => s.lines).filter(l => l.decision);
  assert.equal(choices.length, 17);
  assert.equal(choices.flatMap(row => row.decision).length, 38);
});
