import { SERVER_TIME, serverDay } from '../../lib/time/servers.mjs';

// Six early sets kept their CN opening dates in the English equipment
// table. Match each to its Global debut via the event IDs and episodes
// verified against the CN/Global pairs in events/events_2022.json.
const moduleDebuts = {
  '2021-08-03': 'act12side', '2021-09-17': 'main_9', '2021-10-15': 'act9mini',
  '2021-11-01': 'act13side', '2021-12-21': 'act14side', '2022-01-25': 'act15side',
};

// The Stormwatch and Lingering Echoes groups have an early year and
// month respectively in handbook_info. Their individual unlock medals
// (medal_table.displayTime) agree with the Global event openings.
const recordDebuts = { '2021-03-17': 'main_9', '2022-11-27': 'act18side' };

export function storyReleaseDates(entries, { review, rogue, stages, activities, sandbox, handbook, equipment }, now) {
  const day = seconds => Number.isSafeInteger(seconds) && seconds > 0 && seconds * 1000 <= now
    ? serverDay(seconds, SERVER_TIME.en.offset).replaceAll('/', '-') : undefined;
  const episodes = new Map();
  for (const stage of Object.values(stages)) {
    // EP 15 onward use event zones instead of main_N in stages-content.
    const episode = stage.kind === 'story' && /^EP (\d+)$/.exec(stage.label);
    if (episode) episodes.set('main_' + Number(episode[1]), stage.release_date);
  }
  const records = new Map();
  for (const operator of Object.values(handbook.handbookDict)) {
    for (const row of Object.values(operator.handbookAvgList)) records.set(row.storySetId, row.storyGetTime);
  }
  function debut(timestamp, corrections) {
    const date = day(timestamp);
    const id = corrections[date];
    return id ? episodes.get(id) ?? day(review[id]?.startTime) : date;
  }
  function release({ category, id }) {
    switch (category) {
      case 'main': return episodes.get(id);
      case 'side': case 'mini': return day(review[id]?.startTime);
      case 'record': return debut(records.get(id), recordDebuts);
      case 'module': return debut(equipment.equipDict[id]?.uniEquipGetTime, moduleDebuts);
      case 'extra': return day(activities.basicInfo[id]?.startTime) ?? stages[id]?.release_date;
      case 'sandbox': return day(sandbox.basicInfo[id]?.topicStartTime ?? activities.basicInfo[id]?.startTime);
      case 'rogue': {
        if (id === 'rogue_0') return day(activities.basicInfo.act12d6?.startTime); // Ceobe's Fungimist
        const [theme, squad] = id.split('_month_team_');
        const opening = rogue.topics[theme]?.startTime;
        if (!squad) return day(opening);
        const start = rogue.details[theme]?.monthSquad?.['month_team_' + squad]?.startTime;
        return day(start === 0 && squad === '1' ? opening : start);
      }
    }
  }
  const dates = {};
  for (const entry of entries) {
    const date = release(entry);
    if (date) (dates[date] ??= []).push(entry.id);
  }
  return dates;
}
