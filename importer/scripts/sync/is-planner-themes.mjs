// Phantom's original menu lives in the static pack. Sami's left half contains
// the title, so only the right illustration is used for narrow season cards.
function menuArt(id, key) {
  const root = '/content-art/integrated-strategies/topics/' + key;
  const entry = root + '_update/entrykeyvisuals/rogue_kv_default/';
  if (id === 2) {
    const base = root + '/modecommon/bg/rg1_mode_bg';
    return { art: base + '1.webp', rightArt: base + '2.webp' };
  }
  if (id === 3) return {
    art: entry + 'rg2_home_bg1.webp',
    rightArt: entry + 'rg2_home_bg2.webp',
    foreground: entry + 'rg2_home_role.webp',
  };
  if (id === 4) return { art: entry + 'rl3_home_kv_1_2.webp' };
  return { art: entry + 'bg.webp' };
}

// The archive and both builders share one selection, including on the day a theme opens.
export function selectThemes(en, cn, previous, files, now = Date.now() / 1000) {
  const current = new Map(previous.map(row => [row.id, row]));
  const selected = [];
  for (const key of new Set([...Object.keys(en.details), ...Object.keys(cn.details)])) {
    if (!/^rogue_[1-9]\d*$/.test(key)) continue;
    const id = Number(key.slice(6)) + 1;
    const old = current.get(id);
    const global = en.details[key] && en.topics[key];
    const useEn = global && global.startTime > 0 && global.startTime <= now;
    if (!useEn && old && !old.cnOnly) throw Error('Missing published Global theme ' + key);
    const topic = useEn ? global : cn.details[key] && cn.topics[key];
    if (!topic && !old) continue; // Unopened Global preload with no CN counterpart.
    if (!topic?.name?.trim()) throw Error('Missing topic metadata for ' + key);
    const { cnOnly, ...kept } = old ?? {};
    const name = !useEn && old?.cnOnly ? old.name : topic.name.trim().replaceAll("'", '’');
    const menu = menuArt(id, key);
    if (Object.values(menu).some(path => !files.has(path.slice(1)))) {
      if (old) throw Error('Lost published planner artwork for ' + key);
      console.warn('Waiting for published planner artwork for ' + key);
      continue;
    }
    const short = old && !(cnOnly && useEn) ? old.short : name.length <= 40 ? name : 'IS' + id;
    selected.push({ ...kept, id, name, short, ...menu, focus: old?.focus ?? '50%', ...(!useEn && { cnOnly: true }) });
  }
  for (const { id } of previous) if (!selected.some(theme => theme.id === id)) throw Error('Lost IS' + id);
  if (!selected.length) throw Error('No playable IS themes');
  return selected.sort((a, b) => a.id - b.id);
}
