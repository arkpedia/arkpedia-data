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
});

test('camera, fade, filter and portrait directives keep source values in script coordinates', () => {
  assert.deepEqual(cue('[CameraShake(duration=0.5, xstrength=10, ystrength=12, vibrato=15, block=false)]'),
    { kind:'shake', duration:0.5, x:10, y:12 });
  assert.deepEqual(cue('[ImageTween(xFrom=-100, yFrom=-50, xTo=0, yTo=0, xScaleFrom=1.3, xScaleTo=1, duration=35)]'),
    { kind:'pan', xFrom:-100, yFrom:-50, x:0, y:0, zoomFrom:1.3, zoom:1, duration:35 });
  assert.deepEqual(cue('[Blocker(a=0, afrom=1, r=255, g=96, b=15, fadetime=0.2)]'),
    { kind:'fade', color:'#ff600f', opacity:0, opacityFrom:1, duration:0.2 });
  assert.equal(cue('[blocker(a=1,r=1,g=1,b=1)]').color, '#ffffff');
  assert.deepEqual(cue('[CameraEffect(effect="Grayscale", fadetime=18, initamount=1, amount=0)]'),
    { kind:'filter', effect:'grayscale', amountFrom:1, amount:0, duration:18 });
  assert.deepEqual(cue('[CharacterAction(name="middle", type="jump", power=5, times=2, fadetime=0.3)]'),
    { kind:'actor', slot:'m', action:'jump', power:5, times:2, duration:0.3 });
  assert.deepEqual(cue('[charslot(slot = "r", posfrom = "200,-10", posto = "0,0", afrom=0, ato=1, duration=1)]'),
    { kind:'actor', slot:'r', action:'move', xFrom:200, yFrom:-10, x:0, y:0, opacityFrom:0, opacity:1, duration:1 });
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
  assert.deepEqual(cue('[curtain]'), { kind:'curtain' });
  assert.deepEqual(cue('[focusout(duration=1, type="bg", from=0, to=1, block=true)]'),
    { kind:'focus', target:'bg', duration:1, amountFrom:0, amount:1 });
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
