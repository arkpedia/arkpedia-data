import { mergeRows, putNative } from './story-reader-catalogue.mjs';

// The English game archive exposes script paths and squad opening dates.
// The external reader's section labels alone do not identify a script.
function* nativeGroups(theme, topic, detail) {
  const number = theme.slice(6);
  const episode = (key, storyName) => ({ storyTxt: key?.toLowerCase(), storyName });
  const rows = [episode(`obt/roguelike/ro${number}/level_rogue${number}_entry`, 'Prologue')];
  for (const book of Object.values(detail.archiveComp.endbook.endbook)) {
    rows.push(episode(book.avgId, book.title));
    for (const part of Object.values(book.clientEndbookItemDatas ?? {})) {
      rows.push(episode(part.textId, `${book.title} - ${part.endbookName}`));
    }
  }
  yield { id: theme, title: topic.name, rows };
  let month = 0;
  for (const [key, squad] of Object.entries(detail.monthSquad ?? {})) {
    const chat = detail.archiveComp.chat?.chat?.[squad.chatId];
    const parts = Object.values(chat?.clientChatItemData ?? chat?.chatItemList ?? {});
    yield { id: `${theme}_${key}`, title: `${topic.name} · M${++month} - ${squad.teamName}`, startTime: squad.startTime,
      rows: parts.map(part => episode(part.chatStoryId, `Floor ${part.chatFloor ?? part.floor}`)) };
  }
}

// IS7 was the first season imported as native chapters. Leave older seasons
// with their published catalogue, and discover later Global seasons by ID.
export function importNativeRogue(library, table, readEpisode, now = Date.now(), previous = () => undefined) {
  const output = new Map();
  for (const [theme, topic] of Object.entries(table.topics)) {
    if (!/^rogue_\d+$/.test(theme) || Number(theme.slice(6)) < 6 ||
        !(topic.startTime > 0 && topic.startTime * 1000 <= now)) continue;
    const detail = table.details[theme];
    if (!Object.keys(detail?.archiveComp?.endbook?.endbook ?? {}).length ||
        (theme === 'rogue_6' && !detail.monthSquad?.month_team_1)) throw Error('Incomplete English IS archive: ' + theme);
    for (const { id, title, rows, startTime } of nativeGroups(theme, topic, detail)) {
      if (startTime * 1000 > now) continue;
      if (!/^rogue_\d+(?:_month_team_\d+)?$/.test(id) || !rows.length) throw Error('Invalid IS story group: ' + id);
      if (rows.length < (library.chapters[id]?.length ?? 0)) throw Error('Missing IS sections in ' + id);
      const sections = rows.map(readEpisode);
      if (sections.some(section => !section)) throw Error('Missing English story script in ' + id);
      output.set(id, { sections });
      const entry = { id, category: 'rogue', title, url: '/story/read?chapter=' + id, from: 'tables' };
      putNative(library, entry, mergeRows(id, library.chapters[id] ?? [], sections, previous(id)));
    }
  }
  if (!output.has('rogue_6')) throw Error('IS7 missing from Global story data.');
  for (const entry of library.entries) {
    if (entry.category === 'rogue' && entry.from === 'tables' && !output.has(entry.id)) throw Error('Missing IS story group: ' + entry.id);
  }
  return output;
}
