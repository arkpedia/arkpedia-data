// No positive duration survives in these ten commands. The following
// instruction identifies the reviewed boundary. A corrected interval or
// a repeated occurrence must not inherit the decision. Two other bare
// delays have scene evidence for a real wait and are handled below.
const noWait = new Map([
  ['activities/act13side/level_act13side_02_beg', ['[delay(time=-0.5)]', '[Character(name="avg_npc_064_weapon_1#4")]']],
  ['activities/act15side/level_act15side_09_beg', ['[delay]', '[Dialog]']],
  ['activities/act18d0/level_act18d0_01_beg', ['[delay(time=-0.6)]', '[dialog]']],
  ['activities/act18side/level_act18side_05_end', ['[Delay]', '[Character(name="avg_npc_488_1$1")]']],
  ['activities/act22side/level_act22side_07_end', ['[delay(time=-0.4)]', '[Image(image="34_i02",screenadapt="coverall",block=true)]']],
  ['activities/act38side/level_act38side_07_end', ['[delay]', '[name="Texas"]']],
  ['activities/act8mini/level_act8mini_st02', ['[delay]', '[Blocker(a=1, r=0, g=0, b=0, fadetime=1, block=true)]']],
  ['obt/main/level_main_10-03_beg', ['[delay]', '[dialog]']],
  ['obt/main/level_main_14-10_end', ['[Delay]', '[charslot]']],
  ['obt/main/level_main_05-02_beg', ['[Delay]', '[Character(name="char_136_hsguma",name2="char_010_chen_1#1",focus=2)]']],
]);

/**
 * Reviewed EN exceptions at ArknightsGamedata 40b8daff. These inferences
 * apply only to their specific scenes. Match the source and its evidence
 * since the branch audit filters unchosen lines before import. Upstream
 * corrections and unrelated uses of the same spelling take precedence.
 *
 * The audit sees both raw and repaired instructions. Nothing from this
 * review table, including the source locations, enters the reader package.
 */
export function storyRepairs(path, rows, pictures, readCue) {
  const changes = new Map();
  function set(i, repair, command, attached = false) {
    changes.set(i, { repair, command, attached });
  }
  function ignore(i, repair) {
    changes.set(i, { repair, command:rows[i], ignored:true });
  }
  function unique(command) {
    const i = rows.indexOf(command);
    return i === rows.lastIndexOf(command) ? i : -1;
  }
  function sequence(i, commands) {
    return i >= 0 && commands.every((command, n) => rows[i+n] === command);
  }
  // In four back-to-back Image/ImageTween pairs the pan names an
  // unrelated shot. With no intervening wait the reader otherwise
  // replaces the newly placed image before its first visible frame.
  function pan(reason, image, tween) {
    const i = unique(tween);
    if (i < 1 || rows[i-1] !== image) return;
    const name = /image="([\w-]+)"/.exec(image)[1];
    if (!pictures.has('images/' + name + '.png')) return;
    set(i, reason, tween.replace(/image="[\w-]+"/, 'image="' + name + '"'));
    return i;
  }

  const boundary = noWait.get(path);
  if (boundary) {
    const [command, next] = boundary;
    const i = unique(command);
    if (i >= 0 && rows[i+1]?.startsWith(next)) {
      // Keep the text row and the elapsed clock. Neither missing nor
      // negative time can rewind another cue or cancel a blocking hold.
      set(i, command.includes('-') ? 'negativeDelay' : 'bareDelay', '[delay(time=0)]');
    }
  }

  switch (path) {
    case 'obt/main/level_st_14-03': {
      // 290 is a field name with no value or target. Keep the next clear.
      const i = unique('[duration]');
      if (i > 0 && rows[i-1].startsWith('[name="Theresa\'s Phantom"]') && rows[i+1] === '[charslot]') {
        ignore(i, 'orphanDuration');
      }
      break;
    }
    case 'obt/memory/story_cement_1_1': {
      // 377 contains no instruction between the dialogue clear and fade.
      const i = unique('[]');
      if (i > 0 && rows[i-1] === '[dialog]' && rows[i+1] === '[Blocker(a=0, r=0, g=0, b=0, fadetime=0, block=true)]') {
        ignore(i, 'emptyInstruction');
      }
      break;
    }
    case 'activities/act15d0/level_act15d0_08_beg': {
      // 355–358. A second shake with no strength, vibration or duration
      // would hide the simultaneous shield impact for the default duration.
      // A zero-duration shake is a stop and would cancel the impact too.
      const i = unique('[CameraShake(duration=, xstrength=0, ystrength=0, vibrato=0, randomness=0, fadeout=true, block=false)]');
      if (sequence(i-2, [
        '[CameraShake(duration=0.5, xstrength=50, ystrength=50, vibrato=30, randomness=90, fadeout=true, block=false)]',
        '[PlaySound(key="$sheildimpact", volume=1)]',
      ]) && rows[i+1] === '[characteraction(name="right", type="jump", xpos=250, power=20, times=1, fadetime=1,block=true)]') {
        ignore(i, 'emptyShake');
      }
      break;
    }
    case 'activities/act16d5/level_act16d5_04_beg': {
      // 207–209. Already transparent. The same reset before a 2s close
      // explicitly takes zero time in act16d5_05_end:257 and _10_beg:190.
      const i = unique('[Blocker(a=0, r=0, g=0, b=0, fadetime=, block=true)]');
      if (i > 0 && rows[i-1] === '[Dialog]' && rows[i+1] === '[Blocker(a=1, r=0, g=0, b=0, fadetime=2, block=true)]') {
        set(i, 'instantReveal', rows[i].replace('fadetime=,', 'fadetime=0,'));
      }
      break;
    }
    case 'activities/act17side/level_act17side_01_end': {
      // 578–583. Close to black for the cast swap. The explicit instant
      // open exposes the following strike, including the red flash.
      const i = unique('[Blocker(a=, r=0,g=0, b=0, fadetime=0.3, block=true)]');
      if (i >= 0 && sequence(i+1, [
        '[Character]',
        '[Character(name="avg_npc_453_1#1$1")]',
        '[CameraShake(duration=0.3, xstrength=10, ystrength=12, vibrato=30, randomness=20,fadeout=true, block=false)]',
        '[playsound(key="$p_imp_sword_n")]',
        '[Blocker(a=0, r=0, g=0, b=0, fadetime=0,block=true)]',
      ])) set(i, 'closeBeforeStrike', rows[i].replace('a=,', 'a=1,'));
      break;
    }
    case 'activities/act24side/level_act24side_05_end': {
      // 391–393. Retain the +100 displacement and leave the other axis
      // alone. Do not start a vertical animation with an invented origin.
      const i = unique('[Characteraction(name="left",type="move",xpos=100,ypos=,fadetime=0.5,isblock=false)]');
      if (i > 0 && rows[i-1] === '[PlaySound(key="$d_avg_land_impact")]' &&
          rows[i+1] === '[Blocker(a=0, r=255, g=255, b=255, fadetime=0.5, block=true)]') {
        set(i, 'horizontalMove', rows[i].replace('ypos=,', ''));
      }
      break;
    }
    case 'activities/act28side/level_act28side_st01': {
      // 371–374. The hit shares the shake's beat, 0.6s after the first
      // hit. Preserve the next 0.21s interval separately.
      const i = unique('[PlaySound(key="$fightgeneral",delay=,volume=0.6)]');
      if (sequence(i-2, [
        '[delay(time=0.6)]',
        '[CameraShake(duration=0.2, xstrength=28, ystrength=26, vibrato=30, randomness=90, fadeout=true, block=false)]',
      ]) && rows[i+1] === '[delay(time=0.21)]') {
        set(i, 'immediateHit', rows[i].replace('delay=,', ''));
      }
      break;
    }
    case 'obt/main/level_main_11-15_beg': {
      // 377–382 are independent blade strikes. Retain all of layer 2's
      // authored axes and use the same vertical default as layer 3.
      const i = unique('[Effect(name="$e_bladeline_01_large",x = 300, y = , rox = 130, roy = 130, roz = 210, layer = 2,delay=0.5)]');
      if (i > 0 && rows[i-1].endsWith('layer = 1,delay=0.1)]') &&
          rows[i+1] === '[Effect(name="$e_bladeline_01_large", layer = 3,delay=0.7)]') {
        set(i, 'centeredBlade', rows[i].replace(' y = ,', ''));
      }
      break;
    }
    case 'obt/main/level_st_08-06': {
      // 1067–1070. Both axes stay at unit scale with no pan.
      const i = unique('[Image(image="avg_8_19",x=, y=0, xScale=1, yScale=1, fadetime=0)]');
      if (i >= 0 && sequence(i+1, [
        '[Blocker(a=0, fadetime=1.5, block=true)]',
        '[Character]',
        '[ImageTween(xScaleFrom=1, yScaleFrom=1, xScaleTo=1, yScaleTo=1, duration=15, block=false)]',
      ])) set(i, 'centeredImage', rows[i].replace('x=,', 'x=0,'));
      break;
    }
    case 'activities/act49side/level_act49side_03_beg': {
      // 416–418. Both flanking slots agree with the final focus on the
      // center portrait. Apply it before the still parser sees the pair.
      const i = unique('[charslot(slot = "m", name = "avg_npc_2128_1#1$1",focus="all",focus="m")]');
      if (i >= 0 && sequence(i+1, [
        '[charslot(slot = "l", name = "avg_npc_2135_1#1$1",posfrom="-100,0",posto="-100,0",focus="m", isblock=false)]',
        '[charslot(slot = "r", name = "avg_npc_2135_1#1$1",posfrom="100,0",posto="100,0",focus="m",duration=1)]',
      ])) set(i, 'centerFocus', rows[i].replace('focus="all",', ''));
      break;
    }
    case 'activities/act16d5/level_act16d5_05_end': {
      // 350-355 and 377-382 stage the same exit. The first occurrence
      // supplies the missing interval between the white flash and move.
      const i = unique('[delay]');
      const flash = '[Blocker(a=0, r=255, g=255, b=255, fadetime=0.3, block=true)]';
      const exit = [
        '[characteraction(name="left", type="move", xpos=-100,ypos=50, fadetime=1, block=true)]',
        '[Character(name="char_empty", name2="char_455_nothing_1#5",fadetime=0.5)]',
        '[delay(time=2)]',
        '[Character(name2="avg_npc_141#1")]',
      ];
      const wait = '[delay(time=0.7)]';
      if (i > 0 && rows[i-1] === flash && sequence(i+1, exit) &&
          rows.some((row,j) => j < i && row === flash && rows[j+1] === wait && sequence(j+2, exit))) {
        set(i, 'repeatedExitWait', wait);
      }
      break;
    }
    case 'activities/act17side/level_act17side_10_end': {
      // 302-310. A one-second blocking fade and the wait cover the
      // three-second quake. The same entrance on 461-465 gives the wait.
      const i = unique('[delay]');
      const wait = '[delay(time=2)]';
      function entrance(j) {
        return sequence(j, [
          '[PlaySound(key="$d_gen_walk_n")]',
          '[Character(name="avg_npc_455_1#1$1",fadetime=1)]',
          '[delay(time=1)]',
        ]) && rows[j+3]?.startsWith('[name="Seaborn"]');
      }
      if (sequence(i-4, [
        '[CameraShake(duration=3, xstrength=10, ystrength=12, vibrato=30, randomness=90, fadeout=true, block=false)]',
        '[character(fadetime=0)]',
        '[Background(image="27_g23_goldenboat_pass",screenadapt="coverall")]',
        '[Blocker(a=0, r=0, g=0, b=0, fadetime=1, block=true)]',
      ]) && entrance(i+1) && rows.some((row,j) => j > i && row === wait && entrance(j+1))) {
        set(i, 'seabornEntranceWait', wait);
      }
      break;
    }
    // Both loops start at zero and end with a named stop. Use the same
    // event's other entrance of that exact loop, also from 0 over 2s.
    // These are estimates. No volume is assumed for an arbitrary channel.
    case 'activities/act38side/level_act38side_07_end': {
      // level_act38side_05_beg:447-448, rain, bgs -> 0.7.
      const i = unique('[SoundVolume( channel="bgs",fadetime=2)]');
      if (i > 0 && rows[i-1] === '[playsound(key="$d_avg_rainheavy_loop", loop=true, channel="bgs",volume=0)]' &&
          readCue(rows[i-1])?.key === 'd_avg_rainheavy_loop') {
        set(i, 'rainEntrance', '[SoundVolume(volume=0.7, channel="bgs",fadetime=2)]');
      }
      break;
    }
    case 'activities/act40side/level_act40side_01_beg': {
      // level_act40side_06_end:393-394, soup, m -> 0.5. Keep this scene's
      // own channel a distinct from the sizzling loop on b.
      const i = unique('[SoundVolume( channel="a",fadetime=2)]');
      if (i > 0 && rows[i-1] === '[playsound(key="$d_avg_makesoup", loop=true, channel="a",volume=0)]' &&
          readCue(rows[i-1])?.key === 'd_avg_makesoup') {
        set(i, 'soupEntrance', '[SoundVolume(volume=0.5, channel="a",fadetime=2)]');
      }
      break;
    }
    case 'obt/memory/story_asbest_1_1': {
      // 91-95 assigned this sound to bgs, then stopped it. On 235-236
      // the only active sound is the new single shot. Never create a loop.
      const i = unique('[SoundVolume(channel="bgs",volume=2, fadetime=0.2)]');
      if (i < 1 || rows[i-1] !== '[playsound(key="$runsand")]' || readCue(rows[i-1])?.key !== 'd_gen_runsand') break;
      const history = rows.slice(0, i-1).filter(row => /^\[(?:play|stop)sound\b.*\bchannel\s*=\s*(?:"bgs"|bgs)\s*[,)]/i.test(row));
      if (history.at(-2) === '[playsound(key="$runsand", loop=true, channel="bgs")]' &&
          history.at(-1) === '[StopSound(channel="bgs", fadetime=0)]') {
        set(i-1, 'runningChannel', '[playsound(key="$runsand", channel="bgs")]');
      }
      break;
    }
    case 'obt/memory/story_breeze_1_1': {
      // 45-48 put a detached fade length on the empty cast swap. Both
      // waits remain separate. The orphan points at the very same cue.
      const i = unique('[fadetime=1.5]');
      if (i >= 2 && rows[i-2] === '[delay(time=1)]' && rows[i-1] === '[character(name="char_empty")]' &&
          rows[i+1] === '[delay(time=1)]') {
        set(i-1, 'breezeExit', '[character(name="char_empty",fadetime=1.5)]');
        set(i, 'breezeExit', rows[i], true);
      }
      break;
    }
    case 'obt/main/level_main_06-09_end': {
      // 156-158 and 184-185. Each pair repeats a=1 on both commands.
      // Only the first field changes from closed (1) to open (0).
      const close = '[Blocker(a=1, a=1, r=0,g=0, b=0,fadetime=1, block=true)]';
      const open = '[Blocker(a=0, a=1, r=0,g=0, b=0,fadetime=1, block=true)]';
      for (const [i, row] of rows.entries()) {
        if (row === open && (rows[i-1] === close || rows[i-2] === close &&
            rows[i-1] === '[Background(screenadapt="coverall", image="bg_indoor_f", width=1, height=1)]')) {
          set(i, 'reopenScene', row.replace(', a=1', ''));
        }
      }
      break;
    }
    case 'obt/main/level_main_04-03_end': {
      // 21-23, 28-30 and 93-95 use equal durations around a cast clear.
      const i = unique('[Blocker(a=1, r=0, g=0, b=0, fadetime=, block=true)]');
      if (i >= 0 && rows[i+1] === '[Character(fadetime=0)]' && rows[i+2] === '[Blocker(a=0, fadetime=2, block=true)]') {
        set(i, 'pairedCastFade', rows[i].replace('fadetime=,', 'fadetime=2,'));
      }
      break;
    }
    case 'obt/memory/story_glady_1_1': {
      // The unmasked entrance of the same portrait at 404 has the
      // amended 1.5-second fade on its own. Preserve 350's mask and hold.
      const i = unique('[character(name="char_003_kalts_1",blackstart=0.2,blackend=0.7,fadetime=1,block=true,fadetime=1.5)]');
      if (i >= 0 && rows.includes('[character(name="char_003_kalts_1",fadetime=1.5)]', i+1)) {
        set(i, 'kaltsitEntrance', rows[i].replace('fadetime=1,', ''));
      }
      break;
    }
    case 'activities/act43side/level_act43side_st01': {
      // 355-369 identify Tippi on the left and Moira on the right. The
      // repeated setup on 391-393 switches both focus fields for Moira.
      const i = unique('[charslot(slot = "left", name = "avg_4191_tippi_1#5$1",focus="l",posfrom = "-100,0", posto = "-100,0",focus="r")]');
      if (i >= 0 && rows[i+1] === '[charslot(slot = "right", name = "avg_npc_1831_1#3$1",focus="l",posfrom = "100,0", posto = "100,0",focus="r")]' &&
          rows[i+2]?.startsWith('[name="Moira"]')) {
        for (const n of [i, i+1]) set(n, 'moiraFocus', rows[n].replace('focus="l",', ''));
      }
      break;
    }
    case 'activities/act42side/level_act42side_07_beg': {
      // 316-322 keep the center focused while the masked left copy
      // appears and disappears. The two surrounding moves agree.
      const i = unique('[charslot(slot="l",afrom=0,ato=1,duration=1,focus="l,r",bstart=0.2,bend=0.7,focus="m",isblock=true)]');
      if (i > 0 && rows[i-1].includes('action="zoom",poszoom="0.5,0.5",scale=1,duration=0,focus="m"') &&
          rows[i+4] === '[charslot(slot="l",afrom=1,ato=0,duration=0.3,focus="m")]') {
        set(i, 'maskedFocus', rows[i].replace('focus="l,r",', ''));
      }
      break;
    }
    case 'activities/act14side/level_act14side_06_beg': {
      // 721-734 pan opposite sides of the same image, then pull back.
      // The second crop starts at (490,-270), matching the pan's xTo.
      // Tween the current layer. No replacement asset is required.
      if (!pictures.has('images/24_i07.png') || pictures.has('images/lungmen.png') || pictures.has('backgrounds/lungmen.png')) break;
      const i = unique('[ImageTween(image="lungmen", fadetime=0.5, xScaleFrom=1.7, yScaleFrom=1.7, xScaleTo=1.5, yScaleTo=1.5, xTo=490, yTo=-400, duration=20)]');
      if (i > 0 && rows[i-1] === '[Image(image="24_i07",fadetime=1, xScaleFrom=1.7, yScaleFrom=1.7,x=490, y=-270)]') {
        set(i, 'mountainPan', rows[i].replace('image="lungmen", ', ''));
      }
      break;
    }
    case 'activities/act50side/level_act50side_03_end': {
      // 139-140. Catapult and Orchid's new gear shares the second fade
      // time and scale. The pan copied 24_i05 from act14side_st03:1409.
      const i = pan('equipmentPan',
        '[Image(image="71_i02", fadetime=0, fadetime=1, xScale=1.1, yScale=1.1)]',
        '[ImageTween(image="24_i05", fadetime=1, xScaleFrom=1.1, yScaleFrom=1.1, xScaleTo=1, yScaleTo=1, duration=20)]');
      if (i) set(i-1, 'equipmentPan', rows[i-1].replace('fadetime=0, ', ''));
      break;
    }
    case 'activities/act15mini/level_act15mini_st05':
      // 805-806. The fifth story shows the funeral fleet. The original
      // pan belongs to the opening at level_act15mini_st01:864-865.
      pan('fleetPan',
        '[Image(image="40_i05", xScale=1.05, yScale=1.05,screenadapt="coverall")]',
        '[ImageTween(image="40_i01", xScaleFrom=1.05, yScaleFrom=1.05, xScaleTo=1, yScaleTo=1, duration=15)]');
      break;
    case 'obt/main/level_main_04-09_beg':
      // 100-101 return from y=-50. The guard image belongs to 42-43.
      pan('chernobogPan',
        '[Image(image="avg_40_1",y=-50, fadetime=0, xScale=1.1, yScale=1.1)]',
        '[ImageTween(image="bg_0_guard",yto=0, xScaleTo=1, yScaleTo=1, duration=10)]');
      break;
    case 'obt/main/level_main_12-01_beg':
      // 37-38 replace the first observation photo (21-22) after a clear.
      pan('secondPhotoPan',
        '[Image(image="37_i02", screenadapt="coverall",x=0,fadetime=0,block=false)]',
        '[ImageTween(image="37_i14", xScaleFrom=1.1, yScaleFrom=1.1, xScaleTo=1, yScaleTo=1,duration=20)]');
      break;
    case 'activities/act17side/level_act17side_st05': {
      // 378 uses the shared (50,50) template for the wide view. 315
      // adds the distinct close-up coordinates alongside the larger zoom.
      const i = unique('[Image(image="27_i27",x=50, y=50, xScale=1.8, yScale=1.8,x=100,y=-290,screenadapt="coverall")]');
      if (i >= 0 && rows.includes('[Image(image="27_i27",x=50, y=50, xScale=1.1, yScale=1.1)]', i+1)) {
        set(i, 'closeCrop', rows[i].replace('x=50, y=50, ', ''));
      }
      break;
    }
    case 'obt/main/level_main_17-01_beg': {
      // 427 establishes the unit-scale template on the first frame.
      // 481 explicitly overrides both axes for the second frame.
      const i = unique('[Image(image="73_i02_2", xScale=1, yScale=1,screenadapt="coverall",xScale=1.05,yScale=1.05,fadetime=4.5)]');
      if (i > 0 && rows.slice(0,i).includes('[Image(image="73_i02_1", xScale=1, yScale=1,screenadapt="coverall",fadetime=2)]')) {
        set(i, 'secondCrop', rows[i].replace('xScale=1, yScale=1,', ''));
      }
      break;
    }
    case 'obt/main/level_st_17-04': {
      // 552-554. The second fade (4s) ends half a second before the
      // hold expires, like the two later pans at 666-668 and 742-744.
      const i = unique('[Image(image="73_i20", screenadapt="coverall", xScale=1.3, yScale=1.3, x=100, y=50, fadetime=1.5, fadetime=4)]');
      const a = rows.indexOf('[Image(image="73_i24_2", screenadapt="coverall", xScale=1, yScale=1,fadetime=3)]', i+1);
      const b = rows.indexOf('[Image(image="73_i25_4", screenadapt="coverall", xScale=1.2, yScale=1.2, x=-100, y=0,fadetime=3)]', a+1);
      if (i >= 0 && a > i && b > a &&
          sequence(i+1, [
            '[ImageTween(xFrom=100, xTo=0,yFrom=50, yTo=0, xScaleFrom=1.3, yScaleFrom=1.3, xScaleTo=1, yScaleTo=1, duration=60, block=false)]',
            '[Delay(time=4.5)]',
          ]) &&
          sequence(a+1, [
            '[ImageTween(xScaleFrom=1, yScaleFrom=1, xScaleTo=1.1, yScaleTo=1.1, duration=80, block=false)]',
            '[Delay(time=3.5)]',
          ]) &&
          sequence(b+1, [
            '[ImageTween(xFrom=-100, xTo=0, yTo=0, xScaleFrom=1.2, yScaleFrom=1.2, xScaleTo=1, yScaleTo=1, duration=60, block=false)]',
            '[Delay(time=3.5)]',
          ])) {
        set(i, 'moonDissolve', rows[i].replace('fadetime=1.5, ', ''));
      }
      break;
    }
    case 'activities/act31side/level_act31side_02_end': {
      // The cut on 626 supplies the template for 634. The second view
      // adds a three-second dissolve before the four-second hold expires.
      const i = unique('[Image(image="47_i06", fadetime=0, xScale=1.6, yScale=1.6,screenadapt="coverall",x=200,y=-100,fadetime=3)]');
      if (i >= 0 && rows[i+1] === '[ImageTween(xTo=0, duration=30)]' && rows[i+2] === '[Delay(time=4)]') {
        set(i, 'dissolveCrop', rows[i].replace('fadetime=0, ', ''));
      }
      break;
    }
    case 'activities/act21side/level_act21side_06_end': {
      // The companion slash on 474 repeats rox=40, roy=-80 with
      // a separate roz. On 455 the third axis repeats the first key.
      const i = unique('[Effect(name="$e_slash_02_s",x = -50,y=-360,rox=40,roy=-80,rox=-80,layer = 2)]');
      if (i >= 0 && rows.includes('[Effect(name="$e_slash_02_l",x = 150,y=-260,roy=-80,rox=40,roz=-40,layer = 2)]', i+1)) {
        set(i, 'slashAxes', rows[i].replace('rox=-80', 'roz=-80'));
      }
      break;
    }
  }
  return changes;
}
