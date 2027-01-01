import assert from 'node:assert/strict';
import test from 'node:test';
import { storyCues } from '../imports/story-cues.mjs';
import { storyRepairs } from '../imports/story-repairs.mjs';
import { storySource } from '../imports/story-source.mjs';

const read = storyCues({
  d_avg_rainheavy_loop:'Sound_Beta_2/AVG/d_avg_rainheavy_loop',
  d_avg_makesoup:'Sound_Beta_2/AVG/d_avg_makesoup',
  d_gen_walk_n:'Sound_Beta_2/AVG/d_gen_walk_n',
  runsand:'Sound_Beta_2/AVG/d_gen_runsand',
  sheildimpact:'Sound_Beta_2/AVG/d_gen_sheildimpact',
  fightgeneral:'Sound_Beta_2/AVG/d_gen_fightgeneral',
  p_imp_sword_n:'Sound_Beta_2/Player/p_imp/p_imp_sword_n',
});

function replay(path, rows, pictures = new Set()) {
  const seen = [];
  const source = storySource([...rows, 'Next'].join('\r\n'), path, pictures, undefined, read, row => seen.push(row));
  assert.ok(!JSON.stringify(source).includes('"repair"'));
  return { ...source, seen, edits:seen.filter(row => row.repair), actions:Object.values(source.cues).flat() };
}

test('the repeated Mr. Nothing exit restores a wait without moving a text or choice address', () => {
  const path = 'activities/act16d5/level_act16d5_05_end';
  const exit = wait => [
    '[Blocker(a=0, r=255, g=255, b=255, fadetime=0.3, block=true)]', wait,
    '[characteraction(name="left", type="move", xpos=-100,ypos=50, fadetime=1, block=true)]',
    '[Character(name="char_empty", name2="char_455_nothing_1#5",fadetime=0.5)]',
    '[delay(time=2)]', '[Character(name2="avg_npc_141#1")]',
  ];
  const earlier = exit('[delay(time=0.7)]'), later = exit('[delay]');
  for (const prefix of [[], ['[Decision(options="A;B",values="1;2")]', '[Predicate(references="1")]', 'A', '[Predicate(references="1;2")]']]) {
    const raw = [...earlier, 'Before', ...prefix, ...later];
    const { edits, actions, text } = replay(path, raw);
    assert.equal(edits.length, 1);
    assert.equal(edits[0].line, '[delay]');
    assert.equal(edits[0].command, earlier[1]);
    assert.equal(edits[0].row, raw.indexOf('[delay]') + 1);
    assert.deepEqual(actions.filter(x => x.kind === 'actor').map(x => [x.at,x.duration,x.block]), [[.7,1,true],[.7,1,true]]);
    assert.equal(actions.at(-1).at, 2.7);
    assert.equal(text, replay('demo', raw).text.replace('[delay]', earlier[1]));
  }
  assert.equal(replay(path, later).edits.length, 0);
  assert.equal(replay(path, [...earlier, ...later.slice(0,-1)]).edits.length, 0);
  assert.equal(replay(path, [...earlier, ...exit('[delay(time=1)]')]).edits.length, 0);
});

test('the Seaborn entrance follows the quake and the same wait as the later walk', () => {
  const path = 'activities/act17side/level_act17side_10_end';
  const quake = [
    '[CameraShake(duration=3, xstrength=10, ystrength=12, vibrato=30, randomness=90, fadeout=true, block=false)]',
    '[character(fadetime=0)]',
    '[Background(image="27_g23_goldenboat_pass",screenadapt="coverall")]',
    '[Blocker(a=0, r=0, g=0, b=0, fadetime=1, block=true)]',
  ];
  const walk = [
    '[PlaySound(key="$d_gen_walk_n")]', '[Character(name="avg_npc_455_1#1$1",fadetime=1)]',
    '[delay(time=1)]', '[name="Seaborn"] Line',
  ];
  const raw = [...quake,'[delay]',...walk,'[delay(time=2)]',...walk];
  const { edits, actions, text } = replay(path, raw);
  assert.equal(edits[0].repair,'seabornEntranceWait');
  assert.equal(edits[0].at,2);
  assert.equal(text,replay('demo',raw).text.replace('[delay]','[delay(time=2)]'));
  const sounds = actions.filter(x => x.kind === 'sound');
  assert.deepEqual(sounds.map(x => x.at), [2,2]);
  assert.equal(actions.find(x => x.kind === 'shake').duration, actions.find(x => x.kind === 'fade').duration + sounds[0].at);
  assert.equal(replay(path,raw.slice(1)).edits.length,0);
  assert.equal(replay(path,raw.slice(0,-1)).edits.length,0);
  assert.equal(replay(path,[...raw,'[delay]']).edits.length,0);
});

test('the detached Breeze fade shares a single cast stage and preserves both explicit waits', () => {
  const path = 'obt/memory/story_breeze_1_1';
  const rows = ['[delay(time=1)]','[character(name="char_empty")]','[fadetime=1.5]','[delay(time=1)]','[playsound(key="$runsand")]'];
  const { actions, edits, text } = replay(path, rows);
  assert.deepEqual(edits.map(x => [x.row,x.textIndex,x.repair]),[[2,1,'breezeExit'],[3,1,'breezeExit']]);
  assert.equal(edits[0].stage, edits[1].stage);
  assert.equal(actions[0], edits[1].stage);
  assert.deepEqual(actions.map(x => [x.kind,x.at,x.duration]), [['scene',1,1.5],['sound',2,undefined]]);
  assert.equal(actions[0].plane, 'cast');
  assert.equal(text,'[delay(time=1)]\n[delay(time=1)]\nNext');
  assert.equal(replay(path,rows.slice(1)).edits.length,0);
  assert.equal(replay(path,[rows[0],'[character(fadetime=1)]',...rows.slice(2)]).edits.length,0);
  const masked = replay(path,['[character(name="char_003_kalts_1",blackstart=0.2,blackend=0.7)]',...rows]);
  assert.ok(masked.actions.some(x => x.kind === 'tableau'));
  assert.equal(masked.edits[1].stage, masked.edits[0].stage);
});

test('unmatched waits, empty instructions and detached fields stay visible to the audit', () => {
  const raw = ['[delay]','[Delay(time=-0.5)]','[]','[duration]','[fadetime=1.5]','[SoundVolume( channel="bgs",fadetime=2)]'];
  const { edits, seen, actions } = replay('demo',raw);
  assert.deepEqual(edits,[]);
  assert.deepEqual(actions,[]);
  assert.deepEqual(seen.slice(0,-1).map(x => x.command),raw);
});

test('reviewed bare and negative waits retain the text address and never change elapsed time', () => {
  const examples = [
    ['activities/act13side/level_act13side_02_beg', '[delay(time=-0.5)]', '[Character(name="avg_npc_064_weapon_1#4")]'],
    ['activities/act15side/level_act15side_09_beg', '[delay]', '[Dialog]'],
    ['activities/act18d0/level_act18d0_01_beg', '[delay(time=-0.6)]', '[dialog]'],
    ['activities/act18side/level_act18side_05_end', '[Delay]', '[Character(name="avg_npc_488_1$1")]'],
    ['activities/act22side/level_act22side_07_end', '[delay(time=-0.4)]', '[Image(image="34_i02",screenadapt="coverall",block=true)]'],
    ['activities/act38side/level_act38side_07_end', '[delay]', '[name="Texas"] Speech'],
    ['activities/act8mini/level_act8mini_st02', '[delay]', '[Blocker(a=1, r=0, g=0, b=0, fadetime=1, block=true)]'],
    ['obt/main/level_main_10-03_beg', '[delay]', '[dialog]'],
    ['obt/main/level_main_14-10_end', '[Delay]', '[charslot]'],
    ['obt/main/level_main_05-02_beg', '[Delay]', '[Character(name="char_136_hsguma",name2="char_010_chen_1#1",focus=2)]'],
  ];
  for (const [path, command, next] of examples) {
    const raw = ['[delay(time=1.25)]', '[Blocker(a=1,fadetime=0.3,block=true)]', command, next,
      '[delay(time=0.5)]', '[PlaySound(key="$runsand")]'];
    const { edits, actions, text, frames, cues } = replay(path, raw);
    assert.deepEqual(edits.map(e => [e.repair,e.row,e.line,e.textIndex,e.at]), [
      [command.includes('-') ? 'negativeDelay' : 'bareDelay',3,command,1,1.25],
    ]);
    assert.equal(text, replay('demo', raw).text.replace(command, '[delay(time=0)]'));
    assert.deepEqual(actions, replay('demo', raw.with(2,'')).actions);
    assert.equal(actions.find(c => c.kind === 'sound').at, next.startsWith('[name=') ? .5 : 1.75);
    const explicit = replay(path, raw.with(2,'[delay(time=0)]'));
    assert.deepEqual({ text, frames, cues }, { text:explicit.text, frames:explicit.frames, cues:explicit.cues });
    for (const changed of [raw.with(2,'[delay(time=2)]'), raw.with(3,'[Character(fadetime=1)]'), [...raw, command]]) {
      assert.equal(replay(path, changed).edits.length, 0);
    }
  }
});

test('empty controls do not borrow durations or invent an action for a following clear', () => {
  for (const [path, before, empty, after, reason] of [
    ['obt/main/level_st_14-03', '[name="Theresa\'s Phantom"] Line', '[duration]', '[charslot]', 'orphanDuration'],
    ['obt/memory/story_cement_1_1', '[dialog]', '[]', '[Blocker(a=0, r=0, g=0, b=0, fadetime=0, block=true)]', 'emptyInstruction'],
  ]) {
    const raw = ['[Character(name="char_003_kalts_1")]', 'Before', '[Delay(time=1)]', before, empty, after,
      '[Delay(time=2)]', '[PlaySound(key="$runsand")]'];
    const { edits, text, frames, cues } = replay(path, raw);
    assert.deepEqual(edits.map(e => [e.line,e.command,e.repair,e.ignored,e.cue,e.stage]), [
      [empty,empty,reason,true,undefined,undefined],
    ]);
    const omitted = replay(path, raw.with(4,''));
    assert.deepEqual({ text, frames, cues }, { text:omitted.text, frames:omitted.frames, cues:omitted.cues });
    assert.equal(replay(path, raw.with(3,'Changed')).edits.length, 0);
    assert.equal(replay(path, raw.with(5,'[dialog]')).edits.length, 0);
  }
});

test('the malformed zero-strength shake cannot obscure the shield impact or cancel the jump', () => {
  const path = 'activities/act15d0/level_act15d0_08_beg';
  const raw = [
    '[CameraShake(duration=0.5, xstrength=50, ystrength=50, vibrato=30, randomness=90, fadeout=true, block=false)]',
    '[PlaySound(key="$sheildimpact", volume=1)]',
    '[CameraShake(duration=, xstrength=0, ystrength=0, vibrato=0, randomness=0, fadeout=true, block=false)]',
    '[characteraction(name="right", type="jump", xpos=250, power=20, times=1, fadetime=1,block=true)]',
    '[Delay(time=1.5)]', '[Character(name="avg_npc_137#6")]',
  ];
  const { edits, actions, seen } = replay(path, raw);
  assert.deepEqual(edits.map(e => [e.row,e.repair,e.ignored,e.command]), [[3,'emptyShake',true,raw[2]]]);
  assert.deepEqual(actions.map(c => [c.kind,c.duration,c.at]), [
    ['shake',.5,undefined], ['sound',undefined,undefined], ['actor',1,undefined], ['scene',undefined,1.5],
  ]);
  assert.deepEqual([actions[0].x,actions[0].y,actions[2].action,actions[2].block], [50,50,'jump',undefined]);
  assert.equal(seen.find(row => row.row === 4).overlap.wait,1.5);
  assert.equal(actions[1].key,'d_gen_sheildimpact');
  for (const changed of [raw.slice(1), raw.with(2,'[CameraShake(stop=true)]'),
    raw.with(2,raw[2].replace('duration=,','duration=0,')), raw.with(3,'[Dialog]')]) {
    const other = replay(path, changed);
    assert.equal(other.edits.length,0);
    assert.ok(other.actions.some(c => c.kind === 'shake' && c.duration !== .5));
  }
});

test('one transparent reset is immediate, the other cast swap closes before the sword strike', () => {
  const reset = [
    '[Dialog]', '[Blocker(a=0, r=0, g=0, b=0, fadetime=, block=true)]',
    '[Blocker(a=1, r=0, g=0, b=0, fadetime=2, block=true)]',
  ];
  const scene = 'activities/act16d5/level_act16d5_04_beg';
  const first = replay(scene,reset);
  assert.equal(first.edits[0].repair,'instantReveal');
  assert.deepEqual(first.actions.map(c => [c.opacity,c.duration]), [[0,0],[1,2]]);
  assert.equal(replay(scene,reset.slice(1)).edits.length,0);
  const strike = [
    '[Blocker(a=, r=0,g=0, b=0, fadetime=0.3, block=true)]',
    '[Character]', '[Character(name="avg_npc_453_1#1$1")]',
    '[CameraShake(duration=0.3, xstrength=10, ystrength=12, vibrato=30, randomness=20,fadeout=true, block=false)]',
    '[playsound(key="$p_imp_sword_n")]',
    '[Blocker(a=0, r=0, g=0, b=0, fadetime=0,block=true)]',
  ];
  const path = 'activities/act17side/level_act17side_01_end';
  const second = replay(path,strike);
  assert.equal(second.edits[0].repair,'closeBeforeStrike');
  assert.deepEqual(second.actions.filter(c => c.kind === 'fade').map(c => [c.opacity,c.duration]), [[1,.3],[0,0]]);
  assert.deepEqual(second.actions.map(c => c.kind), ['fade','scene','scene','shake','sound','fade']);
  assert.equal(replay(path,strike.slice(0,-1)).edits.length,0);
  assert.equal(replay(path,strike.with(0,strike[0].replace('a=,','a=0.2,'))).edits.length,0);
});

test('blank optional coordinates and local sound offsets preserve each usable action', () => {
  const move = [
    '[PlaySound(key="$d_avg_land_impact")]',
    '[Characteraction(name="left",type="move",xpos=100,ypos=,fadetime=0.5,isblock=false)]',
    '[Blocker(a=0, r=255, g=255, b=255, fadetime=0.5, block=true)]',
  ];
  const hit = [
    '[delay(time=0.6)]',
    '[CameraShake(duration=0.2, xstrength=28, ystrength=26, vibrato=30, randomness=90, fadeout=true, block=false)]',
    '[PlaySound(key="$fightgeneral",delay=,volume=0.6)]',
    '[delay(time=0.21)]', '[PlaySound(key="$runsand")]',
  ];
  const blades = [
    '[Effect(name="$e_bladeline_01_large",x = -300, y = -200, rox = 30, roy = 30, roz = 10, layer = 1,delay=0.1)]',
    '[Effect(name="$e_bladeline_01_large",x = 300, y = , rox = 130, roy = 130, roz = 210, layer = 2,delay=0.5)]',
    '[Effect(name="$e_bladeline_01_large", layer = 3,delay=0.7)]',
  ];
  const still = [
    '[Image(image="avg_8_19",x=, y=0, xScale=1, yScale=1, fadetime=0)]',
    '[Blocker(a=0, fadetime=1.5, block=true)]', '[Character]',
    '[ImageTween(xScaleFrom=1, yScaleFrom=1, xScaleTo=1, yScaleTo=1, duration=15, block=false)]',
  ];
  const art = new Set(['images/avg_8_19.png']);
  function guarded(path, rows, reason) {
    const scene = replay(path, rows, art);
    assert.deepEqual(scene.edits.map(e => e.repair), [reason]);
    assert.doesNotMatch(scene.edits[0].command, /=\s*,/);
    assert.equal(replay(path,rows.slice(1),art).edits.length,0);
    assert.equal(replay('demo',rows,art).edits.length,0);
    return scene;
  }
  const actor = guarded('activities/act24side/level_act24side_05_end',move,'horizontalMove').edits[0].cue;
  assert.deepEqual([actor.slot,actor.x,actor.y,actor.relative,actor.duration], ['l',100,undefined,true,.5]);
  const impact = guarded('activities/act28side/level_act28side_st01',hit,'immediateHit');
  assert.deepEqual(impact.actions.map(c => [c.kind,c.at,c.delay]), [['shake',.6,undefined],['sound',.6,undefined],['sound',.81,undefined]]);
  assert.equal(impact.edits[0].cue.volume,.6);
  const blade = guarded('obt/main/level_main_11-15_beg',blades,'centeredBlade').edits[0].cue;
  assert.deepEqual([blade.x,blade.y,blade.layer,blade.delay,blade.rotationX,blade.rotationY,blade.rotation], [300,undefined,2,.5,130,130,210]);
  const image = guarded('obt/main/level_st_08-06',still,'centeredImage');
  assert.deepEqual([image.frames[1].bg,image.frames[1].crop,image.actions.at(-1).duration], ['images/avg_8_19.png',undefined,15]);
});

test('the final center focus agrees with both following portraits before any wait', () => {
  const path = 'activities/act49side/level_act49side_03_beg';
  const slots = [
    '[charslot(slot = "m", name = "avg_npc_2128_1#1$1",focus="all",focus="m")]',
    '[charslot(slot = "l", name = "avg_npc_2135_1#1$1",posfrom="-100,0",posto="-100,0",focus="m", isblock=false)]',
    '[charslot(slot = "r", name = "avg_npc_2135_1#1$1",posfrom="100,0",posto="100,0",focus="m",duration=1)]',
  ];
  const { frames, edits } = replay(path,[...slots, '[delay(time=0.2)]']);
  assert.deepEqual(edits.map(e => [e.repair,e.command]), [['centerFocus',slots[0].replace('focus="all",','')]]);
  assert.equal(frames[1].focus,'m');
  assert.equal(replay(path,slots.slice(0,-1)).edits.length,0);
  assert.equal(replay(path,slots.with(1,slots[1].replace('focus="m"','focus="l"'))).edits.length,0);
});

test('only the two matching silent loops inherit an estimated gain from their own events', () => {
  for (const [path, key, channel, counterpart, expected] of [
    // level_act38side_05_beg:447-448
    ['activities/act38side/level_act38side_07_end','d_avg_rainheavy_loop','bgs',
      ['[playsound(key="$d_avg_rainheavy_loop", loop=true, channel="bgs",volume=0)]',
        '[SoundVolume(volume=0.7, channel="bgs",fadetime=2)]'],.7],
    // level_act40side_06_end:393-394
    ['activities/act40side/level_act40side_01_beg','d_avg_makesoup','a',
      ['[PlaySound(key="$d_avg_makesoup", volume=0, loop=true, channel="m")]',
        '[SoundVolume(volume=0.5, channel="m",fadetime=2)]'],.5],
  ]) {
    const sound = '[playsound(key="$' + key + '", loop=true, channel="' + channel + '",volume=0)]';
    const volume = '[SoundVolume( channel="' + channel + '",fadetime=2)]';
    const { edits, actions } = replay(path,['[Delay(time=1)]',sound,volume]);
    const [start, ramp] = counterpart.map(read);
    assert.deepEqual([start.key,start.loop,start.volume,ramp.volume,ramp.fade],[key,true,0,expected,2]);
    assert.equal(start.channel,ramp.channel);
    assert.deepEqual(actions.map(x => [x.kind,x.volume,x.channel,x.at]),[['sound',0,channel,1],['soundVolume',expected,channel,1]]);
    assert.equal(edits[0].cue.fade,ramp.fade);
    assert.equal(read(volume),undefined);
    assert.equal(storyRepairs(path,[sound,volume],new Set(),storyCues({})).size,0);
    assert.equal(storyRepairs(path,[sound,volume],new Set(),storyCues({[key]:'Sound_Beta_2/AVG/other'})).size,0);
    for (const rows of [[sound.replace('volume=0','volume=1'),volume],[sound,'[Delay(time=1)]',volume],
      [sound,volume.replace(' channel','volume=0.9, channel')],[sound,volume,volume]]) {
      assert.equal(replay(path,rows).edits.length,0);
    }
    assert.equal(replay('demo',[sound,volume]).edits.length,0);
  }
});

test('the Asbestos envelope follows a new one-shot only after the earlier loop stopped', () => {
  const path = 'obt/memory/story_asbest_1_1';
  const history = ['[playsound(key="$runsand", loop=true, channel="bgs")]','[StopSound(channel="bgs", fadetime=0)]'];
  const shot = ['[playsound(key="$runsand")]','[SoundVolume(channel="bgs",volume=2, fadetime=0.2)]'];
  const { actions, edits } = replay(path,[...history,'Before',...shot]);
  assert.equal(edits.length,1);
  const [sound,volume] = actions.slice(-2);
  assert.deepEqual([sound.key,sound.channel,sound.loop,volume.channel,volume.volume,volume.fade],['d_gen_runsand','bgs',undefined,'bgs',2,.2]);
  assert.equal(storyRepairs(path,[...history,...shot],new Set(),storyCues({})).size,0);
  for (const prior of [[],[history[0]],[...history,'[PlaySound(key="$runsand",channel=bgs,loop=true)]']]) {
    assert.equal(replay(path,[...prior,...shot]).edits.length,0);
  }
  assert.equal(replay(path,[...history,shot[0],'[delay(time=1)]',shot[1]]).edits.length,0);
});

test('paired black fades reopen the scene, and only the paired cast clear inherits its reverse duration', () => {
  const path = 'obt/main/level_main_06-09_end';
  const close = '[Blocker(a=1, a=1, r=0,g=0, b=0,fadetime=1, block=true)]';
  const open = '[Blocker(a=0, a=1, r=0,g=0, b=0,fadetime=1, block=true)]';
  const shot = '[Background(screenadapt="coverall", image="bg_indoor_f", width=1, height=1)]';
  const { actions } = replay(path,[close,shot,open,'One',close,open]);
  assert.deepEqual(actions.filter(x => x.kind === 'fade').map(x => x.opacity),[1,0,1,0]);
  assert.equal(replay(path,[close,'[Delay(time=1)]',open]).edits.length,0);
  const scene = 'obt/main/level_main_04-03_end';
  const fade = ['[Blocker(a=1, r=0, g=0, b=0, fadetime=, block=true)]','[Character(fadetime=0)]','[Blocker(a=0, fadetime=2, block=true)]'];
  assert.deepEqual(replay(scene,fade).actions.filter(x => x.kind === 'fade').map(x => x.duration),[2,2]);
  assert.equal(replay(scene,fade.slice(0,2)).edits.length,0);
});

test('five adjacent pans keep the freshly placed illustration, framing and timing', () => {
  const pairs = [
    ['activities/act14side/level_act14side_06_beg','24_i07',20,
      '[Image(image="24_i07",fadetime=1, xScaleFrom=1.7, yScaleFrom=1.7,x=490, y=-270)]',
      '[ImageTween(image="lungmen", fadetime=0.5, xScaleFrom=1.7, yScaleFrom=1.7, xScaleTo=1.5, yScaleTo=1.5, xTo=490, yTo=-400, duration=20)]'],
    ['activities/act50side/level_act50side_03_end','71_i02',20,
      '[Image(image="71_i02", fadetime=0, fadetime=1, xScale=1.1, yScale=1.1)]',
      '[ImageTween(image="24_i05", fadetime=1, xScaleFrom=1.1, yScaleFrom=1.1, xScaleTo=1, yScaleTo=1, duration=20)]'],
    ['activities/act15mini/level_act15mini_st05','40_i05',15,
      '[Image(image="40_i05", xScale=1.05, yScale=1.05,screenadapt="coverall")]',
      '[ImageTween(image="40_i01", xScaleFrom=1.05, yScaleFrom=1.05, xScaleTo=1, yScaleTo=1, duration=15)]'],
    ['obt/main/level_main_04-09_beg','avg_40_1',10,
      '[Image(image="avg_40_1",y=-50, fadetime=0, xScale=1.1, yScale=1.1)]',
      '[ImageTween(image="bg_0_guard",yto=0, xScaleTo=1, yScaleTo=1, duration=10)]'],
    ['obt/main/level_main_12-01_beg','37_i02',20,
      '[Image(image="37_i02", screenadapt="coverall",x=0,fadetime=0,block=false)]',
      '[ImageTween(image="37_i14", xScaleFrom=1.1, yScaleFrom=1.1, xScaleTo=1, yScaleTo=1,duration=20)]'],
  ];
  const inventory = new Set(['24_i07','71_i02','40_i05','avg_40_1','37_i02','24_i05','40_i01','37_i14'].map(id => 'images/'+id+'.png'));
  inventory.add('backgrounds/bg_0_guard.png');
  for (const [path,id,duration,shot,pan] of pairs) {
    const { frames, actions, edits, text } = replay(path,[shot,pan],inventory);
    assert.equal(text,'[Scene]\nNext');
    assert.equal(frames[1].bg,'images/'+id+'.png');
    assert.equal(actions.find(x => x.kind === 'pan').duration,duration);
    assert.equal(edits.at(-1).line,pan);
    assert.equal(edits.at(-1).command,id === '24_i07' ? pan.replace('image="lungmen", ','')
      : pan.replace(/image="[^"]+"/,'image="'+id+'"'));
    if (id === '71_i02') assert.equal(actions[0].duration,1);
    if (id === '24_i07') {
      assert.deepEqual(frames[1].crop,{x:490,y:-270,zoom:1.7});
      assert.equal(actions.filter(c => c.kind === 'scene').length,1);
      assert.deepEqual([actions[1].x,actions[1].y,actions[1].zoomFrom,actions[1].zoom], [490,-400,1.7,1.5]);
    }
    assert.equal(storyRepairs(path,[shot,pan],new Set()).size,0);
    assert.equal(storyRepairs(path,[shot,'[Wait]',pan],inventory).size,0);
    assert.equal(storyRepairs('demo',[shot,pan],inventory).size,0);
  }
  const [path,,,shot,pan] = pairs[0];
  for (const folder of ['images','backgrounds']) {
    const available = new Set([...inventory,folder+'/lungmen.png']);
    assert.equal(storyRepairs(path,[shot,pan],available).size,0);
    assert.equal(replay(path,[shot,pan],available).frames[1].bg,folder+'/lungmen.png');
  }
});

test('the 73_i20 dissolve uses the longer duration only with matching pans and holds', () => {
  const path = 'obt/main/level_st_17-04';
  const shots = [
    '[Image(image="73_i20", screenadapt="coverall", xScale=1.3, yScale=1.3, x=100, y=50, fadetime=1.5, fadetime=4)]',
    '[ImageTween(xFrom=100, xTo=0,yFrom=50, yTo=0, xScaleFrom=1.3, yScaleFrom=1.3, xScaleTo=1, yScaleTo=1, duration=60, block=false)]',
    '[Delay(time=4.5)]', 'One',
    '[Image(image="73_i24_2", screenadapt="coverall", xScale=1, yScale=1,fadetime=3)]',
    '[ImageTween(xScaleFrom=1, yScaleFrom=1, xScaleTo=1.1, yScaleTo=1.1, duration=80, block=false)]',
    '[Delay(time=3.5)]', 'Two',
    '[Image(image="73_i25_4", screenadapt="coverall", xScale=1.2, yScale=1.2, x=-100, y=0,fadetime=3)]',
    '[ImageTween(xFrom=-100, xTo=0, yTo=0, xScaleFrom=1.2, yScaleFrom=1.2, xScaleTo=1, yScaleTo=1, duration=60, block=false)]',
    '[Delay(time=3.5)]',
  ];
  const files = new Set(['images/73_i20.png','images/73_i24_2.png','images/73_i25_4.png']);
  const { edits, actions } = replay(path,shots,files);
  assert.equal(edits[0].stage.duration,4);
  assert.deepEqual(actions.filter(x => x.kind === 'pan').map(x => x.duration),[60,80,60]);
  for (const i of [2,6,10]) assert.equal(replay(path,shots.with(i,'[Delay(time=1)]'),files).edits.length,0);
});

test('paired crop and zoom fields preserve the original layer and select the specific composition', () => {
  const files = new Set(['images/27_i27.png','images/73_i02_1.png','images/73_i02_2.png','images/47_i06.png']);
  const close = replay('activities/act17side/level_act17side_st05',[
    '[Image(image="27_i27",x=50, y=50, xScale=1.8, yScale=1.8,x=100,y=-290,screenadapt="coverall")]', 'Close',
    '[Image(image="27_i27",x=50, y=50, xScale=1.1, yScale=1.1)]',
  ],files);
  assert.deepEqual(close.frames[1].crop,{x:100,y:-290,zoom:1.8});
  assert.deepEqual(close.frames[3].crop,{x:50,y:50,zoom:1.1});
  const zoom = replay('obt/main/level_main_17-01_beg',[
    '[Image(image="73_i02_1", xScale=1, yScale=1,screenadapt="coverall",fadetime=2)]', 'First',
    '[Image(image="73_i02_2", xScale=1, yScale=1,screenadapt="coverall",xScale=1.05,yScale=1.05,fadetime=4.5)]',
  ],files);
  assert.equal(zoom.frames[3].crop.zoom,1.05);
  const crossfade = replay('activities/act31side/level_act31side_02_end',[
    '[Image(image="47_i06", fadetime=0, xScale=1.6, yScale=1.6,screenadapt="coverall",x=200,y=-100,fadetime=3)]',
    '[ImageTween(xTo=0, duration=30)]','[Delay(time=4)]',
  ],files);
  assert.equal(crossfade.edits[0].stage.duration,3);
  assert.equal(crossfade.actions.at(-1).duration,30);
});

test('the masked entrance, right speaker, center focus and slash keep their companion fields', () => {
  const entrance = replay('obt/memory/story_glady_1_1',[
    '[character(name="char_003_kalts_1",blackstart=0.2,blackend=0.7,fadetime=1,block=true,fadetime=1.5)]', 'Masked',
    '[character(name="char_003_kalts_1",fadetime=1.5)]',
  ]);
  assert.equal(entrance.edits[0].stage.duration,1.5);
  assert.equal(entrance.edits[0].stage.block,true);
  assert.deepEqual(entrance.frames[0].mask.m,[.2,.7]);
  const path = 'activities/act43side/level_act43side_st01';
  const pair = [
    '[charslot(slot = "left", name = "avg_4191_tippi_1#5$1",focus="l",posfrom = "-100,0", posto = "-100,0",focus="r")]',
    '[charslot(slot = "right", name = "avg_npc_1831_1#3$1",focus="l",posfrom = "100,0", posto = "100,0",focus="r")]',
  ];
  assert.equal(replay(path,[...pair,'[name="Moira"] Line']).frames[0].focus,'r');
  assert.equal(replay(path,[...pair,'[name="Tippi"] Line']).edits.length,0);
  const mask = replay('activities/act42side/level_act42side_07_beg',[
    '[charslot(slot="l",name="avg_1041_angel2_1#9$5",action="zoom",poszoom="0.5,0.5",scale=1,duration=0,focus="m",bstart=0.2,bend=0.7,isblock=true)]',
    '[charslot(slot="l",afrom=0,ato=1,duration=1,focus="l,r",bstart=0.2,bend=0.7,focus="m",isblock=true)]',
    '[Dialog]', '[Dialog]', '[Delay(time=0.7)]', '[charslot(slot="l",afrom=1,ato=0,duration=0.3,focus="m")]',
  ]);
  assert.deepEqual(mask.edits.map(x => x.repair),['maskedFocus']);
  assert.equal(mask.edits[0].cue.block,true);
  assert.equal(mask.actions.some(x => x.kind === 'castFocus' && x.pair),false);
  const slash = replay('activities/act21side/level_act21side_06_end',[
    '[Effect(name="$e_slash_02_s",x = -50,y=-360,rox=40,roy=-80,rox=-80,layer = 2)]',
    '[Effect(name="$e_slash_02_l",x = 150,y=-260,roy=-80,rox=40,roz=-40,layer = 2)]',
  ]);
  assert.deepEqual(slash.actions.map(x => [x.rotationX,x.rotationY,x.rotation,x.layer]),[[40,-80,-80,2],[40,-80,-40,2]]);
});
