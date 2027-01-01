import test from 'node:test';
import assert from 'node:assert/strict';
import { panelCue } from '../imports/story-panels.mjs';
import { storySource } from '../imports/story-source.mjs';
import { storyCues } from '../imports/story-cues.mjs';

const pictures = new Set(['images/49_i06_2.png', 'backgrounds/bg_black.png']);
const cue = line => panelCue(line, pictures);
test('panel holds use the longest concurrent channel and geometry updates retain the holder', () => {
  const moved = cue('[avgdisplay(id="1",style="animekv",xto=0,scalexto=1,duration=30,block=false)]');
  assert.equal(moved.clear, undefined);
  assert.equal(moved.block, false);
  assert.equal(moved.xTo, 0);
  assert.equal(cue('[avgdisplay(id="1")]').clear, true);
  const delayed = cue('[cgitem(image="cgitem_71_i01",aduration=.2,pduration=2,pdelay=.3,isblock=1)]');
  assert.equal(delayed.duration, .2);
  assert.equal(delayed.blockTime, 2.3);
  assert.equal(delayed.block, true);
});
test('item layers, identities and bare clears are scoped and allowlisted', () => {
  const a = cue('[cgitem(image="cgitem_71_i01",id="a",pto="-400,0",layer=1,pduration=2)]');
  assert.equal(a.item, 'items/cgitem_71_i01.png');
  assert.equal(a.layer, 1);
  assert.equal(a.id, 'a');
  assert.equal(a.xTo, -400);
  assert.equal(a.moveTime, 2);
  assert.equal(cue('[cgitem(image="cgitem_71_i01",id="b")]').id, 'b');
  assert.equal(cue('[showitem(image="item_act10_1")]').group, 'item');
  assert.equal(cue('[hideitem]').id, '*');
  assert.equal(cue('[hidecgitem(image="cgitem_71_i01")]').id, 'cgitem_71_i01');
  assert.equal(cue('[cgitem(image="not_an_item")]'), undefined);
  assert.equal(cue('[showitem(image="../outside")]'), undefined);
});

test('missing interlude cast cannot inherit a portrait or clear sibling artwork', () => {
  assert.equal(cue('[interlude(channel=3,maskid="ui_cutin_mask_horizon",tsfrom="0,1",tsto="1,1")]').shapeScale, 1);
  assert.equal(cue('[interlude(channel=3,type=2,name="bg_black")]').bg, 'backgrounds/bg_black.png');
  const missing = cue('[interlude(channel=3,type=1,slot="m",name="cutin_char_6")]');
  assert.ok(missing.clear);
  assert.equal(missing.slot, 'm');
  assert.equal(cue('[interlude(channel=4,type=4,slot="m",name="avg_npc_2231_1#8$1")]').sprite, 'avg_npc_2231_1/avg_npc_2231_1#8$1.png');
  assert.equal(cue('[interlude(clear=true)]').id, '*');
  assert.equal(cue('[charactercutin(widgetid=1,name="avg_npc_066#2")]').sprite, 'avg_npc_066/avg_npc_066_2.png');
});

test('focus, effects, animation boundaries and non-executable triggers are structured data', () => {
  assert.equal(cue('[focusparam(effect="Grayscale",blur=true)]').grayscale, true);
  assert.equal(cue('[focusparam]').clear, true);
  assert.equal(cue('[imgeffect(name="$ib_gateopen",image="49_i06_2")]').bg, 'images/49_i06_2.png');
  const kv = cue('[avgdisplay(id="1",name="act3mainss_01",style="animekv",entryfrom=0.2,entryto=0.7)]');
  assert.equal(kv.animeKv, 'act3mainss_01');
  assert.equal(kv.entryTo, .7);
  assert.equal(cue('[avgdisplay(id="1",name="../bad",style="animekv")]').clear, true);
  assert.equal(cue('[Video(res="video/main_13/main_13_01.mp4")]').target, 'main_13_01');
  assert.equal(cue('[Video(res="https://invalid/secret.mp4")]'), undefined);
  assert.equal(cue('[StartBattle(stageId="guide_01")]').trigger, 'battle');
  assert.equal(cue('[warp(name="chiyu01")]').motif, 'chiyu01');
});

test('timed clears and cutaways preserve cue and transcript positions', () => {
  const script = ['[charslot(slot="m",name="avg_npc_1563_1#1$1",bstart=.3,bend=.6)]',
    '[Delay(time=1)]','[charslot]','[animtextclean]','[stickerclear]','[spellstickerclear]',
    '[timersticker(time=20)]','[name="A"]Here','[timerclear]'].join('\n');
  const parsed = storySource(script, 'example', pictures, undefined, storyCues({}));
  assert.deepEqual(parsed.text.split('\n'), ['[Delay(time=1)]','[animtextclean]','[stickerclear]','[spellstickerclear]','[name="A"]Here']);
  assert.deepEqual(parsed.cues[1][0].mask, { m:[.3,.6] });
  assert.equal(parsed.cues[4][0].at, 1);
  assert.equal(parsed.cues[5][0].clear, true);
});

test('14-22 opening video (script 14-20) and timing-only scripts cannot shift subsequent bookmarks', () => {
  const video = ['[theater(mode=true)]','[Background(image="bg_black")]','[delay(time=2)]',
    '[Character]','[Video(res="video/02.mp4")]','[theater(mode=false)]'].join('\n');
  for (const raw of [video, '[Delay(time=1)]', '[animtextclean]\n[stickerclear]\n[spellstickerclear]']) {
    assert.equal(storySource(raw, 'obt/main/level_main_14-20_beg', pictures, undefined, storyCues({})), undefined);
  }
  assert.equal(storySource(video + '\nNarration', 'example', pictures, undefined, storyCues({})).text,
    '[Scene]\n[delay(time=2)]\nNarration');
});

test('act16mini/1 keeps two independently timed sprites above a single masked backdrop', () => {
  const script = ['[interlude(channel=2,maskid="ui_cutin_mask_horizon",offset="0,25",size="1280,100")]',
    '[interlude(channel=2,type=2,name="bg_black")]',
    '[interlude(channel=2,type=1,slot="m",name="cutin_char_18",offset="400,0",aduration=.1)]',
    '[delay(time=.4)]',
    '[interlude(channel=2,type=1,slot="m",name="cutin_char_19",offset="400,0",aduration=1,afrom=1,ato=1)]',
    '[delay(time=.5)]','[interlude(channel=2,clear=true)]','[name="A"]Here'].join('\n');
  const source = storySource(script, 'act16mini', pictures, undefined, storyCues({}));
  const [mask, bg, first, second, clear] = Object.values(source.cues).flat();
  assert.equal(mask.y, 25);
  assert.equal(bg.bg, 'backgrounds/bg_black.png');
  assert.equal(first.spriteX, 400);
  assert.equal(first.y, undefined);
  assert.equal(first.opacityTime, .1);
  assert.equal(first.sprite, 'cutin/characters/cutin_char_18.png');
  assert.equal(second.sprite, 'cutin/characters/cutin_char_19.png');
  assert.equal(second.at, .4);
  assert.equal(clear.at, .9);
  assert.ok(clear.clear);
  for (const layer of [mask,bg,first,second,clear]) assert.equal(layer.id,'2');
  const paired = cue('[interlude(channel=4,type=1,slot="m",direction="lin",name="cutin_char_22",duration=1,sduration=.3)]');
  assert.equal(paired.spriteDirection, 'lin');
  assert.equal(paired.moveTime, 1);
  assert.equal(paired.zoomTime, .3);
  assert.equal(cue('[interlude(channel=2,type=1,slot="m",name="../cutin_char_18")]').sprite, undefined);
});

test('photo, cut-in and timer fields survive parsing and preserve the original display label', () => {
  const cut = cue('[CharacterCutin(widgetID="1",name="avg_npc_066#2",style="cutin",povX=-50,fadestyle="horiz_expand_center",fadetime=0.5)]');
  assert.equal(cut.fadeStyle, 'horiz_expand_center');
  assert.equal(cut.panelStyle, 'cutin');
  assert.equal(cut.povX, -50);
  const photo = cue('[ShowItem(image="item_act27_1",style="photo",fadestyle="horiz_expand_center",fadetime=1)]');
  assert.equal(photo.panelStyle, 'photo');
  assert.equal(photo.fadeStyle, 'horiz_expand_center');
  const label = cue('[interlude(channel=3,maskid="ui_cutin_mask_horizon",char="Kjerag Researcher A",style=2)]');
  assert.equal(label.label, 'Kjerag Researcher A');
  assert.equal(label.panelStyle, 2);
  assert.equal(cue('[interlude(channel=3,maskid="group_interclude_vertical_common",char="<bad>",style=99)]').label, undefined);
  assert.equal(cue('[timersticker(x=935,y=80,width=300,size=45,time=9999)]').size,45);
});

test('named warp metadata, action targets and video cues cannot introduce waits or URLs', () => {
  assert.equal(cue('[warp(name="chiyu01")]').duration, undefined);
  assert.equal(cue('[warp(name="not-a-known-command")]'), undefined);
  assert.equal(cue('[Tutorial(waitForSignal="battle_start")]').target, 'battle_start');
  assert.equal(cue('[GotoPage(dest="home")]').target, 'home');
  for (const [file, target] of [['01','01'],['02','02'],['03','03'],['act45side/SS01','ss01'],['act49side/TA02','ta02'],['main_13/main_13_01','main_13_01']]) {
    const video = cue('[Video(res="video/' + file + '.mp4")]');
    assert.equal(video.target, target);
    assert.equal(video.trigger, 'video');
  }
  assert.equal(cue('[Video(res="video/../video.mp4")]'), undefined);
  assert.equal(cue('[GotoPage(dest="https://example.net")]'), undefined);
});

test('display planes, bounded layers, quadratic CG channels and explicit timer clears stay scoped', () => {
  const bg = cue('[AvgDisplay(id="1",style="bg",name="bg_black",slot="BGOver",layer=5)]');
  assert.equal(bg.plane,'bgover');
  assert.equal(bg.layer,5);
  assert.equal(cue('[AvgDisplay(id="1",style="animekv",name="act3mainss_01",slot="cgover")]').plane,'cgover');
  assert.equal(cue('[AvgDisplay(id="1",style="bgeffect",name="$eb_steam_sw",slot="charover",layer=1)]').plane,'charover');
  const unknown = cue('[AvgDisplay(id="1",style="bg",name="bg_black",slot="other",layer=9999)]');
  assert.equal(unknown.plane,undefined);
  assert.equal(unknown.layer,undefined);
  const item = cue('[CGItem(image="cgitem_72_i04_1",ease="OutQuad",pduration=3.5,sduration=3.5)]');
  assert.equal(item.ease,'outquad');
  assert.equal(item.moveTime,3.5);
  assert.equal(item.zoomTime,3.5);
  assert.equal(cue('[CGItem(image="cgitem_72_i04_1",ease="unreviewed")]').ease,undefined);
  const clear = cue('[TimerClear(afrom=1,ato=0,duration=2)]');
  assert.deepEqual([clear.clear,clear.opacityFrom,clear.opacity,clear.duration],[true,1,0,2]);
  assert.equal(cue('[TimerClear(afrom=200,ato=0)]').opacityFrom,undefined);
});
