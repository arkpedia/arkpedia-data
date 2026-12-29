import { timoEntries } from './timo-chapters.mjs';
import { timoLibrary } from './timo-library.mjs';

const categories = ['main', 'side', 'mini', 'rogue', 'sandbox', 'extra', 'record', 'module'];
const types = { main: 'MAINLINE', side: 'ACTIVITY', mini: 'MINI_ACTIVITY', record: 'NONE' };

// Match the application's operator release gate, including its conservative date-only fallback.
function released(record, now) {
  if (!record || record.isFuture || record.releaseEstimate) return false;
  const at = record.releaseAt;
  if (/(?:Z|[+-]\d\d:\d\d)$/i.test(at) && Number.isFinite(Date.parse(at))) return Date.parse(at) <= now;
  const date = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(record.characterInfo?.['Release Date']?.trim());
  return !!date && Date.UTC(+date[1], +date[2] - 1, +date[3] + 2) <= now;
}

function available(entry, group, operators, now) {
  if (group.entryType !== types[entry.category]) return false;
  if (entry.category === 'record') {
    const name = /^story_(.+)_set_\d+$/.exec(entry.id)?.[1];
    return !!name && released(operators.get(name), now);
  }
  // All current Global MAINLINE groups use -1 for startTime. Events use
  // startTime, with startShowTime sometimes years after the actual premiere.
  const start = entry.category === 'main' && group.startTime === -1 ? group.startShowTime : group.startTime;
  return Number.isSafeInteger(start) && start > 0 && start * 1000 <= now;
}

export function putNative(library, entry, rows) {
  const { entries, chapters } = library;
  const at = entries.findIndex(item => item.id === entry.id);
  if (at >= 0) entries[at] = entry;
  else {
    const before = entries.findIndex(item => categories.indexOf(item.category) > categories.indexOf(entry.category)
      || (item.category === entry.category && ((entry.category === 'record' && item.title.localeCompare(entry.title) > 0)
      || (entry.category === 'main' && Number(item.id.slice(5)) > Number(entry.id.slice(5))))));
    entries.splice(before < 0 ? entries.length : before, 0, entry);
  }
  chapters[entry.id] = rows;
}

// The external reader numbers its own sections. Start from the latest external
// catalogue, then restore every published native slot before matching scripts.
// Even chapters which once matched the external numbering can diverge later.
export function nativeCatalogue(external, saved, ids) {
  const library = structuredClone(external);
  const entries = new Map(saved?.entries.map(entry => [entry.id, entry]));
  for (const id of ids) {
    const entry = entries.get(id);
    const rows = saved?.chapters[id];
    if (!entry || !rows?.length) throw Error('Missing native story catalogue for ' + id);
    putNative(library, entry, rows);
  }
  return library;
}

// The app matches the nth occurrence of each (code, title, tag) to the nth
// popup slot. Keep published slots, including gaps for scenes. Never reassign
// a bookmark when a new episode is inserted earlier in the official order.
export function mergeRows(id, rows, sections, previous = []) {
  const remaining = [...rows];
  const next = [...rows];
  let index = Math.max(-1, ...rows.map(row => row[0])) + 1;
  function take({ code, title, tag }) {
    const at = remaining.findIndex(([, c, t, k]) => c === code && t === title && k === tag);
    return at < 0 ? undefined : remaining.splice(at, 1)[0];
  }
  const old = new Map(previous.map(s => [s.path, take(s)]));
  if (old.size !== previous.length || new Set(sections.map(s => s.path)).size !== sections.length) {
    throw Error('Duplicate English story paths in ' + id);
  }
  const pending = [];
  const slots = new Map();
  for (const section of sections) {
    const { code, title, tag, path } = section;
    const slot = old.get(path) ?? take(section);
    const number = slot ? slot[0] : index++;
    const row = [number, code, title, tag];
    if (slot) {
      // Insert new parts before the next existing one, keeping external
      // interludes and gaps without renumbering later parts.
      next.splice(next.indexOf(slot), 1, ...pending, row);
      pending.length = 0;
    } else pending.push(row);
    const signature = JSON.stringify(row.slice(1));
    if (!slots.has(signature)) slots.set(signature, []);
    slots.get(signature).push(number);
    old.delete(path);
  }
  if (old.size) throw Error('Previously published English scripts missing from ' + id);
  next.push(...pending);
  // If two existing chapters with identical labels swap order upstream,
  // keep their original numbers aligned to their original paths.
  for (const [signature, indices] of slots) {
    if (indices.length < 2) continue;
    const matches = next.filter(row => JSON.stringify(row.slice(1)) === signature);
    if (matches.length !== indices.length) throw Error('Ambiguous chapter rows in ' + id);
    matches.forEach((row, i) => { row[0] = indices[i]; });
  }
  return next;
}

export function importReview({ library, review, reviewMeta, characters, operators, now, script,
  readEpisode, previous, hold }) {
  const short = id => id.split('_').slice(2).join('_');
  const ops = Object.fromEntries(Object.entries(characters)
    .filter(([id, op]) => id.startsWith('char_') && !op.isNotObtainable)
    .map(([id, op]) => [id, [id === 'char_002_amiya' ? 'Amiya (Caster)' : op.name, op.appellation]]));
  const releasedOperators = new Map(Object.keys(ops).map(id => [short(id), operators.get(id)]));
  const published = new Map(library.entries.map(entry => [entry.id, entry]));
  const output = new Map();
  for (const entry of timoLibrary({ review, ops }).entries) {
    const { id } = entry;
    if (!/^[a-z0-9_-]{1,80}$/i.test(id) || id in Object.prototype || id === 'index' || id === 'art') throw Error('Unsafe story ID: ' + id);
    const group = review[id];
    const current = published.get(id);
    const before = previous(id);
    if (!before && !available(entry, group, releasedOperators, now)) continue;
    const first = group.infoUnlockDatas?.[0]?.storyTxt;
    const intro = first?.replace(/[^/]+$/, id.startsWith('main_') ? id + '_zone_enter' : 'level_' + id + '_entry');
    const rows = first ? timoEntries({ review, reviewMeta, storyKeys: script(intro) ? [intro] : [] }, id) : [];
    const sections = [];
    let incomplete = !rows.length;
    for (const row of rows) {
      const section = readEpisode(row);
      if (section) sections.push(section);
      // Video-only openings and interludes have no English transcript.
      else if (!/^\[Video\(/im.test(script(row.storyTxt) ?? '')) incomplete = true;
    }
    if (incomplete || !sections.length) {
      if (before) throw Error('Incomplete published English chapter: ' + id);
      // Some old external chapters have no English script in the game mirror.
      if (!current) hold(id);
      continue;
    }
    const existing = library.chapters[id] ?? [];
    const merged = mergeRows(id, existing, sections, before);
    if (!current || !existing.length) {
      putNative(library, { ...entry, from: 'tables', url: '/story/read?chapter=' + id }, merged);
    } else if (JSON.stringify(merged) !== JSON.stringify(existing)) {
      putNative(library, { ...current, from: 'tables', nativeSections: true }, merged);
    }
    output.set(id, { sections });
  }
  return output;
}
