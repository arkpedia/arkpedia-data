/**
 * Stills from the pinned assets/dyn/avg inventory and reviewed IS7 portraits. Scripts are data.
 * Record a change at the next retained text row so neither skipped commands nor
 * the number of illustrations changes the transcript's line numbers.
 */
import fs from 'node:fs';
const { paths } = JSON.parse(fs.readFileSync(new URL('./story-characters.json', import.meta.url)));
const files = new Set(paths);
const portraits = new Set(JSON.parse(fs.readFileSync(new URL('./story-portraits.json', import.meta.url))).files);
const inventories = new WeakMap([[paths, files]]);
const field = (line, key) => new RegExp('(?:^|[(,]\\s*)' + key + '\\s*=\\s*(?:"([^"]*)"|([^, )]+))', 'i').exec(line)?.slice(1).find(value => value != null)?.trim().toLowerCase();
const slots = { l:'l', left:'l', r:'r', right:'r', m:'m', middle:'m', center:'m' };
const slotOf = raw => Object.hasOwn(slots, raw) ? slots[raw] : undefined;
function focusedSlots(raw) {
  if (!raw?.includes(',')) return slotOf(raw);
  const pair = raw.split(',').map(value => slotOf(value.trim()));
  return pair.length === 2 && pair.every(Boolean) && pair[0] !== pair[1] ? pair : undefined;
}
const number = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const dimensions = value => value?.split('/').map(size => Number(size.replaceAll(',', ''))) ?? [];
const direction = value => ['left', 'right', 'up', 'down'].includes(value) ? value : undefined;
const materials = new Set(['greenscreen_weak', 'greenscreen_middle']);

function imageLayout(line) {
  const width = Number(field(line, 'width')), height = Number(field(line, 'height'));
  const layer = Number(field(line, 'layer'));
  const layout = {};
  if (width > 0 && width <= 8 && height > 0 && height <= 8) layout.size = [width, height];
  if (Number.isInteger(layer) && layer >= 0 && layer <= 16) layout.layer = layer;
  if (field(line, 'tiled') === 'true') layout.tiled = true;
  if (field(line, 'screenadapt') === 'showall') layout.fit = 'showall';
  // When the tween itself places a new image, its frame is the starting
  // pose. Using an omitted origin's destination here cancels the motion.
  const tween = /^\[(?:image|background)tween\b/i.test(line);
  const value = axis => number(tween ? field(line, axis + 'from') ?? field(line, axis) ?? field(line, axis + 'pos')
    : field(line, axis) ?? field(line, axis + 'to') ?? field(line, axis + 'from') ?? field(line, axis + 'pos'));
  const x = value('x'), y = value('y');
  const zoom = value('xscale') || value('yscale') || 1, scaleY = value('yscale') || zoom;
  if (zoom > 0 && zoom <= 8 && scaleY > 0 && scaleY <= 8 && (x || y || zoom !== 1 || scaleY !== 1)) {
    layout.crop = { x, y, zoom, ...(scaleY !== zoom && { scaleY }) };
  }
  return layout;
}

export function backdrop(key, pictures, folder = 'backgrounds') {
  if (!key || !/^[a-z0-9_-]+$/.test(key)) return;
  return [folder, folder === 'images' ? 'backgrounds' : 'images'].map(dir => dir + '/' + key + '.png')
    .find(file => pictures.has(file) && !/(?:transparent|blank|logo|mask)\d*\.png$/.test(file));
}

export function panorama(line, kind, pictures) {
  const cg = field(line, 'cggroup');
  const keys = (cg || field(line, 'imagegroup'))?.split('/');
  if (!keys || ![2,4].includes(keys.length)) return;
  const files = keys.map(key => backdrop(key, pictures, cg ? 'images' : 'backgrounds'));
  const widths = dimensions(field(line, 'solidwidth'));
  const heights = dimensions(field(line, 'solidheight'));
  if (!files.every(Boolean) || ![widths, heights].every(sizes =>
    [1, files.length].includes(sizes.length) && sizes.every(n => n > 0 && n <= 8192))) return;
  const columns = kind === 'gridbg' ? 2 : kind === 'verticalbg' ? 1 : files.length;
  return { files, columns, widths, heights, x:number(field(line, 'x')), y:number(field(line, 'y')),
    zoom:number(field(line, 'xscale'), 1) };
}

export function characterFile(key, inventory = files, mirror = portraits) {
  if (!key || !/^[a-z0-9_-]+(?:#\d+)?(?:\$\d+)?$/.test(key)) return;
  const [, base, face, pose] = /^([^#$]+)(?:#(\d+))?(\$\d+)?$/.exec(key);
  // Older portraits store numbered expressions with an underscore. Newer ones
  // keep #face$pose, sometimes stripping #1 or storing a single standalone PNG.
  const stems = [key];
  if (face && !pose) {
    stems.push(base + '_' + face);
    if (base.startsWith('char_') && base.endsWith('_1')) stems.push(base.slice(0,-1) + face);
  }
  const resolved = base + '#' + (face ?? '1') + (pose ?? '$1');
  stems.push(resolved);
  if (!face || face === '1') stems.push(base + (pose ?? '$1'));
  function primary(candidates) {
    for (const stem of candidates) {
      for (const file of [base + '/' + stem + '.png', stem + '.png']) {
        if (inventory.has(file)) return file;
      }
    }
  }
  const exact = primary(stems);
  if (exact) return exact;
  // An expression-specific alternate precedes the old same-base fallback.
  // Never substitute another character, face or pose on the alternate host.
  for (const stem of [key, resolved]) {
    if (mirror.has(stem + '.png')) return 'mirror/' + stem + '.png';
  }
  return primary([...(pose ? [base + pose] : []), base, base + '_1', base + '#1$1']);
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
  let staged, hold = 0;
  const overlay = new Set();
  function finishStage(at) {
    const duration = staged && (at - staged.at || hold);
    const tableau = duration > 0 ? { ...staged, duration: Math.round(duration * 1000) / 1000 } : undefined;
    staged = undefined;
    hold = 0;
    return tableau;
  }
  let background, image, imageAt, focus, actors = {}, masks = {}, entry = {};
  let tiled, rotate, backgroundLayout = {}, imageLayoutState = {};
  const copies = new Set(), material = new Map();
  const glitch = new Set();
  // A portrait can be staged invisibly and revealed later without
  // repeating its name. Keep the hidden source separate from the frame.
  const hidden = new Set();
  let previous = '';
  const frames = {};
  // The preceding raw frame may have been skipped by a reply. Track which
  // portrait slots a branch wrote and which the next command explicitly sets.
  const assigned = new Set(), branchWrites = new Set(), variable = new Set();
  let inactive = [], choices = [];
  let plane, focusChange;
  function setFocus(next, at) {
    assigned.add('focus');
    // A group can be focused and cleared entirely between two spoken
    // rows. Save only its boundaries, leaving ordinary stills unchanged.
    if (Array.isArray(next) || Array.isArray(focus)) {
      focusChange = { kind:'castFocus', ...(at && { at }), ...(Array.isArray(next) && { pair:next }) };
    }
    focus = next;
  }
  function change(line, at = 0) {
    plane = undefined;
    focusChange = undefined;
    const kind = /^\[(background|image|largebg|verticalbg|gridbg|character|characteraction|charslot|imagerotate|imagetween|backgroundtween)\b/i.exec(line)?.[1].toLowerCase();
    if (!kind) return;
    if (kind === 'characteraction') {
      if (field(line,'type') === 'exit') {
        const slot = slotOf(field(line, 'name'));
        if (slot) hidden.add(slot);
      }
      return;
    }
    if (kind === 'character') {
      for (const slot of ['l','m','r']) assigned.add(slot);
      plane = 'cast';
      const a = characterFile(field(line, 'name') ?? field(line, 'name1'), inventory), b = characterFile(field(line, 'name2'), inventory);
      const cutaway = staged?.mask && at > staged.at ? finishStage(at) : undefined;
      hidden.clear(); masks = {}; overlay.clear(); glitch.clear(); copies.clear(); material.clear(); entry = {}; staged = undefined; hold = 0;
      actors = field(line, 'name2') ? { l:a, r:b } : { m:a };
      setFocus(field(line, 'name2') ? ({ 1:'l', 2:'r' })[field(line, 'focus')] : undefined, at);
      for (const [slot, file] of Object.entries(actors)) {
        if (!file) continue;
        const second = slot === 'r';
        // EN act15d0 uses the second mask fields on a solitary actor.
        const first = key => field(line, key) ?? field(line, key + '1') ?? (slot === 'm' ? field(line, key + '2') : undefined);
        const start = Number(second ? field(line, 'blackstart2') : first('blackstart'));
        const end = Number(second ? field(line, 'blackend2') : first('blackend'));
        // A reversed mask in act18side/14 still obscures the top of the portrait.
        if (start >= 0 && start <= 1 && end >= 0 && end <= 1 && (start || end)) masks[slot] = [start, Math.max(start, end)];
        const enter = direction(field(line, second ? 'enter2' : 'enter'));
        if (enter) entry[slot] = enter;
      }
      if (Object.keys(masks).length) {
        staged = { kind:'tableau', at, ...actors, mask:{ ...masks } };
        hold = number(field(line, 'fadetime'));
      }
      return cutaway;
    }
    if (kind === 'charslot') {
      const nameField = field(line, 'name');
      // Some movement-only commands use the CharacterAction name field
      // for a slot. Never interpret an unknown portrait as a slot.
      const position = field(line, 'slot');
      const namedSlot = !position && field(line, 'posfrom') && slotOf(nameField);
      const slot = namedSlot || slotOf(position);
      const name = namedSlot ? undefined : nameField;
      if (!slot && !field(line,'focus')) {
        for (const id of ['l','m','r']) assigned.add(id);
        plane = 'cast';
        copies.clear(); material.clear();
        actors = {}; hidden.clear(); masks = {}; overlay.clear(); glitch.clear(); entry = {}; setFocus(undefined, at);
        // Cleared before any dialogue. Use explicit delays, just like the
        // sound cues, so two simultaneous slots form one temporary frame.
        return finishStage(at);
      }
      let cutaway;
      if (slot) {
        if (name !== undefined) assigned.add(slot);
        if (name !== undefined || field(line,'duration') != null || field(line,'fadetime') != null || field(line,'end') != null) plane = slot;
        const mat = field(line, 'matname');
        if (name !== undefined || mat != null) material.delete(slot);
        if (materials.has(mat)) material.set(slot, mat);
        if (name !== undefined || field(line, 'iscopy') != null) copies.delete(slot);
        if (field(line, 'iscopy') === 'true') copies.add(slot);
        if (name !== undefined || field(line, 'glitch') != null) glitch.delete(slot);
        if (field(line, 'glitch') === 'true') glitch.add(slot);
        delete entry[slot];
        const opacity = Number(field(line, 'ato'));
        // Two EN commands spell bstart as bstrart. A slot-only change
        // can reveal a hidden actor or update a mask on the current one.
        const start = Number(field(line, 'bstart') ?? field(line, 'bstrart'));
        const end = Number(field(line, 'bend'));
        if (name !== undefined || Number.isFinite(start) || Number.isFinite(end)) delete masks[slot];
        if (start >= 0 && start < end && end <= 1) masks[slot] = [start, end];
        if (name !== undefined) actors[slot] = (is7Prologue && prologueSprites.get(name)) || characterFile(name, inventory);
        // A mask can be lifted, replaced or faded before the next dialogue.
        // Keep that intermediate portrait separate from the final speaker.
        if (staged?.mask?.[slot] && (opacity === 0 || !masks[slot] || actors[slot] !== staged[slot])) {
          cutaway = finishStage(at);
        }
        if (image && name !== undefined) overlay.add(slot);
        if (opacity === 0) hidden.add(slot);
        else if (name !== undefined || opacity > 0) hidden.delete(slot);
        const reveal = masks[slot] && (opacity > 0 || Number.isFinite(start));
        const fadingOut = reveal && !cutaway && field(line, 'afrom') === '1';
        if (actors[slot] && (name !== undefined || reveal) && (!hidden.has(slot) || fadingOut)) {
          if (staged?.at !== at) {
            if (staged?.mask) cutaway = finishStage(at);
            staged = { kind:'tableau', at };
            hold = 0;
          }
          staged[slot] = actors[slot];
          decorate(staged, slot);
          if (masks[slot]) {
            (staged.mask ??= {})[slot] = masks[slot];
            const duration = Number(field(line, 'duration') ?? field(line, 'fadetime'));
            if (duration > 0 && duration <= 6) hold = Math.max(hold, duration);
          }
          if (hidden.has(slot)) cutaway = finishStage(at);
        }
      }
      if (field(line,'focus') || name !== undefined) setFocus(focusedSlots(field(line, 'focus')), at);
      return cutaway;
    }
    if (kind === 'imagerotate') {
      plane = 'rotation';
      rotate = { angle:number(field(line, 'angle')), duration:number(field(line, 'fadetime')) };
      return;
    }
    if (['gridbg','largebg','verticalbg'].includes(kind)) {
      plane = 'backdrop';
      tiled = panorama(line, kind, pictures);
      return;
    }
    const key = field(line, 'image');
    if (kind.endsWith('tween') && !key) return;
    const isImage = kind.startsWith('image');
    const art = backdrop(key, pictures, isImage ? 'images' : 'backgrounds');
    if (kind.endsWith('tween') && (!art || art === (isImage ? image : background))) {
      // Reusing the current image can switch tiling without resetting
      // the crop that starts the tween (main_0 and act14side).
      if (art && field(line, 'tiled') === 'true') {
        if (isImage) imageLayoutState = { ...imageLayoutState, tiled:true };
        else backgroundLayout = { ...backgroundLayout, tiled:true };
      }
      return;
    }
    // Scripts often prepare or clear the background underneath a fresh
    // illustration, then pan that illustration until [Image] removes it.
    // Keep an instantaneous underlay change on its own plane. A later
    // backdrop transition still replaces a previously displayed still.
    if (kind === 'background' && image && imageAt != null && (!key || imageAt === at) && !number(field(line, 'fadetime'))) {
      if (key) tiled = undefined;
      background = art;
      backgroundLayout = art ? imageLayout(line) : {};
      return;
    }
    plane = 'backdrop';
    rotate = undefined;
    overlay.clear();
    if (isImage) { image = art; imageAt = at; imageLayoutState = art ? imageLayout(line) : {}; }
    else {
      // A replacement backdrop ends the tiled scene even when the script
      // omits an explicit [LargeBg] clear (act3d0/8, beach to hotel).
      // A bare [Background] can also clear the old backdrop immediately
      // after [LargeBg] sets up a panorama. Keep those tiles in place.
      if (kind === 'background' && key) tiled = undefined;
      background = art; image = undefined; backgroundLayout = art ? imageLayout(line) : {};
    }
    if (staged?.mask && at > staged.at) return finishStage(at);
  }
  function decorate(frame, slot) {
    if (glitch.has(slot) && !frame.glitch?.includes(slot)) (frame.glitch ??= []).push(slot);
    if (copies.has(slot) && !frame.copy?.includes(slot)) (frame.copy ??= []).push(slot);
    if (material.has(slot)) (frame.material ??= {})[slot] = material.get(slot);
  }
  function backdropFrame() {
    const frame = { bg:image ?? background };
    if (!image && tiled) {
      frame.panorama = tiled;
      frame.bg = tiled.files[0];
    } else {
      Object.assign(frame, image ? imageLayoutState : backgroundLayout);
      if (rotate) frame.rotate = rotate;
    }
    return frame;
  }
  function castFrame() {
    const frame = image ? {} : { ...actors, focus:typeof focus === 'string' && actors[focus] && !hidden.has(focus) ? focus : undefined };
    // Only show masked portraits explicitly staged after the illustration.
    for (const slot of overlay) if (masks[slot] && actors[slot]) {
      frame[slot] = actors[slot];
      if (focus === slot && !hidden.has(slot)) frame.focus = slot;
    }
    for (const slot of hidden) delete frame[slot];
    if (Array.isArray(focus) && focus.some(slot => frame[slot])) frame.focusPair = focus;
    for (const slot of ['l','m','r']) if (frame[slot]) decorate(frame, slot);
    for (const slot of Object.keys(entry)) if (frame[slot]) (frame.entry ??= {})[slot] = entry[slot];
    for (const slot of Object.keys(masks)) if (frame[slot]) (frame.mask ??= {})[slot] = masks[slot];
    return frame;
  }
  // Capture before the next change, even when there is no intervening
  // transcript row. Motion cues own their own holds. This marker may
  // associate their slot with an intermediate portrait, never hold twice.
  function transition(line, cue, at) {
    if (!plane) return;
    const isSlot = plane.length === 1;
    if (isSlot && cue?.kind === 'actor' && (!field(line, 'name') || !field(line, 'slot'))) return;
    const result = { kind:'scene', plane };
    if (at) result.at = at;
    const duration = Number(cue ? plane === 'backdrop' ? field(line, 'fadetime') : undefined
      : field(line, 'duration') ?? field(line, 'fadetime') ?? field(line, 'time') ?? field(line, 'fadeout'));
    if (duration >= 0 && Number.isFinite(duration)) result.duration = duration;
    const delay = number(field(line, 'delay'));
    if (delay > 0) result.delay = delay;
    if (!cue && duration > 0 && ['1','true'].includes(field(line, 'block') ?? field(line, 'isblock'))) result.block = true;
    const end = field(line, 'end');
    if (['true','false'].includes(end)) result.end = end === 'true';
    const exit2 = direction(field(line, 'exit2'));
    if (plane === 'cast' && exit2) result.exit2 = exit2;
    const ease = field(line, 'ease');
    if (['outcirc','inoutcubic'].includes(ease)) result.ease = ease;
    if (plane === 'backdrop' || plane === 'rotation') result.frame = backdropFrame();
    else if (isSlot) {
      result.frame = {};
      if (actors[plane] && (!image || overlay.has(plane) && masks[plane])) {
        result.frame[plane] = actors[plane];
        decorate(result.frame, plane);
        if (masks[plane]) result.frame.mask = { [plane]:masks[plane] };
      }
    } else result.frame = castFrame();
    return result;
  }
  function capture(index, command = '') {
    imageAt = undefined;
    staged = undefined;
    hold = 0;
    const frame = { ...backdropFrame(), ...castFrame() };
    entry = {};
    const signature = JSON.stringify(frame);
    // Keep an explicit repeat after a test even if it matches the last
    // unselected portrait. A focus-only command leaves the chosen cast intact.
    const repeat = assigned.size > 0 && variable.size > 0;
    for (const slot of assigned) {
      if (inactive.length) branchWrites.add(slot);
      variable.delete(slot);
    }
    if (previous !== signature || repeat) {
      const inheritPortraits = [...variable].filter(key => key !== 'focus');
      frames[index] = !image && inheritPortraits.length ? { ...frame, inheritPortraits } : frame;
    }
    assigned.clear();
    // A nested decision replaces the value only on paths that reached it.
    if (/^\[decision\b/i.test(command)) choices = [...inactive, ...(field(command, 'values') ?? '').split(';')];
    if (/^\[predicate\b/i.test(command)) {
      for (const slot of branchWrites) variable.add(slot);
      branchWrites.clear();
      const refs = field(command, 'references')?.split(';');
      inactive = refs && !refs.includes('*') ? [...new Set(choices.filter(value => !refs.includes(value)))] : [];
    }
    previous = signature;
    return frame;
  }
  return { frames, change, capture, transition, get focusChange() { return focusChange; } };
}
