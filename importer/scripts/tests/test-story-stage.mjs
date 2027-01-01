import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeStoryCommand } from '../imports/story-command.mjs';
import { storyCues } from '../imports/story-cues.mjs';
import { storySource } from '../imports/story-source.mjs';

const pictures = new Set(['backgrounds/one.png','backgrounds/three.png','images/two.png']);
const read = storyCues({});
const source = script => JSON.parse(JSON.stringify(storySource(script, 'demo', pictures, ['p.png','q.png'], read)));
const cue = line => JSON.parse(JSON.stringify(read(line)));

test('only an explicit blocker hold separates a cast change or a tutorial handoff', () => {
  const { frames, cues } = source([
    '[Character(name="p")]', 'First',
    '[Blocker(a=0, fadetime=2)]', '[charslot(slot="m",name="q",focus="m")]', 'Second',
    '[Blocker(block=true)]', '[Character(name="p")]', 'Third',
    '[Delay(time=0.6)]', '[Blocker(block=true)]', '[Image]',
    '[StartBattle(stageid="guide_01")]', '[Tutorial(waitforsignal="battle_start")]',
  ].join('\n'));
  // The immediate swap is already in the still. The later one needs
  // an explicit scene cue so the previous portrait lasts through black.
  assert.deepEqual(frames[1], { m:'q.png', focus:'m' });
  assert.deepEqual(cues[1].map(c => [c.kind, c.duration, c.block]), [['fade', 2, false]]);
  assert.equal(frames[2].m, 'p.png');
  assert.deepEqual(cues[2].map(c => c.kind), ['fade','scene']);
  // Only the explicit delay is baked into the cue positions. The app
  // adds the .4s hold once when it reaches the handoff.
  assert.deepEqual(cues[4].map(c => [c.trigger ?? c.kind, c.at]),
    [['fade',.6],['scene',.6],['battle',.6],['tutorial',.6]]);
  assert.equal(cues[4][0].duration, .4);
  assert.equal(cues[4][0].block, undefined);
});

test('repeated actors across mutually exclusive paths keep an explicit still', () => {
  const { frames, text } = source([
    '[Character(name="p")]', '[Decision(options="A;B",values="1;2")]',
    '[Predicate(references="1")]', '[Character(name="q")]', 'Left',
    '[Predicate(references="2")]', '[Character(name="q")]', 'Right', 'Same',
    '[Predicate(references="1;2")]', '[Character(name="p")]', 'Together',
  ].join('\n'));
  assert.equal(text.split('\n').length,8);
  assert.equal(frames[2].m,'q.png');
  assert.equal(frames[4].m,'q.png');
  assert.equal(frames[5],undefined);
  assert.equal(frames[7].m,'p.png');
});

test('changing focus at a join retains each chosen portrait until its slot is rewritten', () => {
  const { frames } = source([
    '[Decision(options="A;B",values="1;2")]', '[Predicate(references="1")]',
    '[CharSlot(slot="m",name="p",focus="m")]', 'One',
    '[Predicate(references="2")]', '[CharSlot(slot="m",name="q",focus="m")]', 'Two',
    '[Predicate(references="1;2")]', '[CharSlot(slot="m",focus="none")]', 'Both',
    '[CharSlot(slot="m",name="q",focus="m")]', 'Again',
  ].join('\n'));
  assert.deepEqual(frames[6].inheritPortraits,['m']);
  assert.equal(frames[6].focus,undefined);
  assert.equal(frames[7].inheritPortraits,undefined);
  assert.equal(frames[7].focus,'m');
});

test('a cast clear before a predicate stays empty and one after a delayed branch keeps its order', () => {
  const { cues } = source([
    '[Character(name="p")]', '[Decision(options="A;B",values="1;2")]',
    '[Character]', '[Predicate(references="1")]', '[Character(name="q")]', 'One',
    '[Delay(time=1)]', '[Predicate(references="1;2")]',
    '[Character]', '[MusicVolume(volume=0.4, fadetime=1)]', '[Character]', 'Together',
  ].join('\n'));
  assert.deepEqual(cues[1], [{ kind:'scene', plane:'cast', frame:{} }]);
  assert.deepEqual(cues[5].map(c => c.kind), ['scene','musicVolume','scene']);
});

test('stage aliases repair reviewed field names without altering text, values or canonical fields', () => {
  assert.equal(normalizeStoryCommand('[Character(nameage="p",fadeitme=1,blok=true)]'),
    '[Character(name="p",fadetime=1,block=true)]');
  for (const line of ['[name="A"] [Character(nameage="p")]', '[Other(nameage="p")]',
    '[Character(name="q",nameage="p")]', '[Character(name="p,fadeitme=1")]']) {
    assert.equal(normalizeStoryCommand(line), line);
  }
  assert.equal(normalizeStoryCommand('[charslsot]'), '[charslot]');
});

test('a fixed slot keeps its position, alpha, copy, material and one blocking duration', () => {
  const { text, frames, cues } = source(`[Character(nameage="p",name2="q",focus=1,exit2="right",fadeitme=1,block=true)]
[charslot(slot="l",name="p",posfrom="250,0",posto="250,0",afrom=.6,ato=.6,duration=.5,isblock=true,end=true,isCopy=true,matname="greenscreen_weak")]
[name="A"] Row`);
  assert.equal(text, '[name="A"] Row');
  assert.deepEqual(frames[0], { l:'p.png', r:'q.png', copy:['l'], material:{ l:'greenscreen_weak' } });
  assert.deepEqual(cues[0], [
    { kind:'scene', plane:'cast', duration:1, block:true, exit2:'right', frame:{ l:'p.png', r:'q.png', focus:'l' } },
    { kind:'scene', plane:'l', end:true },
    { kind:'actor', slot:'l', action:'move', duration:.5, block:true, xFrom:250, yFrom:0, x:250, y:0,
      opacityFrom:.6, opacity:.6, copy:true, end:true },
  ]);
});

test('temporary images retain their own framing and restore the tiled backdrop on clear', () => {
  const { frames, cues, text } = source(`[Background(image="one",width=1.02,height=1.02,tiled=true,fadetime=1,block=true)]
[Delay(time=1)]
[Image(image="two", xScale=1.8,yScale=1.8,layer=1)]
[Delay(time=0.5)]
[Image(fadetime=0.5)]
Row`);
  assert.equal(text, '[Scene]\n[Delay(time=1)]\n[Scene]\n[Delay(time=0.5)]\nRow');
  assert.deepEqual(frames[4], { bg:'backgrounds/one.png', size:[1.02,1.02], tiled:true });
  assert.deepEqual(Object.values(cues).flat(), [
    { kind:'scene', plane:'backdrop', duration:1, block:true },
    { kind:'scene', plane:'backdrop', at:1, frame:{ bg:'images/two.png', layer:1, crop:{ x:0, y:0, zoom:1.8 } } },
    { kind:'scene', plane:'backdrop', at:1.5, duration:.5 },
  ]);
});

test('panoramas and image rotations carry their own fades, blocking flag and origin', () => {
  const { cues } = source(`[LargeBg(imagegroup="one/three",solidwidth="1280/1280",solidheight="720",x=-120,fadetime=2,block=true)]
[Delay(time=.5)]
[Image(image="two")]
[ImageRotate(angle=20,fadetime=1,ease="outcirc",block=true)]
Row`);
  const [tiles, , rotate] = Object.values(cues).flat();
  assert.deepEqual(tiles.frame.panorama, { columns:2, files:['backgrounds/one.png','backgrounds/three.png'],
    widths:[1280,1280], heights:[720], x:-120, y:0, zoom:1 });
  assert.equal(tiles.duration, 2);
  assert.equal(tiles.block, true);
  assert.deepEqual(rotate, { kind:'scene', plane:'rotation', duration:1, block:true, at:.5, ease:'outcirc' });
});

test('slot shake randomness, a separate alpha duration, and relative displacement stay distinct', () => {
  for (const [value, angle] of [['true',90],['false',0],['30',30]]) {
    const shake = cue('[CharSlot(slot="l",action="shake",random=' + value + ',times=20,power=8,duration=.5,end=false)]');
    assert.equal(shake.randomness, angle);
    assert.equal(shake.end, false);
  }
  const alpha = cue('[CharSlot(slot="m",ato=.5,aduration=.1,isblock=true)]');
  assert.equal(alpha.duration, .1);
  assert.equal(alpha.opacityTime, .1);
  assert.equal(alpha.block, true);
  const move = cue('[CharacterAction(name="middle",type="move",xpos=-60,fadetime=.25)]');
  assert.equal(move.relative, true);
  assert.equal(move.x, -60);
});
