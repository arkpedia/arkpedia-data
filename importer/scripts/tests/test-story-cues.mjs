import assert from 'node:assert/strict';
import test from 'node:test';
import { storyCues } from '../imports/story-cues.mjs';

const read = storyCues({
  babel_loop:'Sound_Beta_2/Music/beta1/m_dia_babel_loop',
  babel_intro:'Sound_Beta_2/Music/beta1/m_dia_babel_intro',
  footsteps:'Sound_Beta_2/AVG/d_gen_walk_n',
  invalid:'../../outside',
});
const cue = line => JSON.parse(JSON.stringify(read(line)));

test('music intros, loops, crossfades, delays, channel volume and stops stay distinct', () => {
  assert.deepEqual(cue('[playMusic(intro="$babel_intro", key="$babel_loop", volume=0.8, crossfade=1.5, delay=0.5)]'), {
    kind:'music', key:'m_dia_babel_loop', intro:'m_dia_babel_intro', loop:true, volume:0.8, fade:1.5, delay:0.5,
  });
  assert.deepEqual(cue('[PlayMusic(intro="$babel_loop", key="$babel_loop", volume=0)]'),
    { kind:'music', key:'m_dia_babel_loop', loop:true, volume:0 });
  assert.deepEqual(cue('[musicvolume(volume=0.2, fadetime=1)]'), { kind:'musicVolume', volume:0.2, fade:1 });
  assert.deepEqual(cue('[stopmusic]'), { kind:'stopMusic' });
  assert.deepEqual(cue('[PlaySound(key="$footsteps", channel="bgs", loop=true, Delay=0.4)]'),
    { kind:'sound', key:'d_gen_walk_n', channel:'bgs', loop:true, delay:0.4 });
  assert.deepEqual(cue('[PlaySound(key="Sound_Beta_2/Enemy/e_skill/e_skill_sword", volume=0.7)]'),
    { kind:'sound', key:'e_skill_sword', volume:0.7 });
  assert.deepEqual(cue('[SoundVolume(channel="bgs", volume=0, fadetime=2)]'),
    { kind:'soundVolume', channel:'bgs', volume:0, fade:2 });
  assert.deepEqual(cue('[stopsound(channel="bgs", fadetime=3)]'), { kind:'stopSound', channel:'bgs', fade:3 });
  assert.deepEqual(cue('[PlaySound(key="$footsteps",loop=true,channel="bgs",volume=1,fadetime=6,crosstime=2)]'),
    { kind:'sound', key:'d_gen_walk_n', loop:true, channel:'bgs', volume:1, fade:6, crossTime:2 });
  assert.deepEqual(cue('[PlayMusic(key="$babel_loop",volume=.4,crosstime=5)]'),
    { kind:'music', key:'m_dia_babel_loop', loop:true, volume:.4, crossTime:5 });
  assert.deepEqual(cue('[MusicVolume(channel="a",volume=.5,fadetime=2)]'),
    { kind:'musicVolume', channel:'a', volume:.5, fade:2 });
  assert.deepEqual(cue('[StopSound(channel="car",volume=0)]'), { kind:'stopSound', channel:'car', volume:0 });
});

test('camera, fade, filter and portrait directives keep source values in script coordinates', () => {
  assert.deepEqual(cue('[CameraShake(duration=0.5, xstrength=10, ystrength=12, vibrato=15, block=false)]'),
    { kind:'shake', duration:0.5, x:10, y:12, vibrato:15 });
  assert.deepEqual(cue('[ImageTween(xFrom=-100, yFrom=-50, xTo=0, yTo=0, xScaleFrom=1.3, xScaleTo=1, duration=35)]'),
    { kind:'pan', xFrom:-100, yFrom:-50, x:0, y:0, zoomFrom:1.3, zoom:1, duration:35 });
  assert.deepEqual(cue('[Blocker(a=0, afrom=1, r=255, g=96, b=15, fadetime=0.2)]'),
    { kind:'fade', color:'#ff600f', opacity:0, opacityFrom:1, duration:0.2, block:false });
  assert.equal(cue('[blocker(a=1,r=1,g=1,b=1)]').color, '#ffffff');
  assert.deepEqual(cue('[CameraEffect(effect="Grayscale", fadetime=18, initamount=1, amount=0)]'),
    { kind:'filter', effect:'grayscale', amountFrom:1, amount:0, duration:18 });
  assert.deepEqual(cue('[CharacterAction(name="middle", type="jump", power=5, times=2, fadetime=0.3)]'),
    { kind:'actor', slot:'m', action:'jump', power:5, times:2, duration:0.3 });
  assert.deepEqual(cue('[charslot(slot = "r", posfrom = "200,-10", posto = "0,0", afrom=0, ato=1, duration=1)]'),
    { kind:'actor', slot:'r', action:'move', xFrom:200, yFrom:-10, x:0, y:0, opacityFrom:0, opacity:1, duration:1 });
});

test('conflicting cue fields use the last declaration, including zero and fractional values', () => {
  for (const [first, final] of [[1,.6],[1,.3],[.6,0]]) {
    assert.deepEqual(cue(`[PlaySound(key="$footsteps",volume=${first},channel="a",loop=true,volume=${final})]`),
      { kind:'sound', key:'d_gen_walk_n', channel:'a', loop:true, volume:final });
  }
  assert.deepEqual(cue('[PlaySound(key="$footsteps",delay=0.6,delay=0.2)]'),
    { kind:'sound', key:'d_gen_walk_n', delay:.2 });
  // Two key fields do not establish an intro. Only an explicit intro
  // field may precede the selected loop.
  assert.deepEqual(cue('[playMusic(key="$babel_intro", key="$babel_loop", volume=0.6)]'),
    { kind:'music', key:'m_dia_babel_loop', loop:true, volume:.6 });
  for (const [first, final] of [[.5,.4],[1.5,0],[1,2],[2,1],[1,.5],[0,1],[0,1.5],[0,1.8],[.5,.7]]) {
    assert.deepEqual(cue(`[charslot(slot="l",duration=${first},afrom=1,ato=0,duration=${final})]`),
      { kind:'actor', slot:'l', action:'move', duration:final, opacityFrom:1, opacity:0 });
  }
  for (const [first, final] of [[1,1.5],[.5,.1],[.2,.1]]) {
    assert.deepEqual(cue(`[focusout(duration=${first},type="lbg",from=1,to=0,duration=${final},block=true)]`),
      { kind:'focus', target:'lbg', amountFrom:1, amount:0, duration:final, block:true });
  }
  for (const duration of [35,50]) {
    assert.deepEqual(cue(`[BackgroundTween(duration=2,xFrom=50,xTo=0,duration=${duration},block=false)]`),
      { kind:'pan', xFrom:50, x:0, duration });
  }
  assert.deepEqual(cue('[CameraShake(duration=0.3,xstrength=20,ystrength=20,ystrength=40,block=false)]'),
    { kind:'shake', duration:.3, x:20, y:40 });
});

test('unknown commands, aliases, arbitrary sources and malformed values never become playable references', () => {
  for (const line of [
    '[Video(res="video/private.mp4")]', '[PlaySound(key="$missing")]', '[PlayMusic(key="$invalid")]',
    '[PlayMusic(key="https://example.org/music")]', '[PlaySound(key="Sound_Beta_2/../escape")]',
    '[name="Speaker"] [PlayMusic(key="$babel_loop")]', '[CharacterAction(name="left", type="unknown")]',
    '[MusicVolume(volume=Infinity)]', '[CameraEffect(effect="url(...)")]',
  ]) assert.equal(read(line), undefined, line);
});

test('reader scene cues preserve timed curtains, focus, effects and clear operations', () => {
  assert.deepEqual(cue('[curtain(direction = 2,fillfrom = 1,fillto = 0.4, fadetime=4.5)]'),
    { kind:'curtain', direction:2, amountFrom:1, amount:.4, duration:4.5 });
  assert.deepEqual(cue('[curtain]'), { kind:'curtain', duration:.4 });
  assert.deepEqual(cue('[focusout(duration=1, type="bg", from=0, to=1, block=true)]'),
    { kind:'focus', target:'bg', duration:1, block:true, amountFrom:0, amount:1 });
  assert.deepEqual(cue('[CameraEffect(effect="Chaos",from="chaos_none",to="chaos_hard",fadetime=2,keep=true)]'),
    { kind:'filter', effect:'chaos', duration:2, amount:1, amountFrom:0 });
  assert.deepEqual(cue('[CameraEffect(effect="Colorinverse", keep=false)]'),
    { kind:'filter', effect:'colorinverse', amount:0 });
  assert.deepEqual(cue('[bgeffect(name="$eb_signalInterference",layer=2)]'),
    { kind:'ambient', layer:2, motif:'signalinterference' });
  assert.deepEqual(cue('[bgeffect(layer=2)]'), { kind:'ambient', layer:2 });
  assert.deepEqual(cue('[effect(name="$e_spark_02_mid",x=30,y=40,layer=5,roz=18,delay=0.07)]'),
    { kind:'impact', motif:'spark_02_mid', x:30, y:40, layer:5, rotation:18, delay:.07 });
  for (const source of ['[bgeffect(name="https://invalid")]', '[effect(name="$e_../bad")]',
    '[curtain(direction=8,fillto=1)]', '[focusout(type="foo",to=1)]']) assert.equal(read(source), undefined);
});

test('delays span scene changes and invisible text rows, then reset on readable text', async () => {
  const { storyClock } = await import('../imports/story-cues.mjs');
  const time = storyClock();
  const parse = line => time(line, read(line));
  parse('[Delay(time=1.5)]');
  parse('[Background(image="sky")]');
  parse('[Sticker(id="st1")]');
  parse('[animtext(id="at1")]<p=1>Place</>');
  parse('[Delay(time=0.5)]');
  assert.equal(parse('[PlaySound(key="$footsteps",delay=.2)]').at, 2);
  assert.equal(parse('[CameraShake(duration=1)]').at, 2);
  parse('[name="A"]Something');
  assert.equal(parse('[CameraShake(duration=1)]').at, undefined);
});

test('Il Siracusano resolves its missing SMG sound without guessing aliases or touching music', () => {
  assert.deepEqual(cue('[PlaySound(key="$p_atk_smg_n")]'), { kind:'sound', key:'p_atk_smg_n' });
  assert.deepEqual(cue('[PlaySound(key="$p_atk_smg_n", volume=0.9,delay=1)]'),
    { kind:'sound', key:'p_atk_smg_n', volume:0.9, delay:1 });
  assert.equal(read('[PlayMusic(key="$p_atk_smg_n")]'), undefined);
  assert.equal(read('[PlaySound(key="$p_atk_smg_unknown")]'), undefined);
  const updated = storyCues({ p_atk_smg_n:'Sound_Beta_2/Player/p_atk/explicit' });
  assert.equal(updated('[PlaySound(key="$p_atk_smg_n")]').key, 'explicit');
});

test('Broca uses only the matching EN friend music pair, preserving future alias definitions', () => {
  const variables = { friend_intro:'Sound_Beta_2/Music/act11d0d0/m_sys_friend_intro',
    friend_loop:'Sound_Beta_2/Music/act11d0d0/m_sys_friend_loop' };
  const line = '[playMusic(intro="$sys_friend_intro", key="$sys_friend_loop", volume=0.4)]';
  const parse = storyCues(variables);
  assert.deepEqual(JSON.parse(JSON.stringify(parse(line))),
    {kind:'music',key:'m_sys_friend_loop',intro:'m_sys_friend_intro',loop:true,volume:0.4});
  assert.equal(parse(line.replace('playMusic','playSound')),undefined);
  assert.equal(parse(line.replace('sys_friend_intro','other')),undefined);
  assert.equal(storyCues({...variables,friend_intro:'Sound_Beta_2/Music/m_other_intro'})(line),undefined);
  assert.equal(storyCues({...variables,sys_friend_loop:'Sound_Beta_2/Music/m_fixed_loop'})(line).key,'m_fixed_loop');
});

test('slider transitions retain direction and duration independently from opacity', () => {
  for (const inverse of [false, true]) {
    const fade = cue('[Blocker(a=1, style = "slider", inverse = ' + inverse + ', fadetime=2)]');
    assert.deepEqual(fade, { kind:'fade', style:'slider', inverse, color:'#000000', opacity:1, duration:2, block:false });
  }
});

test('omitted blocker values, gradients, authored shake parameters and mirrored effects round trip', () => {
  assert.deepEqual(cue('[Blocker(block=true)]'), { kind:'fade', color:'#000000', opacity:1, duration:.4 });
  assert.equal(cue('[Blocker(image="blocker_movi")]').image, 'images/blocker_movi.png');
  assert.equal(cue('[Blocker(image="../unsafe")]').image, undefined);
  assert.equal(cue('[curtain(direction=3,fillto=1,grad=true)]').gradient, true);
  assert.deepEqual(cue('[CameraShake(vibrato=20, randomness=70, fadeout=false)]'),
    { kind:'shake', vibrato:20, randomness:70, fadeout:false });
  assert.deepEqual(cue('[CameraShake(vibrato=30, randomness=90, fadeout=true)]'), { kind:'shake' });
  assert.equal(cue('[CharacterAction(name="lfte",type="exit",direction="left")]').exit, 'left');
  assert.equal(cue('[charslot(slot="m",action="shakemove")]').action, 'shake');
  assert.equal(cue('[focusout(type="cgitem",id="cgitem_72_i04_2",to=0)]').focusId, 'cgitem_72_i04_2');
  assert.equal(cue('[Effect(name="$e_emoji_blackline",flip=2)]').flipY, true);
});

test('blocker duration and the decision to hold the script are independent', () => {
  const black = { kind:'fade', color:'#000000', opacity:1 };
  assert.deepEqual(cue('[Blocker]'), { ...black, duration:.4, block:false });
  assert.deepEqual(cue('[Blocker(a=0, r=0, g=0, b=0, block=true)]'),
    { ...black, opacity:0, duration:.4 });
  for (const duration of [20, 40]) {
    assert.deepEqual(cue(`[Blocker(a=0.4, r=0, g=0, b=0, fadetime=${duration})]`),
      { ...black, opacity:.4, duration, block:false });
  }
  assert.deepEqual(cue('[Blocker(isblock=true,duration=2)]'), { ...black, duration:2 });
  assert.deepEqual(cue('[Blocker(block=0,duration=2)]'), { ...black, duration:2, block:false });
  assert.deepEqual(cue('[Blocker(fadetime=0,block=true)]'), { ...black, duration:0 });
  assert.deepEqual(cue('[Blocker(fadetime=0,delay=1)]'), { ...black, duration:0, delay:1, block:false });
  for (const field of ['fadetime=', 'duration=bad']) {
    assert.deepEqual(cue(`[Blocker(${field},block=true)]`), black);
  }
});

test('a curtain clear never holds the script, and instant focus changes do not acquire a wait', () => {
  assert.deepEqual(cue('[Curtain(block=true)]'), { kind:'curtain', duration:.4 });
  assert.deepEqual(cue('[Curtain(block=true,fadetime=2)]'), { kind:'curtain', duration:2 });
  assert.deepEqual(cue('[Curtain(block=true,direction=0,fillto=.5)]'),
    { kind:'curtain', duration:.4, direction:0, amount:.5, block:true });
  assert.deepEqual(cue('[Curtain(block=true,direction=0,fillto=1,fadetime=0)]'),
    { kind:'curtain', duration:0, direction:0, amount:1 });
  assert.deepEqual(cue('[FocusOut(type="bg",to=.5,block=true)]'),
    { kind:'focus', target:'bg', amount:.5, duration:0 });
  for (const command of ['ImageTween','BackgroundTween','LargeBGTween']) {
    assert.deepEqual(cue(`[${command}(xTo=35,block=true)]`), { kind:'pan', x:35, duration:0 });
  }
});

test('blocker start tint, blocking overrides, easing and curtain alpha survive the importer', () => {
  assert.deepEqual(cue('[Blocker(afrom=0.4,rfrom=14,gfrom=96,bfrom=15,initr=2,r=1,g=1,b=1,a=0.6,fadetime=2,ease="InOutCubic",block=false)]'),
    { kind:'fade', colorFrom:'#0e600f', color:'#ffffff', initR:2, opacityFrom:.4, opacity:.6, duration:2, ease:'inoutcubic', block:false });
  assert.deepEqual(cue('[curtain(direction=4,fillfrom=.2,fillto=.2,afrom=.5,ato=0,grad=false,block=true,duration=2)]'),
    { kind:'curtain', direction:4, amountFrom:.2, amount:.2, gradient:false, opacityFrom:.5, opacity:0, block:true, duration:2 });
  assert.deepEqual(cue('[curtain(fadetime=1)]'), { kind:'curtain', duration:1 });
  assert.equal(cue('[curtain(direction=4,fillto=.3,a=0)]').opacity, 0);
  assert.equal(cue('[blocker(ease="url(bad)",initr=900,rfrom=100,gfrom=1)]').ease, undefined);
  assert.equal(cue('[ImageTween(duration=60,ease="OutQuad",block=false)]').ease, 'outquad');
});

test('ambient motion and perspective parameters retain both endpoints and independent fade times', () => {
  assert.deepEqual(cue('[bgeffect(name="$eb_glow_l",layer=1,x=-30,y=200,xto=0,yto=0,movetime=3,fade=true,fadetime=.5,delay=1)]'),
    { kind:'ambient', motif:'glow_l', layer:1, x:-30, y:200, xTo:0, yTo:0, moveTime:3, fadeEffect:true, duration:.5, delay:1 });
  assert.deepEqual(cue('[Effect(name="$e_fist_hit_01",layer=3,x=50,xTo=100,ypos=300,movetime=.3,z=-33,rox=11,roy=170,roz=-150,yScale=1,flip=3)]'),
    { kind:'impact', motif:'fist_hit_01', layer:3, x:50, xTo:100, y:300, moveTime:.3, z:-33,
      rotationX:11, rotationY:170, rotation:-150, scaleY:1, flip:true, flipY:true });
  assert.deepEqual(cue('[bgeffect(fade=true,fadetime=1.2,layer=2)]'), { kind:'ambient', layer:2, duration:1.2, fadeEffect:true });
});

test('an unaddressed jump is a cast action, while an invalid named slot remains invalid', () => {
  assert.deepEqual(cue('[characteraction(type="jump",ypos=-75,power=0,times=4,fadetime=.1,block=true)]'),
    { kind:'actor', action:'jump', groupJump:true, y:-75, power:0, times:4, duration:.1, block:true });
  assert.deepEqual(cue('[characteraction(type="jump",ypos=75,power=5,times=4,fadetime=.5,block=true)]'),
    { kind:'actor', action:'jump', groupJump:true, y:75, power:5, times:4, duration:.5, block:true });
  assert.equal(read('[characteraction(type="jump",name="nobody")]'), undefined);
  assert.equal(read('[characteraction(type="move",xpos=20)]'), undefined);
});

test('camera moves preserve each scale axis and omitted durations cut immediately', () => {
  assert.deepEqual(cue('[ImageTween(xScaleFrom=1.6,yScaleFrom=1.4,xScaleTo=1.4,yScaleTo=1.4,duration=.5)]'),
    { kind:'pan', zoomFrom:1.6, scaleYFrom:1.4, zoom:1.4, duration:.5 });
  assert.deepEqual(cue('[backgroundTween(xScaleFrom=1.2,yScaleFrom=1.3,xScaleTo=1.3,yScaleTo=1.2,duration=20)]'),
    { kind:'pan', zoomFrom:1.2, scaleYFrom:1.3, zoom:1.3, scaleY:1.2, duration:20 });
  assert.deepEqual(cue('[ImageTween(xScaleTo=1.2,yScaleTo=1.1,block=true)]'),
    { kind:'pan', zoom:1.2, scaleY:1.1, duration:0 });
  assert.deepEqual(cue('[CameraEffect(effect="Grayscale",initamount=0,amount=1,block=true)]'),
    { kind:'filter', effect:'grayscale', amountFrom:0, amount:1, block:true });
  assert.equal(cue('[BackgroundTween(duration=2,xFrom=50,xTo=0,duration=35)]').duration, 35);
  assert.equal(cue('[focusout(duration=.5,type="lbg",from=1,to=0,duration=.1,block=true)]').duration, .1);
});
