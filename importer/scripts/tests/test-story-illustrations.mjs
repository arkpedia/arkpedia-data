import { test } from 'node:test';
import assert from 'node:assert/strict';
import { characterFile, stills } from '../imports/story-illustrations.mjs';

test('the game uses both older numbered portraits and newer pose suffixes', () => {
  assert.equal(characterFile('avg_npc_066#2'), 'avg_npc_066/avg_npc_066_2.png');
  assert.equal(characterFile('char_002_amiya_1#7'), 'char_002_amiya_1/char_002_amiya_7.png');
  assert.equal(characterFile('avg_npc_1158_1#1$1'), 'avg_npc_1158_1$1.png');
  assert.equal(characterFile('avg_npc_408_1#1$1'), 'avg_npc_408_1/avg_npc_408_1$1.png');
  assert.equal(characterFile('../file'), undefined);
});

test('retain stills on dialogue rows only, without playback, movement or arbitrary assets', () => {
  const stage = stills(new Set(['backgrounds/bg_ltruins.png', 'images/bg_0_babel.png']));
  stage.change('[Background(image="bg_ltruins")]');
  stage.change('[Character(name="avg_npc_069#4",name2="avg_npc_066#2",focus=2)]');
  stage.capture(3);
  stage.change('[PlayMusic(key="$intro")]');
  stage.change('[Shake()]');
  stage.capture(4);
  stage.change('[Image(image="bg_0_babel")]');
  stage.capture(5);
  stage.change('[Image]');
  stage.change('[Character]');
  stage.change('[charslot(slot = "middle", name = "char_002_amiya_1#7 ")]');
  stage.capture(6);
  stage.change('[charslot]');
  stage.change('[Background(image="unlisted")]');
  stage.capture(7);
  assert.deepEqual(JSON.parse(JSON.stringify(stage.frames)), {
    3:{ bg:'backgrounds/bg_ltruins.png', l:'avg_npc_069/avg_npc_069_4.png', r:'avg_npc_066/avg_npc_066_2.png', focus:'r' },
    5:{ bg:'images/bg_0_babel.png' },
    6:{ bg:'backgrounds/bg_ltruins.png', m:'char_002_amiya_1/char_002_amiya_7.png' },
    7:{},
  });
});

test('a later fade-in reuses an invisibly staged portrait, but clearing the stage removes it', () => {
  const stage = stills(new Set(['backgrounds/bg_black.png']));
  stage.change('[Background(image="bg_black")]');
  stage.change('[charslot(slot="l",name="avg_npc_082",afrom=0,ato=0,posfrom="200,0",posto="200,0")]');
  stage.capture(0);
  stage.change('[charslot(slot="l",afrom=0,ato=1,posfrom="200,0",posto="300,0",duration=1.5)]');
  stage.capture(1);
  stage.change('[charslot]');
  stage.change('[charslot(slot="l",afrom=0,ato=1)]');
  stage.capture(2);
  assert.deepEqual(JSON.parse(JSON.stringify(stage.frames)),{
    0:{ bg:'backgrounds/bg_black.png' }, 1:{ bg:'backgrounds/bg_black.png', l:'avg_npc_082.png' },
    2:{ bg:'backgrounds/bg_black.png' },
  });
});

test('IS7 prologue keeps simultaneous portraits between lines and clears the group before the next speaker', () => {
  const stage = stills(new Set(), { is7Prologue:true });
  stage.change('[charslot(slot="m",name="avg_npc_2046_1#1$1",focus="m")]');
  stage.capture(0);
  assert.equal(stage.frames[0].m, 'avg_npc_2046_1$1.png');
  assert.equal(stage.change('[charslot]', 1), undefined);
  stage.change('[charslot(slot="l",name="avg_npc_1271_1#1$1",duration=1.5)]', 4);
  stage.change('[charslot(slot="r",name="avg_npc_1272_1#1$1",duration=1.5)]', 4);
  assert.deepEqual(stage.change('[charslot(duration=1)]', 6.5), {
    kind:'tableau', at:4, duration:2.5, l:'avg_npc_1271_1$1.png', r:'avg_npc_1272_1$1.png',
  });
  stage.capture(1);
  assert.deepEqual(JSON.parse(JSON.stringify(stage.frames[1])), {});
  assert.equal(characterFile('avg_npc_2046_1#1$1'), 'mirror/avg_npc_2046_1#1$1.png');
  stage.change('[charslot(slot="m",name="avg_npc_2046_1#2$1")]');
  assert.equal(stage.change('[charslot]', 2), undefined);
});

test('slot masks survive repeated turns, focus and hidden actors, but clear on replacement', () => {
  const stage = stills(new Set());
  stage.change('[charslot(slot="m",name="avg_4229_aphris_1#1$2",bstart=0.3,bend=0.6)]');
  stage.capture(0);
  stage.change('[charslot(focus="m")]');
  stage.capture(1);
  stage.change('[charslot(slot="m",ato=0)]');
  stage.capture(2);
  stage.change('[charslot(slot="m",ato=1)]');
  stage.capture(3);
  stage.change('[charslot(slot="m",name="avg_4229_aphris_1#1$2")]');
  stage.capture(4);
  assert.deepEqual(stage.frames[0].mask, { m: [.3, .6] });
  assert.deepEqual(stage.frames[1].mask, stage.frames[0].mask);
  assert.equal(stage.frames[2].mask, undefined);
  assert.deepEqual(stage.frames[3].mask, stage.frames[0].mask);
  assert.equal(stage.frames[4].mask, undefined);
  stage.change('[charslot(slot="m",bstart=0.2,bend=0.7)]');
  stage.capture(5);
  stage.change('[charslot(slot="m",bstart=0,bend=0)]');
  stage.capture(6);
  assert.deepEqual(stage.frames[5].mask, { m: [.2,.7] });
  assert.equal(stage.frames[6].mask, undefined);
});

test('same-image crops and a silent masked cutaway keep their own coordinates', () => {
  const stage = stills(new Set(['images/075_mini01.png']));
  stage.change('[charslot(slot="m",name="avg_4229_aphris_1#1$2",bstart=0.3,bend=0.6)]', 2);
  const flash = stage.change('[charslot]', 4);
  assert.deepEqual(flash.mask, { m:[.3,.6] });
  assert.equal(flash.duration, 2);
  stage.change('[Image(image="075_mini01",xScale=1.3,yScale=1.3,x=-300)]');
  stage.capture(0);
  stage.change('[Image(image="075_mini01")]');
  stage.capture(1);
  assert.deepEqual(stage.frames[0].crop, { x:-300, y:0, zoom:1.3 });
  assert.deepEqual(stage.frames[1], { bg:'images/075_mini01.png' });
});

test('a mask removed before dialogue stays on the silent actor only', () => {
  const stage = stills(new Set());
  stage.change('[charslot(slot="m",name="avg_4229_aphris_1#1$2",bstart=0.3,bend=0.6)]', 1);
  const flash = stage.change('[charslot(slot="m",name="avg_4229_aphris_1#1$2")]', 2);
  assert.deepEqual(flash.mask, { m:[.3,.6] });
  assert.equal(flash.duration, 1);
  stage.capture(0);
  assert.equal(stage.frames[0].mask, undefined);
});

test('a portrait explicitly masked above an image is visible without leaking previous actors', () => {
  const stage = stills(new Set(['images/075_mini01.png']));
  stage.change('[charslot(slot="l",name="avg_npc_082")]');
  stage.change('[Image(image="075_mini01")]');
  stage.change('[charslot(slot="m",name="avg_4229_aphris_1#1$2",bstart=0.3,bend=0.6)]');
  stage.capture(0);
  assert.equal(stage.frames[0].l, undefined);
  assert.ok(stage.frames[0].m);
  assert.deepEqual(stage.frames[0].mask, { m:[.3,.6] });
});

test('legacy portrait masks follow the requested side and reset independently', () => {
  const stage = stills(new Set());
  stage.change('[Character(name1="avg_npc_066#2",name2="char_002_amiya_1#7",blackstart1=.3,blackend1=.5,blackstart2=.4,blackend2=.7,focus=2,enter="left")]');
  stage.capture(0);
  assert.deepEqual(stage.frames[0].mask, { l:[.3,.5], r:[.4,.7] });
  assert.equal(stage.frames[0].focus, 'r');
  assert.deepEqual(stage.frames[0].entry, { l:'left' });
  stage.change('[charslot(name="left",posfrom="0,0",posto="-200,0",ato=0)]');
  stage.capture(1);
  assert.deepEqual(stage.frames[1].mask, { r:[.4,.7] });
  stage.change('[Character(name="avg_npc_135#4",blackstart2=.6,blackend2=.3)]');
  stage.capture(2);
  assert.deepEqual(stage.frames[2].mask, { m:[.6,.6] });
  assert.equal(stage.frames[2].m, 'mirror/avg_npc_135#4$1.png');
  stage.change('[Character(name="avg_npc_136#1")]');
  stage.capture(3);
  assert.equal(stage.frames[3].mask, undefined);
});

test('alternate PNGs retain the requested face and pose, and honor primary exact matches', () => {
  const key = 'avg_npc_1563_1#1$1';
  assert.equal(characterFile(key), 'mirror/' + key + '.png');
  const inventory = new Set(['test$1.png']);
  const mirror = new Set(['test#2$1.png']);
  assert.equal(characterFile('test#2$1', inventory, mirror), 'mirror/test#2$1.png');
  assert.equal(characterFile('test#2$2', new Set(), mirror), undefined);
  inventory.add('test#2$1.png');
  assert.equal(characterFile('test#2$1', inventory, mirror), 'test#2$1.png');
  assert.equal(characterFile('../test', inventory, mirror), undefined);
});

test('stitched artwork, glitch, replacement, rotation and explicit resets follow source order', () => {
  const stage = stills(new Set(['backgrounds/a.png','backgrounds/b.png','images/c.png']));
  stage.change('[largebg(imagegroup="a/b",solidwidth="1280/1280",solidheight="720/720",x=-640)]');
  stage.change('[charslot(slot="m",name="avg_npc_066#2",glitch=true)]');
  stage.capture(0);
  assert.deepEqual(stage.frames[0].glitch, ['m']);
  assert.deepEqual(stage.frames[0].panorama.files, ['backgrounds/a.png','backgrounds/b.png']);
  stage.change('[largebg(imagegroup="a/missing",solidwidth="1280",solidheight="720")]');
  stage.change('[charslot(slot="m",glitch=false)]');
  stage.capture(1);
  assert.equal(stage.frames[1].panorama, undefined);
  assert.equal(stage.frames[1].glitch, undefined);
  stage.change('[imagetween(image="c",screenadapt="showall")]');
  stage.change('[imagerotate(angle=-180,fadetime=1)]');
  stage.capture(2);
  assert.deepEqual(stage.frames[2], { bg:'images/c.png', fit:'showall', rotate:{ angle:-180, duration:1 } });
  stage.change('[image]');
  stage.capture(3);
  assert.equal(stage.frames[3].rotate, undefined);
});

test('a tween that places a new image starts at its origin, never its destination', () => {
  const stage = stills(new Set(['images/c.png','backgrounds/room.png']));
  stage.change('[ImageTween(image="c",xScaleTo=1.5,yScaleTo=1.5,duration=1)]');
  assert.equal(stage.capture(0).crop, undefined);
  stage.change('[Image]');
  stage.change('[BackgroundTween(image="room",xFrom=50,xTo=70,xScaleFrom=1.6,yScaleFrom=1.4,xScaleTo=1.2,yScaleTo=1.2)]');
  assert.deepEqual(stage.capture(1).crop, { x:50, y:0, zoom:1.6, scaleY:1.4 });
});

test('preparing a background under a newly placed illustration leaves the foreground tween attached', () => {
  const stage = stills(new Set(['images/c.png','backgrounds/room.png']));
  stage.change('[image(image="c",xScale=1.2,yScale=1.1)]');
  stage.change('[imagetween(duration=85,xScaleTo=1.5)]');
  const underlay = '[background(image="room",block=true)]';
  stage.change(underlay);
  assert.equal(stage.transition(underlay, null, 0), undefined);
  assert.equal(stage.capture(0).bg, 'images/c.png');
  stage.change('[image]');
  assert.equal(stage.capture(1).bg, 'backgrounds/room.png');
  stage.change('[image(image="c")]');
  stage.change('[background]', 3);
  assert.equal(stage.capture(2).bg, 'images/c.png');
  stage.change('[image]');
  assert.equal(stage.capture(3).bg, undefined);
  stage.change('[image(image="c")]');
  stage.change('[background(image="room",fadetime=2)]');
  assert.equal(stage.capture(4).bg, 'backgrounds/room.png');
  stage.change('[image(image="c")]');
  stage.capture(5);
  stage.change('[background]');
  assert.equal(stage.capture(6).bg, undefined);
});

test('act3d0/8 replaces the beach panorama at the hotel without an explicit LargeBg clear', () => {
  const stage = stills(new Set(['backgrounds/bg_beach_1.png','backgrounds/bg_beach_2.png','backgrounds/bg_hotel.png']));
  stage.change('[largebg(imagegroup="bg_beach_1/bg_beach_2",solidwidth="920/920",solidheight=720,x=-180)]');
  // act3d0/7 clears the previous single image under the new panorama.
  stage.change('[Background]');
  stage.capture(25);
  assert.deepEqual(stage.frames[25].panorama.files, ['backgrounds/bg_beach_1.png','backgrounds/bg_beach_2.png']);
  stage.change('[Background(image="bg_hotel")]');
  stage.capture(26);
  assert.equal(stage.frames[26].bg, 'backgrounds/bg_hotel.png');
  assert.equal(stage.frames[26].panorama, undefined);
});
