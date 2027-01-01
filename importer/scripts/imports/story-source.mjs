import { stills } from './story-illustrations.mjs';
import { storyClock } from './story-cues.mjs';
import { panelCue } from './story-panels.mjs';
import { normalizeStoryCommand } from './story-command.mjs';
import { storyRepairs } from './story-repairs.mjs';
import { storyOverlap } from './story-overlap.mjs';

const timingOnly = /^\[(?:stickerclear|animtextclean|spellstickerclear|delay)\b/i;
const backdropKeys = ['bg','panorama','crop','size','fit','tiled','layer','rotate'];
const castKeys = ['l','m','r','focus','focusPair','mask','copy','material','glitch','entry'];

// Keep the full artwork only when it is different from the completed
// frame. Most timed commands merely refer to a still the reader has.
function matchesScene(cue, frame) {
  const { plane, frame:shot } = cue;
  if (plane.length === 1) return shot[plane] === frame[plane]
    && JSON.stringify(shot.mask?.[plane]) === JSON.stringify(frame.mask?.[plane])
    && shot.material?.[plane] === frame.material?.[plane]
    && !!shot.copy?.includes(plane) === !!frame.copy?.includes(plane)
    && !!shot.glitch?.includes(plane) === !!frame.glitch?.includes(plane);
  return (plane === 'cast' ? castKeys : backdropKeys).every(key => JSON.stringify(shot[key]) === JSON.stringify(frame[key]));
}

/** Parse EN commands with the same row boundaries for new and existing reader packages. */
export function storySource(raw, storyTxt, pictures, characters, readCue, observe) {
  const scene = new Set();
  const is7Prologue = storyTxt === 'obt/roguelike/ro6/level_rogue6_entry';
  const layout = stills(pictures, { is7Prologue, characters });
  const lines = [];
  const cues = {};
  const time = storyClock();
  let pending = [], castTiming = false, holds = false, followsWait = false;
  function flush(frame, textAt, predicate = false) {
    for (const [row, cue] of pending) {
      // Keep explicit waits after a dialogue clear separate from blocking
      // holds. The reader adds holds in cue order, as it does for sound.
      if (cue.kind === 'dialog' && textAt > (cue.at ?? 0)) cue.textAt = textAt;
      if (cue.kind === 'scene') {
        // An ordinary untimed cast swap is already in the frame. Retain
        // the complete sequence whenever a change happens in between.
        // A predicate may join a delayed branch to an otherwise instant
        // clear, or an empty cast to a later entrance. Keep the actual
        // clear in order and never substitute the following actor for it.
        const clear = cue.plane === 'cast' && !cue.frame.l && !cue.frame.m && !cue.frame.r;
        const keepClear = clear && (predicate || followsWait);
        if (frame && !castTiming && !keepClear && !['backdrop','rotation'].includes(cue.plane)) continue;
        if (frame && !(clear && predicate) && matchesScene(cue, frame)) delete cue.frame;
      }
      const rowCues = cues[row] ??= [];
      rowCues.push(cue);
      if (cue.kind === 'tableau') rowCues.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
    }
    pending = [];
    followsWait = predicate && textAt > 0;
    holds = castTiming = false;
  }
  const rows = raw.split(/\r?\n/).map(line => line.trim());
  const repairs = storyRepairs(storyTxt, rows, pictures, readCue);
  let previousStage;
  for (const [index, line] of rows.entries()) {
    if (!line || line.startsWith('//')) continue;
    const edit = repairs.get(index);
    const command = edit?.command ?? normalizeStoryCommand(line);
    if (edit?.ignored) {
      // Keep the original instruction in the audit. It has no effect on
      // the stage, the dialogue clock or any action already in progress.
      observe?.({ row:index + 1, line, command, repair:edit.repair, ignored:true, textIndex:lines.length });
      continue;
    }
    if (edit?.attached) {
      // A detached field belongs to the previous scene. Expose that
      // identity to the audit, without applying the effect a second time.
      const stage = previousStage;
      if (stage?.plane !== 'cast' || !(stage.duration > 0)) throw Error('Missing cast fade for ' + edit.repair);
      observe?.({ row:index + 1, line, command, repair:edit.repair, stage, at:stage.at, textIndex:lines.length });
      continue;
    }
    // Same source row numbering as frames. Cues after the last row belong
    // to the outro. Neither cues nor skipped directives insert text rows.
    const cue = readCue(command) ?? panelCue(command, pictures, characters);
    const stamp = time(command, cue ?? {});
    const tableau = layout.change(command, stamp?.at);
    const castFocus = layout.focusChange;
    const stage = layout.transition(command, cue, stamp?.at);
    const motion = cue?.block ? cue : stage;
    const overlap = !edit && line === command && motion?.block
      ? storyOverlap(motion, stage, line, rows[index+1], rows[index+2], pending, readCue) : undefined;
    if (overlap) delete motion.block;
    previousStage = stage;
    // The offline coverage audit follows these object identities through
    // the importer. No source locations are stored in the reader package.
    observe?.({ row:index + 1, line, command, repair:edit?.repair, cue, tableau, stage, castFocus,
      ...(overlap && { overlap }), at:stamp?.at, textIndex:lines.length });
    if (castFocus) pending.push([lines.length, castFocus]);
    if (stage) {
      if (!['backdrop','rotation'].includes(stage.plane) && (stage.duration != null || stage.delay || stage.at ||
          holds || stage.exit2 || stage.end != null || stage.frame.entry)) castTiming = true;
      pending.push([lines.length, stage]);
    }
    if (cue) pending.push([lines.length, cue]);
    if (cue?.kind === 'actor') castTiming = true;
    if (stage?.block || cue?.block || cue?.kind === 'fade' && cue.block !== false && cue.duration > 0) holds = true;
    if (tableau) pending.push([lines.length, tableau]);
    const change = /^\[(background|image|largebg|verticalbg)\(.*?\bimage\s*=\s*"([^"]+)"/i.exec(line);
    if (change) {
      const folder = change[1].toLowerCase() === 'image' ? 'images' : 'backgrounds';
      const file = folder + '/' + change[2].toLowerCase() + '.png';
      if (pictures.has(file) && !/(?:black|white|transparent|blank|logo|mask)\d*\.png$/.test(file)) scene.add(file);
      lines.push('[Scene]');
    } else if (!line.startsWith('[') || /^\[(?:name\s*=|multiline\b|subtitle\b|sticker(?:clear)?\b|animtext(?:clean)?\b|spellsticker(?:clear)?\b|delay\b|decision\b|predicate\b)/i.test(command)) {
      if (!timingOnly.test(command)) flush(layout.capture(lines.length, command), stamp?.at, /^\[predicate\b/i.test(command));
      // The app's text clock must see the same wait as scene and sound cues.
      lines.push(command);
    }
  }
  flush();
  // Preserve the published section numbering. Timing metadata alone
  // cannot turn a video-only script (main_14-20_beg) into a reader part.
  if (!lines.some(line => line !== '[Scene]' && !timingOnly.test(line))) return;
  const picture = [...scene].find(file => file.startsWith('backgrounds/')) ?? [...scene][0];
  return { picture, frames:layout.frames, text: lines.join('\n'), cues };
}
