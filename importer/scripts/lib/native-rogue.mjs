import { chapterSections } from './timo-chapters.mjs';
import { rogueStoryGroups } from './timo-library.mjs';

// A native group has its own section indices. An external catalogue refresh must
// keep its complete local chapter, even if the external reader later adds it.
export function putNativeRogue(library, entry, sections) {
  const { entries, chapters } = library;
  const at = entries.findIndex(item => item.id === entry.id);
  if (at >= 0) entries[at] = entry;
  else entries.splice(entries.findLastIndex(item => item.category === 'rogue') + 1, 0, entry);
  chapters[entry.id] = sections;
}

export function importIS7(library, table, readEpisode, now = Date.now()) {
  const theme = 'rogue_6';
  const topic = table.topics[theme];
  const detail = table.details[theme];
  if (!(topic?.startTime > 0 && topic.startTime * 1000 <= now) || !detail) throw Error('IS7 missing from Global story data.');
  if (!Object.keys(detail.archiveComp?.endbook?.endbook ?? {}).length || !detail.monthSquad?.month_team_1) {
    throw Error('Incomplete English IS7 archive.');
  }
  const output = new Map();
  // IS7 has an opening script. Losing it would renumber every ending.
  for (const { id, title, rows, startTime } of rogueStoryGroups(theme, topic, detail, () => true)) {
    if (startTime * 1000 > now) continue;
    if (!/^rogue_6(?:_month_team_\d+)?$/.test(id) || !rows.length) throw Error('Invalid IS7 story group: ' + id);
    if (rows.length < (library.chapters[id]?.length ?? 0)) throw Error('Missing IS7 sections in ' + id);
    const sections = rows.map(readEpisode);
    if (sections.some(section => !section)) throw Error('Missing English story script in ' + id);
    output.set(id, { sections });
    const entry = { id, category: 'rogue', title, url: '/story/read?chapter=' + id, from: 'tables' };
    putNativeRogue(library, entry, chapterSections(rows.map((row, index) => ({ ...row, index }))));
  }
  for (const { id } of library.entries) {
    if (/^rogue_6(?:_|$)/.test(id) && !output.has(id)) throw Error('Missing IS7 story group: ' + id);
  }
  return output;
}
