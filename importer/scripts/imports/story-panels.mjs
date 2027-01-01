/** Overlay commands are stateful, scoped by group and id. Unknown files must
 * never reach playback or accidentally reuse another character's portrait. */
import { backdrop, characterFile } from './story-illustrations.mjs';
import fs from 'node:fs';

// Exact file list from assets/dyn/avg/items at the pinned AVG revision.
const itemFiles = new Set(JSON.parse(fs.readFileSync(new URL('./story-items.json', import.meta.url))).files);
// Type 1 interludes use assets/dyn/cutin, a sibling of the AVG tree.
const cutinFiles = new Set(JSON.parse(fs.readFileSync(new URL('./story-cutins.json', import.meta.url))).files);

const groups = {
  charactercutin:'cutin', interlude:'interlude', avgdisplay:'display',
  timersticker:'timer', timerclear:'timer', theater:'theater',
  showitem:'item', hideitem:'item', cgitem:'cgitem', hidecgitem:'cgitem',
  imgeffect:'imgeffect', focusparam:'focusparam', warp:'warp',
  video:'trigger', gotopage:'trigger', tutorial:'trigger', startbattle:'trigger',
};
const inventories = new WeakMap();
const num = v => v != null && Number.isFinite(+v) ? +v : undefined;
const point = v => v?.split(',').map(num) ?? [];

export function panelCue(line, pictures, characters) {
  const cmd = /^\[(\w+)\b/.exec(line)?.[1].toLowerCase();
  if (!Object.hasOwn(groups, cmd)) return;
  const fields = Object.create(null);
  for (const m of line.matchAll(/[(,]\s*(\w+)\s*=\s*(?:"([^"]*)"|([^,)\s\]]+))/g)) {
    const key = m[1].toLowerCase();
    const value = (m[2] ?? m[3]).trim();
    fields[key] = key === 'char' ? value : value.toLowerCase();
  }
  const group = groups[cmd];
  const item = group === 'item' || group === 'cgitem';
  const id = fields.widgetid ?? fields.channel ?? fields.id ?? (item ? fields.image ?? '*' : group === 'interlude' ? '*' : '1');
  if (!/^[\w-]{1,64}$/.test(id) && !(id === '*' && (fields.clear === 'true' || cmd.startsWith('hide')))) return;
  const duration = num(fields.duration ?? fields.fadetime ?? fields.tsduration ?? fields.aduration ?? fields.sduration);
  const base = { kind:'panel', group, id, duration };
  if (group === 'display') {
    if (['bgover','charover','cgover'].includes(fields.slot)) base.plane = fields.slot;
    if (/^[1-5]$/.test(fields.layer)) base.layer = num(fields.layer);
  }
  if (group === 'cgitem' && fields.ease === 'outquad') base.ease = fields.ease;
  if (cmd === 'timerclear' && num(fields.afrom) === 1 && num(fields.ato) === 0) {
    base.opacityFrom = 1;
    base.opacity = 0;
  }
  const block = fields.block ?? fields.isblock;
  if (/^(true|false|1|0)$/.test(block)) {
    base.block = block === 'true' || block === '1';
    // Independent position, rotation, alpha, shape and scale channels
    // run concurrently. Keep their visual durations intact on a hold.
    const time = Math.max(duration ?? 0, (num(fields.pdelay) ?? 0) + (num(fields.pduration) ?? 0),
      ...['rduration','aduration','tsduration','sduration','fadetime'].map(k => num(fields[k]) ?? 0));
    if (base.block && time > (duration ?? 0)) base.blockTime = time;
  }
  if ((group === 'cutin' || group === 'item') && fields.fadestyle === 'horiz_expand_center') {
    base.fadeStyle = fields.fadestyle;
  }
  if (group === 'cutin') {
    if (fields.style === 'cutin') base.panelStyle = fields.style;
    if (Math.abs(num(fields.povx)) <= 640) base.povX = num(fields.povx);
  }
  if (group === 'item' && fields.style === 'photo') base.panelStyle = fields.style;
  if (group === 'interlude') {
    if (/^[0-3]$/.test(fields.style)) base.panelStyle = Number(fields.style);
    if (fields.char && fields.char.length <= 96 && !/[<>\u0000-\u001f]/.test(fields.char)) base.label = fields.char;
  }
  if (fields.tsfrom) [base.shapeScaleFrom, base.shapeScaleYFrom] = point(fields.tsfrom);
  if (fields.tsto) [base.shapeScale, base.shapeScaleY] = point(fields.tsto);
  if (group === 'theater') return { ...base, visible:fields.mode === 'true' };
  const name = fields.name;
  if (group === 'trigger') {
    // Mark game-only transitions. Never open a link, load video or start a battle.
    const trigger = { video:'video', startbattle:'battle', tutorial:'tutorial', gotopage:'home' }[cmd];
    const target = fields.stageid ?? fields.waitforsignal ?? fields.dest ?? fields.res?.match(/^video\/(?:\w+\/)?(\w+)\.mp4$/)?.[1];
    if (/^\w{1,64}$/.test(target ?? '')) return { ...base, trigger, target };
    return;
  }
  if (group === 'warp') return name === 'chiyu01' ? { ...base, motif:name } : undefined;
  if (group === 'focusparam') return fields.blur == null && !fields.effect ? { ...base, clear:true }
    : { ...base, grayscale:fields.effect === 'grayscale', blur:fields.blur === 'true' };
  if (group === 'imgeffect') {
    const motif = /^\$ib_(gateopen|screendistortion)$/.exec(name)?.[1];
    return motif ? { ...base, motif, bg:backdrop(fields.image, pictures, 'images') } : { ...base, clear:true };
  }
  const update = ['xto','yto','scalexto','pto','sto','ato','switch','entryfrom','entryto'].some(k => k in fields);
  if (cmd.startsWith('hide') || cmd === 'timerclear' || fields.clear === 'true' ||
      (!name && !update && ['cutin','display'].includes(group))) {
    return { ...base, clear:true };
  }
  if (group === 'timer') return { ...base, x:num(fields.x), y:num(fields.y), width:num(fields.width),
    size:num(fields.size), seconds:num(fields.time) };
  const [offsetX, offsetY] = point(fields.offset);
  const [width, height] = point(fields.size);
  const [xFrom, yFrom] = point(fields.pfrom), [xTo, yTo] = point(fields.pto);
  const cue = { ...base, x:offsetX ?? num(fields.offsetx ?? fields.x), y:offsetY ?? num(fields.y),
    width:width ?? num(fields.width), height, xFrom, yFrom, xTo:xTo ?? num(fields.xto), yTo:yTo ?? num(fields.yto),
    zoomFrom:point(fields.sfrom)[0] ?? num(fields.scalex), zoom:point(fields.sto)[0] ?? num(fields.scalexto),
    opacityFrom:num(fields.afrom), opacity:num(fields.ato) };
  if (fields.switch != null) cue.visible = fields.switch === 'true';
  if (!name && update && group === 'display') return { ...cue, entryFrom:num(fields.entryfrom), entryTo:num(fields.entryto) };
  if (group === 'display' && fields.style === 'animekv') {
    if (!/^(?:act47side_01|act49side_0[12]|act3mainss_0[12]|act4mainss_01)$/.test(name)) return { ...base, clear:true };
    return { ...cue, animeKv:name, entryFrom:num(fields.entryfrom), entryTo:num(fields.entryto) };
  }
  if (item) {
    const file = 'items/' + fields.image + '.png';
    if (!itemFiles.has(file)) return;
    return { ...cue, item:file, layer:num(fields.layer), moveTime:num(fields.pduration),
      moveDelay:num(fields.pdelay), opacityTime:num(fields.aduration), zoomTime:num(fields.sduration),
      rotationFrom:num(fields.rfrom), rotation:num(fields.rto), rotationTime:num(fields.rduration) };
  }
  if (/^[lmr]$/.test(fields.slot)) cue.slot = fields.slot;
  if (fields.maskid) cue.shape = fields.maskid.includes('square') ? 'square'
    : fields.maskid.includes('horizon') ? 'horizontal' : 'vertical';
  if (!name) return cue;
  if (group === 'interlude' && fields.type === '1') {
    const file = 'cutin/characters/' + name + '.png';
    if (!cutinFiles.has(file)) return { ...base, slot:cue.slot, clear:true };
    // Keep the mask center on the parent channel. The child sprite can
    // move inside it on its own timeline, independently of the backdrop.
    const { x:spriteX, y:spriteY, ...layer } = cue;
    return { ...layer, sprite:file, spriteX, spriteY,
      spriteDirection:['lin','rin'].includes(fields.direction) ? fields.direction : undefined,
      moveTime:num(fields.duration), opacityTime:num(fields.aduration), zoomTime:num(fields.sduration) };
  }
  if (fields.type === '2' || fields.style === 'bg') {
    cue.bg = backdrop(name, pictures);
  } else if (['bgeffect', 'effect'].includes(fields.style)) {
    cue.motif = /^\$eb?_([a-z0-9_]+)$/.exec(name)?.[1];
  } else if (group === 'cutin' || ['3','4'].includes(fields.type)) {
    if (characters && !inventories.has(characters)) inventories.set(characters, new Set(characters));
    cue.sprite = characterFile(name, inventories.get(characters));
  }
  return cue.sprite || cue.bg || cue.motif ? cue : { ...base, slot:cue.slot, clear:true };
}
