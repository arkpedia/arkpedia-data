/** Compile a small set of AVG directives into data. No command, URL or path
 * from a script reaches the player. Media files are outside the importer. */
const audio = new Map([
  ['playmusic', 'music'], ['stopmusic', 'stopMusic'], ['musicvolume', 'musicVolume'],
  ['playsound', 'sound'], ['stopsound', 'stopSound'], ['soundvolume', 'soundVolume'],
]);
const slots = new Map([['l','l'], ['left','l'], ['m','m'], ['middle','m'], ['center','m'], ['r','r'], ['right','r']]);
const numeric = value => value && Number.isFinite(Number(value)) ? Number(value) : undefined;
const point = value => value?.split(',').map(numeric) ?? [];
const unit = value => value >= 0 && value <= 1 ? value : undefined;
// Omitted fields use the command's own clock. A malformed field is
// different from an omission. A reviewed repair can supply a value
// before this point (notably the immediate act16d5 reveal).
function motionDuration(command, fields, line) {
  const value = fields.duration ?? fields.fadetime ?? (command === 'charslot' ? fields.aduration : undefined);
  if (value != null) return numeric(value);
  if (command === 'blocker' || command === 'curtain') {
    if (!/[(,]\s*(?:duration|fadetime)\s*=/i.test(line)) return .4;
  } else if (command === 'focusout' || command.endsWith('tween')) return 0;
}

// Only known tween names travel to the browser. The numbered entries are
// the corresponding Linear, OutQuad and InOutQuad tween enum values.
const easing = new Set(['linear','insine','outsine','inoutsine','outquad','inoutquad','outcubic',
  'inoutcubic','inquart','inoutquart','outquint','inoutquint','inexpo','incirc','outcirc',
  'outback','outbounce','inoutbounce','outflash']);
function tween(value) {
  const name = ({ 1:'linear', 6:'outquad', 7:'inoutquad' })[value] ?? value;
  return easing.has(name) ? { ease:name } : {};
}
function filterAmount(value) {
  if (value === 'chaos_none') return 0;
  if (value === 'chaos_hard') return 1;
  return unit(numeric(value));
}
function color({ r, g, b }) {
  const rgb = [r, g, b].map(numeric);
  if (!rgb.every(n => n >= 0 && n <= 255)) return;
  // The scripts mix normalized triples and byte triples.
  const scale = Math.max(...rgb) <= 1 ? 255 : 1;
  return '#' + rgb.map(n => Math.round(n * scale).toString(16).padStart(2, '0')).join('');
}

function actor(fields, timing) {
  const slot = slots.get(fields.slot ?? (fields.name === 'lfte' ? 'left' : fields.name));
  const [xFrom, yFrom] = point(fields.posfrom);
  const [x = numeric(fields.xpos), y = numeric(fields.ypos ?? fields.y)] = point(fields.posto);
  const opacityFrom = unit(numeric(fields.afrom)), opacity = unit(numeric(fields.ato));
  // Equal endpoints still establish a position or opacity for later turns.
  const placed = [x, xFrom, y, yFrom, opacity, opacityFrom].some(n => n != null);
  const pivot = point(fields.poszoom);
  const action = fields.action === 'shakemove' ? 'shake' : fields.action ?? fields.type ?? (placed ? 'move' : undefined);
  // Two consecutive, unnamed jumps in the Popukar record move the whole
  // visible cast down then back. Never guess a slot for an invalid name.
  const groupJump = !fields.name && !fields.slot && fields.type === 'jump';
  if ((!slot && !groupJump) || !['move','jump','shake','exit','zoom'].includes(action)) return;
  const random = ({ true:90, false:0 })[fields.random] ?? numeric(fields.random);
  return { kind:'actor', slot, action, ...timing, xFrom, yFrom, x, y, opacityFrom, opacity, ...tween(fields.ease),
    ...(fields.type && !groupJump && (x != null || y != null) && { relative:true }),
    ...(fields.iscopy === 'true' && { copy:true }),
    ...(['true','false'].includes(fields.end) && { end:fields.end === 'true' }),
    ...(fields.grad === 'true' && { gradient:true }),
    ...(action === 'shake' && random >= 0 && random <= 180 && { randomness:random }),
    ...(numeric(fields.aduration) >= 0 && { opacityTime:numeric(fields.aduration) }),
    ...(groupJump && { groupJump:true }), ...(fields.loop === 'true' && { repeat:true }),
    ...(action === 'exit' && ['left','right','up','down'].includes(fields.direction) && { exit:fields.direction }),
    ...(pivot.length === 2 && pivot.every(n => unit(n) != null) && { pivot }),
    power:numeric(fields.power ?? fields.pwoer), times:numeric(fields.times ?? fields.time), zoom:numeric(fields.scale) };
}

export function storyCues(variables) {
  const sounds = new Map(Object.entries(variables).map(([alias, value]) => [alias.toLowerCase(), value]));
  function stem(key) {
    if (!key) return;
    const source = key.startsWith('$') ? sounds.get(key.slice(1)) : key;
    if (typeof source !== 'string' || !/^sound_beta_2\/(?:[a-z0-9_#-]+\/)*[a-z0-9_'-]+$/i.test(source)) return;
    return source.split('/').at(-1).toLowerCase();
  }
  function sound(kind, fields) {
    // Broca's EN record spells both aliases with an extra sys_ prefix.
    // Only use the matching exported pair when neither requested name exists.
    if (kind === 'music' && fields.key === '$sys_friend_loop' && fields.intro === '$sys_friend_intro' &&
        !sounds.has('sys_friend_loop') && !sounds.has('sys_friend_intro') &&
        stem('$friend_loop') === 'm_sys_friend_loop' && stem('$friend_intro') === 'm_sys_friend_intro') {
      fields = { ...fields, key:'$friend_loop', intro:'$friend_intro' };
    }
    // Il Siracusano references this exact Player/p_atk effect twice.
    // EN omits the variable, while the game contains the matching file.
    // Prefer any upstream definition and never infer other missing aliases.
    let key = kind === 'sound' && fields.key === '$p_atk_smg_n' && !sounds.has('p_atk_smg_n')
      ? 'p_atk_smg_n' : stem(fields.key);
    if (!key && kind === 'sound') {
      // Three EN PlaySound typos supply an exported filename instead of
      // the variable. Require an exact stem match, never a free-form name.
      if (['d_avg_cloakmovement','d_avg_clothmovement'].includes(fields.key)
        && stem('$' + fields.key) === fields.key) key = fields.key;
      if (fields.key === '$d_gen_doorknockquite' && !sounds.has('d_gen_doorknockquite')
        && stem('$doorknockquite') === 'd_gen_doorknockquite') key = 'd_gen_doorknockquite';
    }
    if ((kind === 'music' || kind === 'sound') && !key) return;
    const intro = stem(fields.intro);
    const channel = /^[a-z0-9_-]+$/.test(fields.channel ?? '') ? fields.channel : undefined;
    const loop = kind === 'music' || fields.loop === 'true' ? true : undefined;
    const volume = numeric(fields.volume);
    if ((kind === 'musicVolume' || kind === 'soundVolume') && volume == null) return;
    const fade = numeric(fields.crossfade ?? fields.fadetime ?? fields.duration ?? fields.time);
    // Two rain loops specify both a six-second entry and a two-second
    // cross time. Keep the two envelopes independent.
    const crossTime = numeric(fields.crosstime);
    // A clip's length does not specify a script hold. Only an explicit
    // blocking stop supplies a finite fade interval here.
    const wait = kind === 'stopSound' && fade > 0 && (fields.block ?? fields.isblock) === 'true';
    return { kind, key, intro:intro === key ? undefined : intro, channel, loop, volume,
      fade, ...(crossTime >= 0 && { crossTime }), delay:numeric(fields.delay), ...(wait && { block:true }) };
  }
  return line => {
    if (/^\[dialog\(/i.test(line)) {
      const duration = numeric(/\b(?:fadetime|time)\s*=\s*([\d.]+)\s*[,)]/i.exec(line)?.[1]);
      if (duration >= 0) return { kind:'dialog', duration, ...(/\bblock\s*=\s*(?:true|1)\s*[,)]/i.test(line) && { block:true }) };
      return;
    }
    const command = /^\[(playmusic|stopmusic|musicvolume|playsound|stopsound|soundvolume|camerashake|cameraeffect|blocker|imagetween|backgroundtween|largebgtween|characteraction|charslot|focusout|curtain|bgeffect|effect)\b/i.exec(line)?.[1].toLowerCase();
    if (!command || (command === 'charslot' && !/\b(?:action|posfrom|posto|afrom|ato)\s*=/i.test(line))) return;
    const fields = Object.create(null);
    // Repeated keys follow the script's field order. In the few EN
    // tweens with conflicting durations, keep the final declaration.
    for (const match of line.matchAll(/[(,]\s*(\w+)\s*=\s*(?:"([^"]*)"|([^,)\s\]]+))/g)) {
      fields[match[1].toLowerCase()] = (match[2] ?? match[3]).trim().toLowerCase();
    }
    if (audio.has(command)) return sound(audio.get(command), fields);
    const duration = motionDuration(command, fields, line);
    const delay = numeric(fields.delay);
    const block = fields.block ?? fields.isblock;
    const requested = block === 'true' || block === '1';
    // The compact reader format implicitly holds fades. The EN script
    // only waits on an explicit request. A curtain clear never waits.
    const timing = { duration, delay };
    if (command === 'blocker') {
      if (!requested && (duration > 0 || delay > 0)) timing.block = false;
    } else if (requested && (duration > 0 || duration == null && command === 'cameraeffect') &&
        !(command === 'curtain' && fields.direction == null)) timing.block = true;
    switch (command) {
      case 'curtain': {
        if (fields.direction == null) return { kind:'curtain', ...timing };
        const direction = numeric(fields.direction);
        const amount = unit(numeric(fields.fillto));
        if (!Number.isInteger(direction) || direction < 0 || direction > 7 || amount == null) return;
        return { kind:'curtain', direction, ...timing, amount, amountFrom:unit(numeric(fields.fillfrom)),
          opacityFrom:unit(numeric(fields.afrom)), opacity:unit(numeric(fields.ato ?? fields.a)),
          ...(['true','false'].includes(fields.grad) && { gradient:fields.grad === 'true' }) };
      }
      case 'focusout': {
        if (!['bg', 'cg', 'char', 'lbg', 'cgitem'].includes(fields.type) || unit(numeric(fields.to)) == null) return;
        return { kind:'focus', target:fields.type, ...timing, amount:unit(numeric(fields.to)), amountFrom:unit(numeric(fields.from)),
          ...(/^[a-z0-9_-]{1,100}$/.test(fields.id ?? '') && { focusId:fields.id }) };
      }
      case 'bgeffect':
      case 'effect': {
        const layer = numeric(fields.layer);
        if (layer != null && (!Number.isInteger(layer) || layer < 0 || layer > 16)) return;
        const motif = /^\$eb?_([a-z0-9_]+)$/.exec(fields.name)?.[1];
        if (!motif && (fields.name || command === 'effect')) return;
        return { kind:command === 'effect' ? 'impact' : 'ambient', motif, layer, ...timing,
          ...(['1','3'].includes(fields.flip) && { flip:true }), ...(['2','3'].includes(fields.flip) && { flipY:true }),
          x:numeric(fields.x), y:numeric(fields.y ?? fields.ypos), rotation:numeric(fields.roz),
          rotationX:numeric(fields.rox), rotationY:numeric(fields.roy), z:numeric(fields.z), scaleY:numeric(fields.yscale),
          xTo:numeric(fields.xto), yTo:numeric(fields.yto), moveTime:numeric(fields.movetime),
          ...(fields.fade === 'true' && { fadeEffect:true }) };
      }
      case 'camerashake':
        if (fields.stop === 'true') return { kind:'shake', duration:0, x:0, y:0 };
        return { kind:'shake', ...timing, x:numeric(fields.xstrength ?? fields.strength), y:numeric(fields.ystrength ?? fields.strength),
          ...(numeric(fields.vibrato) !== 30 && { vibrato:numeric(fields.vibrato) }),
          ...(numeric(fields.randomness) !== 90 && { randomness:numeric(fields.randomness) }),
          ...(fields.fadeout === 'false' && { fadeout:false }) };
      case 'blocker': {
        const opacity = fields.a == null ? 1 : unit(numeric(fields.a));
        if (opacity == null) return;
        const wipe = fields.style === 'slider' ? { style:'slider', inverse:fields.inverse === 'true' } : {};
        const initR = numeric(fields.initr);
        return { kind:'fade', ...timing, ...wipe, ...tween(fields.ease),
          color:color({ r:'0', g:'0', b:'0', ...fields }), opacity, opacityFrom:unit(numeric(fields.afrom)),
          colorFrom:color({ r:fields.rfrom, g:fields.gfrom, b:fields.bfrom }),
          ...(initR >= 0 && initR <= 255 && { initR }),
          ...(fields.image === 'blocker_movi' && { image:'images/blocker_movi.png' }) };
      }
      case 'cameraeffect':
        if (!['grayscale','colorinverse','chaos'].includes(fields.effect)) return;
        return { kind:'filter', ...timing, effect:fields.effect, amount:filterAmount(fields.amount ?? fields.to) ?? (fields.keep === 'true' ? 1 : 0),
          amountFrom:filterAmount(fields.initamount ?? fields.from) };
      case 'characteraction':
      case 'charslot':
        return actor(fields, timing);
      case 'imagetween':
      case 'backgroundtween':
      case 'largebgtween': {
        const zoomFrom = numeric(fields.xscalefrom ?? fields.yscalefrom ?? fields.xfromscale ?? fields.yfromscale);
        const zoom = numeric(fields.xscaleto ?? fields.yscaleto ?? fields.xscale ?? fields.yscale);
        const scaleYFrom = numeric(fields.yscalefrom ?? fields.yfromscale);
        const scaleY = numeric(fields.yscaleto ?? fields.yscale);
        return { kind:'pan', ...timing, ...tween(fields.ease ?? fields.else),
          xFrom:numeric(fields.xfrom ?? fields.x), yFrom:numeric(fields.yfrom ?? fields.y),
          x:numeric(fields.xto ?? fields.x), y:numeric(fields.yto ?? fields.yt ?? fields.y),
          zoomFrom, zoom, ...(scaleYFrom != null && scaleYFrom !== zoomFrom && { scaleYFrom }),
          ...(scaleY != null && scaleY !== zoom && { scaleY }) };
      }
    }
  };
}

/** Elapsed explicit delays within a turn. Scene boundaries, empty staging
 * commands and caption-only metadata do not advance the reader's line. */
export function storyClock() {
  let at = 0;
  return (line, cue) => {
    const delay = /^\[delay\(\s*time\s*=\s*"?([\d.]+)/i.exec(line)?.[1];
    if (delay && Number.isFinite(+delay)) at += +delay;
    if (cue && at) cue.at = Math.round(at * 1000) / 1000;
    if (!line.startsWith('[') || /^\[(?:name\s*=|multiline\b)[^\]]*\]\s*\S/i.test(line)
      || /^\[(?:sticker|subtitle)\(.*\btext="[^"]+/i.test(line) || /^\[decision\(/i.test(line)
      || /^\[predicate\(.*references="[^*"]/i.test(line)) at = 0;
    return cue;
  };
}
