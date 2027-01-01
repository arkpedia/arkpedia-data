// Only these original, single-purpose commands can share a wait. Retain
// quotes so a string containing a timing field cannot enable the rule.
const allowed = new Map(Object.entries({
  character:'name name2 focus enter enter2 blackstart blackend fadetime block',
  characteraction:'name type xpos ypos power times scale direction fadetime duration block',
  dialog:'fadetime block',
  charslot:'slot name posfrom posto duration afrom ato isblock end',
  playsound:'key volume block',
  blocker:'a r g b fadetime block',
}).map(([cmd, keys]) => [cmd, new Set(keys.split(' '))]));
const audio = new Set(['music','stopMusic','musicVolume','sound','stopSound','soundVolume']);
const words = new Set(['name','name2','slot','enter','enter2','type','direction','posfrom','posto','key']);
const flags = new Set(['block','isblock','end']);
const number = value => /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) ? Number(value) : undefined;
const waitTime = line => number(/^\[delay\(\s*time\s*=\s*([\d.]+)\s*\)\s*\]$/i.exec(line)?.[1]);

function parameters(line, cmd) {
  const keys = allowed.get(cmd);
  if (!keys || !line.endsWith(')]')) return;
  const args = line.slice(line.indexOf('(') + 1, -2);
  const field = /\s*(\w+)\s*=\s*("[^"\\]+"|[^"\s(),]+)\s*(?:,(?=.)|$)/y;
  const result = Object.create(null);
  while (field.lastIndex < args.length) {
    const match = field.exec(args);
    if (!match) return;
    const [, key, value] = match;
    if (!keys.has(key) || key in result && result[key] !== value) return;
    if (flags.has(key) ? !['true','false'].includes(value) :
        !words.has(key) && !Number.isFinite(number(value.replace(/^-/, '')))) return;
    result[key] = value;
  }
  return result;
}

/** Reconcile the visual duration and the following wait before either
 * becomes a stage boundary. Keep the entire animation in the reader.
 * The evidence returned here belongs to the offline observer only. */
export function storyOverlap(motion, stage, line, next, following, pending, readCue) {
  if (!motion?.block || !(motion.duration > 0) || motion.delay) return;
  const cmd = /^\[(character|characteraction|dialog|charslot)\(/i.exec(line)?.[1].toLowerCase();
  const fields = parameters(line, cmd);
  if (!fields || fields.duration && fields.fadetime) return;
  const field = fields.duration ? 'duration' : 'fadetime';
  const seconds = number(fields[field]);
  if (!Number.isFinite(seconds) || seconds !== motion.duration) return;
  if (cmd === 'charslot') {
    // A named slot in a sequence waits only at its end. CharSlot's
    // separate legacy block flag and unnamed movements stay unchanged.
    if (fields.isblock === 'true' && fields.end === 'false' && fields.name && fields.slot &&
        motion.kind === 'actor' && motion.slot && stage?.frame?.[motion.slot]) {
      return { basis:'slot', field, seconds, wait:0 };
    }
    return;
  }
  if (fields.block !== 'true' || !next) return;
  if (cmd === 'characteraction' && (!motion.slot || fields.direction && !motion.exit ||
      !/^"(left|middle|right)"$/i.test(fields.name) ||
      !/^"(move|jump|shake|zoom|exit)"$/i.test(fields.type))) return;
  const clear = cmd === 'character' && !fields.name && !fields.name2;
  let wait = waitTime(next), basis = 'full';
  if (/^\[playsound\(/i.test(next)) {
    // A single immediate shot may accompany the movement. Do not merge
    // earlier sounds or move a stop, loop or channel envelope onto it.
    const sound = parameters(next, 'playsound');
    if (!sound?.key || pending.some(([, cue]) => audio.has(cue.kind))) return;
    const shot = readCue(next);
    if (shot?.kind !== 'sound' || !shot.key || shot.loop || shot.block || shot.delay || shot.fade) return;
    wait = waitTime(following);
    basis = 'audio';
  } else if (clear && /^\[blocker\(/i.test(next)) {
    const fade = parameters(next, 'blocker');
    if (fade?.block !== 'true' || number(fade.a) !== 1) return;
    wait = number(fade.fadetime);
    basis = 'opaque';
  }
  if (!(wait > 0) || !Number.isFinite(wait)) return;
  if (wait < seconds) {
    // Only speech may begin during a named entrance. A later move,
    // replacement or clear can cut its predecessor short.
    if (basis !== 'full' || cmd !== 'character' || clear || !/^\[name\s*=\s*"[^"]+"\]\s*\S/i.test(following) ||
        !['l','m','r'].some(slot => stage.frame[slot] && !stage.frame[slot].endsWith('char_empty.png'))) return;
    basis = 'speaking';
  }
  // An incoming actor can inherit an earlier move on an empty slot.
  if (cmd === 'character' && pending.some(([, cue]) => cue.kind === 'actor' && !cue.block &&
      (cue.at ?? 0) === (motion.at ?? 0) && (cue.duration ?? 0) + (cue.delay ?? 0) > wait)) return;
  return { basis, field, seconds, wait, clear };
}
