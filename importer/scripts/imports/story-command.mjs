/** Reviewed misspellings in the EN scripts. Never rewrite a dialogue row,
 * quoted value, unknown command or an already present canonical field. */
const aliases = {
  character: {
    nameage:'name', foucs:'focus', fpcus:'focus', blo:'block', blok:'block', blockl:'block',
    fedetime:'fadetime', fadeitme:'fadetime', fadetim:'fadetime', fadtime:'fadetime',
    fadetiem:'fadetime', fatetime:'fadetime', faetime:'fadetime', fadeime:'fadetime',
  },
  charslot: {
    bstrart:'bstart', ocus:'focus', foucs:'focus', pfrom:'posfrom', poasfrom:'posfrom', posform:'posfrom',
    charslot:'posto', isblocke:'isblock', blocker:'block', duraiton:'duration', duratin:'duration', duratio:'duration',
  },
  image: { fxscale:'xscale', yscalet:'yscale', adetime:'fadetime' },
  background: { xsclae:'xscale', ysclae:'yscale' },
  gridbg: { blok:'block' },
  playmusic: { volu7me:'volume' },
  playsound: { volum:'volume', voluyme:'volume', delai:'delay' },
  stopmusic: { faddetime:'fadetime', fadeetime:'fadetime', fdetime:'fadetime' },
  stopsound: { fedatime:'fadetime' },
};
const clear = { chaa:'character', charslsot:'charslot', dialo:'dialog', dialogs:'dialog' };
const actions = { stopmucis:'stopmusic', musicvolune:'musicvolume' };

// Accept only a single, explicit, nonnegative number. Bare [Delay],
// negative waits and conflicting keys do not provide a usable duration.
function delayAlias(line) {
  const duration = /^\[(?:delay|delay9ti)\s*=\s*(\d+(?:\.\d*)?|\.\d+)\]$/i.exec(line)?.[1]
    ?? /^\[(?:delay=?|dalay|daley|dealy|delat|delau|delayt|delya)\(\s*(?:time|timw|times|tinme|fadetime|yime|timr|t|title_test)\s*=\s*(\d+(?:\.\d*)?|\.\d+)\s*\)\]$/i.exec(line)?.[1];
  return duration && Number.isFinite(+duration) ? '[delay(time=' + duration + ')]' : line;
}

export function normalizeStoryCommand(line) {
  if (/^\[d/i.test(line) && !/^\[delay\(\s*time\s*=/i.test(line)) {
    const delay = delayAlias(line);
    if (delay !== line) return delay;
  }
  // Franka's record double-wraps exactly one cast clear.
  if (line === '[[character(fadetime=0.3)]]') return line.slice(1, -1);
  const match = /^\[(\w+)([\](])/.exec(line);
  if (!match) return line;
  const kind = match[1].toLowerCase();
  if (Object.hasOwn(clear, kind) && /^\[\w+\]$/.test(line)) return '[' + clear[kind] + ']';
  if (Object.hasOwn(actions, kind)) return '[' + actions[kind] + line.slice(match[1].length + 1);
  if (kind === 'charactercutin' && !/\bfadestyle\s*=/i.test(line)) {
    return line.replace(/"(?:\\.|[^"\\])*"|([(,]\s*fadestyle)\s*:(?=\s*"(?:horiz_expand_center|fade)")/ig,
      (original, field) => field ? field + '=' : original);
  }
  if (kind === 'palysound') {
    // Only three misspelled calls use name= instead of key=. The sound
    // reader separately requires the exact matching EN variable and stem.
    return line.replace(/^\[palysound\(name=(?="(?:d_avg_clo(?:ak|th)movement|\$d_gen_doorknockquite)"(?:,volume=[\d.]+)?\)\]$)/i,
      '[playsound(key=');
  }
  if (!Object.hasOwn(aliases, kind)) return line;
  const keys = aliases[kind];
  return line.replace(/"(?:\\.|[^"\\])*"|([(,]\s*)(\w+)(?=\s*=)/g, (original, separator, word) => {
    const key = word?.toLowerCase();
    if (!key || !Object.hasOwn(keys, key) || new RegExp('[(,]\\s*' + keys[key] + '\\s*=', 'i').test(line)) return original;
    return separator + keys[key];
  });
}
