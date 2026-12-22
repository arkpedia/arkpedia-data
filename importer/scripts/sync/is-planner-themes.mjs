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
    const prefix = 'content-art/integrated-strategies/cg/pic_' + key + '_';
    const image = [...files].filter(path => path.startsWith(prefix) && path.endsWith('.webp')).sort()[0];
    const art = old?.art && files.has(old.art.slice(1)) ? old.art : image && '/' + image;
    if (!art && !old) {
      console.warn('Waiting for published planner artwork for ' + key);
      continue;
    }
    if (!art) throw Error('Lost published planner artwork for ' + key);
    const short = old && !(cnOnly && useEn) ? old.short : name.length <= 40 ? name : 'IS' + id;
    selected.push({ ...kept, id, name, short, art, focus: old?.focus ?? '50%', ...(!useEn && { cnOnly: true }) });
  }
  for (const { id } of previous) if (!selected.some(theme => theme.id === id)) throw Error('Lost IS' + id);
  if (!selected.length) throw Error('No playable IS themes');
  return selected.sort((a, b) => a.id - b.id);
}
