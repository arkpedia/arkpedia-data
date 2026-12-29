/**
 * Stills from the pinned assets/dyn/avg inventory and reviewed IS7 portraits. Scripts are data.
 * Record a change at the next retained text row so neither skipped commands nor
 * the number of illustrations changes the transcript's line numbers.
 */
import fs from 'node:fs';
const { paths } = JSON.parse(fs.readFileSync(new URL('./story-characters.json', import.meta.url)));
const files = new Set(paths);
const inventories = new WeakMap([[paths, files]]);
const field = (line, key) => new RegExp('(?:^|[(,]\\s*)' + key + '\\s*=\\s*(?:"([^"]*)"|([^, )]+))', 'i').exec(line)?.slice(1).find(value => value != null)?.trim().toLowerCase();
const slots = { l:'l', left:'l', r:'r', right:'r', m:'m', middle:'m', center:'m' };
const slotOf = raw => Object.hasOwn(slots, raw) ? slots[raw] : undefined;

export function characterFile(key, inventory = files) {
  if (!key || !/^[a-z0-9_-]+(?:#\d+)?(?:\$\d+)?$/.test(key)) return;
  const [, base, face, pose] = /^([^#$]+)(?:#(\d+))?(\$\d+)?$/.exec(key);
  // Older portraits store numbered expressions with an underscore. Newer ones
  // keep #face$pose, sometimes stripping #1 or storing a single standalone PNG.
  const stems = [key];
  if (face && !pose) {
    stems.push(base + '_' + face);
    if (base.startsWith('char_') && base.endsWith('_1')) stems.push(base.slice(0,-1) + face);
  }
  if (pose) stems.push(base + pose);
  stems.push(base, base + '_1', base + '#1$1');
  for (const stem of stems) {
    for (const file of [base + '/' + stem + '.png', stem + '.png']) {
      if (inventory.has(file)) return file;
    }
  }
}

// PRTS Widget:Data Link revision 456811 and /assets/avg/character.json
// list one body and expression per key. Keep these separate from the pinned
// ArknightsAssets inventory and limit them to the reviewed prologue.
const prologueSprites = new Map(['2046','1271','1272'].map(id =>
  [`avg_npc_${id}_1#1$1`, `avg_npc_${id}_1$1.png`]));

export function stills(pictures, { is7Prologue = false, characters = paths } = {}) {
  // A run passes the same immutable directory listing into thousands of sections.
  if (!inventories.has(characters)) inventories.set(characters, new Set(characters));
  const inventory = inventories.get(characters);
  let staged;
  let background, image, focus, actors = {};
  // A portrait can be staged invisibly and revealed later without
  // repeating its name. Keep the hidden source separate from the frame.
  const hidden = new Set();
  let previous = '';
  const frames = {};
  function change(line, at = 0) {
    const kind = /^\[(background|image|largebg|verticalbg|character|charslot)\b/i.exec(line)?.[1].toLowerCase();
    if (!kind) return;
    if (kind === 'character') {
      const a = characterFile(field(line, 'name'), inventory), b = characterFile(field(line, 'name2'), inventory);
      hidden.clear();
      actors = field(line, 'name2') ? { l:a, r:b } : { m:a };
      focus = field(line, 'name2') ? ({ 1:'l', 2:'r' })[field(line, 'focus')] : undefined;
      return;
    }
    if (kind === 'charslot') {
      const slot = slotOf(field(line, 'slot'));
      const name = field(line, 'name');
      if (!slot && !field(line,'focus')) {
        const previousStage = staged;
        staged = undefined;
        actors = {}; hidden.clear(); focus = undefined;
        // Cleared before any dialogue. Use explicit delays, just like the
        // sound cues, so two simultaneous slots form one temporary frame.
        if (previousStage && at > previousStage.at) {
          return { ...previousStage, duration: Math.round((at - previousStage.at) * 1000) / 1000 };
        }
        return;
      }
      if (slot) {
        const opacity = Number(field(line, 'ato'));
        if (name !== undefined) {
          actors[slot] = (is7Prologue && prologueSprites.get(name)) || characterFile(name, inventory);
          if (is7Prologue && actors[slot] && opacity !== 0) {
            if (staged?.at !== at) staged = { kind:'tableau', at };
            staged[slot] = actors[slot];
          }
        }
        if (opacity === 0) hidden.add(slot);
        else if (name !== undefined || opacity > 0) hidden.delete(slot);
      }
      if (field(line,'focus') || name !== undefined) focus = slotOf(field(line, 'focus'));
      return;
    }
    const key = field(line, 'image');
    const file = (kind === 'image' ? 'images/' : 'backgrounds/') + key + '.png';
    const art = pictures.has(file) && !/(?:transparent|blank|logo|mask)\d*\.png$/.test(file) ? file : undefined;
    if (kind === 'image') image = art;
    else { background = art; image = undefined; }
  }
  function capture(index) {
    staged = undefined;
    const frame = image ? { bg:image } : { bg:background, ...actors, focus:actors[focus] && !hidden.has(focus) ? focus : undefined };
    for (const slot of hidden) delete frame[slot];
    const signature = JSON.stringify(frame);
    if (previous !== signature) frames[index] = frame;
    previous = signature;
  }
  return { frames, change, capture };
}
