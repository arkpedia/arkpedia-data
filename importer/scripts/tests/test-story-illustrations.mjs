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
  assert.equal(characterFile('avg_npc_2046_1#1$1'), undefined);
  stage.change('[charslot(slot="m",name="avg_npc_2046_1#2$1")]');
  assert.equal(stage.change('[charslot]', 2), undefined);
});
