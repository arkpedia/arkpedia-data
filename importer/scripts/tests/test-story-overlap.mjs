import assert from 'node:assert/strict';
import test from 'node:test';
import { storyCues } from '../imports/story-cues.mjs';
import { storySource } from '../imports/story-source.mjs';

const read = storyCues({ walk:'Sound_Beta_2/AVG/d_gen_walk_n' });
const step = '[PlaySound(key="$walk",block=true)]';
const move = '[CharacterAction(name="left",type="move",xpos=150,fadetime=1,block=true)]';
const enter = '[Character(name="p",fadetime=1.5,block=true)]';
const clear = '[Character(fadetime=1,block=true)]';
const dialog = '[Dialog(fadetime=2,block=true)]';
const speech = '[name="Speaker"] Words';

function replay(...rows) {
  const seen = [];
  const source = storySource([...rows, 'Next'].join('\n'), 'demo', new Set(), ['p.png','char_empty.png'],
    read, row => seen.push(row));
  assert(!JSON.stringify(source).includes('overlap'));
  return seen;
}

test('one covering delay preserves the full entrance, movement or dialogue fade', () => {
  for (const [command, seconds, wait] of [[enter,1.5,4], [move,1,1], [dialog,2,2]]) {
    const [row,, sound] = replay(command, '[Delay(time=' + wait + ')]', step);
    assert.equal(row.line, command);
    assert.equal(row.command, command);
    assert.deepEqual(row.overlap, { basis:'full', field:'fadetime', seconds, wait, clear:false });
    const motion = row.cue ?? row.stage;
    assert.equal(motion.duration, seconds);
    assert.equal(motion.block, undefined);
    assert.equal(sound.cue.at, wait);
  }
  const [exit] = replay('[CharacterAction(name="right",type="exit",direction="left",duration=1,block=true)]',
    '[Delay(time=1.2)]');
  assert.equal(exit.overlap.field, 'duration');
  assert.equal(exit.cue.exit, 'left');
});

test('a shorter wait permits a named portrait to continue into speech only', () => {
  const [pose] = replay(enter, '[Delay(time=.51)]', speech);
  assert.equal(pose.overlap.basis, 'speaking');
  assert.equal(pose.stage.duration, 1.5);
  assert.equal(pose.stage.frame, undefined);
  for (const command of [clear, move, dialog, enter.replace('"p"', '"char_empty"')]) {
    const [event] = replay(command, '[Delay(time=.99)]', speech);
    assert.equal((event.cue ?? event.stage).block, true);
  }
  for (const following of [clear, move, '[name="Speaker"]', 'Narration']) {
    assert.equal(replay(enter, '[Delay(time=1)]', following)[0].stage.block, true);
  }
});

test('a covering opaque wash can dismiss the cast without an extra wait', () => {
  const close = '[Blocker(a=1,r=0,g=0,b=0,fadetime=1.5,block=true)]';
  const [cast, wash] = replay(clear, close);
  assert.deepEqual(cast.overlap, { basis:'opaque', field:'fadetime', seconds:1, wait:1.5, clear:true });
  assert.equal(wash.cue.duration, 1.5);
  assert.equal(wash.cue.block, undefined);
  assert.equal(replay(enter, close)[0].stage.block, true);
  for (const after of [close.replace('a=1','a=.9'), close.replace('true','false'),
    close.replace('1.5','.9'), close.replace('a=1','a=1,delay=.1')]) {
    assert.equal(replay(clear, after)[0].stage.block, true);
  }
});

test('a single shot can accompany movement without merging earlier audio events', () => {
  const delay = '[Delay(time=3)]';
  const [actor, shot] = replay(move, step, delay);
  assert.equal(actor.overlap.basis, 'audio');
  assert.equal(actor.cue.duration, 1);
  assert.equal(shot.cue.key, 'd_gen_walk_n');
  assert.equal(shot.cue.at, undefined);
  for (const prior of [step,'[StopMusic(fadetime=.5)]','[SoundVolume(channel="e",volume=1)]']) {
    assert.equal(replay(prior, move, step, delay)[1].cue.block, true);
  }
  for (const sound of [step.replace('$walk','$unknown'), ...['loop=true','delay=1','channel="e"','fade=1']
    .map(field => step.replace('block=true',field))]) {
    assert.equal(replay(move, sound, delay)[0].cue.block, true);
  }
  assert.equal(replay(move, step, '[Delay(time=.5)]')[0].cue.block, true);
});

test('earlier placement, malformed fields, aliases and inferred group actions retain their clocks', () => {
  const delay = '[Delay(time=2)]';
  const old = move.replace('"left"', '"middle"').replace('fadetime=1,block=true','fadetime=3,block=false');
  assert.equal(replay('[Character(name="char_empty")]', old, enter, delay)[2].stage.block, true);
  for (const command of [move.replace('block=true','isblock=true'), move.replace('block=true','block="true"'),
    move.replace('block=true','block=true,isblock=true'), move.replace('type="move"','type="unknown"'),
    move.replace('block=true','block=true,loop=true'), move.replace('block=true','BLOCK=true'),
    move.replace('left','lfte'), move.replace('name="left",type="move"','type="jump"'),
    move.replace('fadetime=1','fadetime="1"'), move.replace('fadetime=1','fadetime=0'),
    move.replace('fadetime=1,',''), move.replace('xpos=150','xpos="1,block=true"'),
    enter.replace('block=true','blok=true'), enter.replace('block=true','block=true,other=1'),
    enter.replace('block=true','block=true,delay=1'), enter.replace('block=true','block=true,block=false')]) {
    assert.equal(replay(command, delay)[0].overlap, undefined, command);
  }
  for (const wait of ['[Delay]', '[Delay(time="2")]', '[Delay(time=-1)]', '[delay=2]', '[Delay(time=0)]']) {
    assert.equal(replay(move, wait)[0].cue.block, true, wait);
  }
});

test('only an explicitly unfinished named slot joins its partner without holding', () => {
  const left = '[CharSlot(slot="left",name="p",posfrom="-200,0",posto="0,0",duration=2,isblock=true,end=false)]';
  const right = left.replace('"left"', '"right"').replace('end=false','end=true');
  const [first, second] = replay(left, right);
  assert.equal(first.overlap.basis, 'slot');
  assert.equal(first.cue.block, undefined);
  assert.equal(first.cue.duration, 2);
  assert.equal(second.cue.block, true);
  for (const value of [left.replace('isblock','block'), left.replace('name="p",',''),
    left.replace('end=false','end="false"'), left.replace(',end=false','')]) {
    assert.equal(replay(value)[0].cue.block, true, value);
  }
});
