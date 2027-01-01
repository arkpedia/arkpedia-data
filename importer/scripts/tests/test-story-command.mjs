import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeStoryCommand as normalize } from '../imports/story-command.mjs';
import { storyCues } from '../imports/story-cues.mjs';
import { storySource } from '../imports/story-source.mjs';

const read = storyCues({
  d_avg_cloakmovement:'Sound_Beta_2/AVG/d_avg_cloakmovement',
  d_avg_clothmovement:'Sound_Beta_2/AVG/d_avg_clothmovement',
  doorknockquite:'Sound_Beta_2/AVG/d_gen_doorknockquite',
  example:'Sound_Beta_2/AVG/example',
});
const cue = line => JSON.parse(JSON.stringify(read(normalize(line))));

test('only an unambiguous single wait or a reviewed empty clear is normalized', () => {
  for (const typo of ['dalay','daley','dealy','delat','delau','delayt','delya']) {
    assert.equal(normalize('[' + typo + '(time=0.51)]'), '[delay(time=0.51)]');
  }
  for (const field of ['timw','times','tinme','fadetime','yime','timr','t','title_test']) {
    assert.equal(normalize('[Delay(' + field + '=0.51)]'), '[delay(time=0.51)]');
  }
  for (const source of ['[Delay=2]','[Delay=(time=2)]','[delay9ti=2]']) {
    assert.equal(normalize(source), '[delay(time=2)]');
  }
  assert.equal(normalize('[Delay(timr=1.)]'), '[delay(time=1.)]');
  assert.equal(normalize('[Dialogs]'), '[dialog]');
  assert.equal(normalize('[dialo]'), '[dialog]');
  assert.equal(normalize('[[character(fadetime=0.3)]]'), '[character(fadetime=0.3)]');
  for (const line of ['[Delay(timr=0.5,time=1)]','[Delay=NaN]','[Delay=-2]','[delay]','[Delay(invalid=1)]',
    '[delay(timr=1)] followed by text', '[dialo(time=2)]','[name="A"] [delay=1]','[duration]','[fadetime=1.5]']) {
    assert.equal(normalize(line), line);
  }
});

test('cut-in colon aliases are constrained to the original action and recognized values', () => {
  assert.equal(normalize('[CharacterCutin(name="test",fadestyle: "horiz_expand_center")]'),
    '[CharacterCutin(name="test",fadestyle= "horiz_expand_center")]');
  for (const line of ['[Other(fadestyle:"fade")]','[CharacterCutin(fadestyle:"unknown")]',
    '[CharacterCutin(fadestyle:"fade",fadestyle="horiz_expand_center")]']) assert.equal(normalize(line), line);
});

test('sound repairs preserve canonical keys and require matching local variables', () => {
  for (const typo of ['volum','voluyme']) {
    assert.equal(cue('[PlaySound(key="$example",' + typo + '=0.7)]').volume, .7);
    assert.equal(cue('[PlaySound(key="$example",volume=1,' + typo + '=0.7)]').volume, 1);
  }
  assert.equal(cue('[PlayMusic(key="$example",volu7me=0.6)]').volume, .6);
  assert.equal(cue('[PlaySound(key="$example",delai=0.5)]').delay, .5);
  assert.deepEqual(cue('[stopmucis(fadetime=2)]'), { kind:'stopMusic', fade:2 });
  assert.deepEqual(cue('[musicvolune(volume=0.4,fadetime=1)]'), { kind:'musicVolume', volume:.4, fade:1 });
  for (const typo of ['faddetime','fadeetime','fdetime']) assert.equal(cue('[StopMusic(' + typo + '=2)]').fade, 2);
  assert.equal(cue('[StopSound(channel="cry",fedatime=2.5)]').fade, 2.5);
  assert.deepEqual(cue('[StopSound(channel="a",fadetime=1,isblock=true)]'), { kind:'stopSound', channel:'a', fade:1, block:true });
  assert.equal(read('[SoundVolume(channel="bgs",fadetime=2)]'), undefined);
  for (const stem of ['d_avg_cloakmovement','d_avg_clothmovement','$d_gen_doorknockquite']) {
    const line = '[palysound(name="' + stem + '")]';
    assert.equal(cue(line).key, stem.replace('$', ''));
    assert.equal(storyCues({})(normalize(line)), undefined);
  }
  const mismatch = storyCues({ d_avg_cloakmovement:'Sound_Beta_2/AVG/unknown' });
  assert.equal(mismatch(normalize('[palysound(name="d_avg_cloakmovement")]')), undefined);
  for (const command of ['[palysound(name="$example")]','[palysound(name="../../other")]',
    '[playsound(key="other")]','[palysound(name="d_avg_clothmovement",key="$example")]']) {
    assert.equal(read(normalize(command)), undefined);
  }
});

test('dialogue, stage text and effects share normalized delays without adding a speech row', () => {
  const seen = [];
  const replay = storySource([
    'One', '[delay=0.5]', '[Dialog(fadetime=2,block=true)]', '[dalay(time=1)]',
    '[PlaySound(key="$example")]', '[AnimText(id="at1")]<p=1>Place</>', 'Two', '[delay(tinme=2)]', '[stopmucis(fadetime=1)]',
  ].join('\n'), 'demo', new Set(), [], read, item => seen.push(item));
  assert.equal(replay.text, 'One\n[delay(time=0.5)]\n[delay(time=1)]\n[AnimText(id="at1")]<p=1>Place</>\nTwo\n[delay(time=2)]');
  assert.deepEqual(replay.cues[2][0], { kind:'dialog', duration:2, block:true, at:.5, textAt:1.5 });
  assert.equal(replay.cues[3][0].at, 1.5);
  assert.equal(replay.cues[6][0].at, 2);
  assert.equal(replay.cues[6][0], seen[8].cue);
  assert.equal(seen[8].row, 9);
  assert.equal(seen[8].textIndex, 6);
  assert.equal(read('[Dialog]'), undefined);
});

test('a pair can focus silently and clear before another row without changing all, n, or none', () => {
  const replay = storySource([
    '[CharSlot(slot="l",name="avg_npc_066#2",focus="left,right")]',
    '[CharSlot(slot="m",name="avg_npc_069#2",focus="left,right")]',
    '[CharSlot(slot="r",name="avg_npc_066#2",focus="left,right")]', 'First',
    '[CharSlot(slot="m",focus="none")]', 'Neutral',
    '[CharSlot(slot="l",focus="r,m")]', '[Delay(time=1.5)]', '[CharSlot(slot="m",focus="n")]', 'Last',
    '[CharSlot(slot="r",focus="all")]', 'All',
  ].join('\n'), 'example', new Set(), undefined, read);
  assert.deepEqual(replay.frames[0].focusPair, ['l','r']);
  assert.ok(!replay.frames[1].focus && !replay.frames[1].focusPair);
  const pair = Object.values(replay.cues).flat().filter(c => c.kind === 'castFocus');
  assert.deepEqual(pair.at(-2).pair, ['r','m']);
  assert.deepEqual(pair.at(-1), {kind:'castFocus', at:1.5});
  assert.equal(replay.frames[4]?.focusPair, undefined);
});
