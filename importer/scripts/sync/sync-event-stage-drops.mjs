/** Future farming guide. The timed CN stages tell us what drops, never when a
 * different server will open. The calendar owns dates and forecast labels. */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SERVER_TIME, serverDay } from '../../lib/time/servers.mjs';
import { COMPOSED } from '../content/cn-tables.mjs';
import { defaultNow } from '../lib/quarantine.mjs';

export function eventStageDrops({ stages, stageValidInfo }, activities, items, english) {
  const events = new Map();
  for (const [id, stage] of Object.entries(stages)) {
    if (stage.stageType !== 'ACTIVITY' || stage.difficulty !== 'NORMAL' || !stage.canBattleReplay || stage.isStoryOnly) continue;
    // A rerun keeps the original stage ID (act43side_06) but its own zone
    // (act43sre_zone1). Never give the rerun's dates or drops to the original.
    const activityId = stage.zoneId?.split('_')[0];
    const activity = activities.basicInfo[activityId];
    const window = stageValidInfo[id];
    // Only attribute a drop to the whole event when the game does too.
    if (!activity?.hasStage || !(window?.startTs > 0 && window.endTs > window.startTs) ||
        window.startTs !== activity.startTime || window.endTs !== activity.endTime) continue;
    const materials = new Set();
    const tier3 = [];
    for (const reward of stage.stageDropInfo?.displayRewards ?? []) {
      if (reward.type !== 'MATERIAL' || reward.dropType !== 'NORMAL') continue;
      const item = items.items[reward.id];
      if (item?.classifyType !== 'MATERIAL' || !['TIER_1', 'TIER_2', 'TIER_3'].includes(item.rarity)) continue;
      const material = english.items[reward.id]?.name ?? item.name;
      materials.add(material);
      if (item.rarity === 'TIER_3') tier3.push(material);
    }
    if (!materials.size) continue;
    const event = events.get(activityId) ?? { stageDrops: [], tier3: {} };
    event.stageDrops.push({ code: stage.code, materials: [...materials] });
    // Compatibility with the guide's older one-stage-per-T3-material table.
    for (const name of tier3) event.tier3[name] ??= stage.code;
    events.set(activityId, event);
  }
  if (!events.size) throw new Error('No repeatable CN activity drops found in the pinned tables');
  return events;
}

export function syncEventStageDrops(root = '.', now = defaultNow()) {
  const read = file => JSON.parse(fs.readFileSync(path.resolve(root, file), 'utf8'));
  const cn = path.join(process.env.ARKPEDIA_CN || COMPOSED, 'gamedata/excel');
  const en = path.join(process.env.ARKPEDIA_EN || '.cache/upstream/en-gamedata/en', 'gamedata/excel');
  const drops = eventStageDrops(read(path.join(cn, 'stage_table.json')), read(path.join(cn, 'activity_table.json')),
    read(path.join(cn, 'item_table.json')), read(path.join(en, 'item_table.json')));
  const materials = read('data/event_materials.json');
  const dir = path.resolve(root, 'data/events');
  const today = serverDay(now.getTime() / 1000, SERVER_TIME.en.offset);
  let count = 0;
  for (const file of fs.readdirSync(dir).filter(name => /^events_\d{4}\.json$/.test(name)).sort()) {
    const at = path.join(dir, file);
    const records = read(at);
    let changed = false;
    for (const event of records) {
      const row = drops.get(event.activityId);
      if (!row) continue;
      // Leave history intact as CN reuses earlier stages, even after reruns.
      const lastDay = event.global?.dateRange?.match(/\d{4}\/\d{2}\/\d{2}$/)?.[0];
      if (lastDay && lastDay < today) continue;
      if (JSON.stringify(row.stageDrops) !== JSON.stringify(event.stageDrops)) {
        event.stageDrops = row.stageDrops;
        changed = true;
      }
      // A rerun uses its own stageDrops. Do not rewrite the original's legacy entry.
      if (!event.activityId.endsWith('sre') && Object.keys(row.tier3).length) {
        const name = event.name.replace(/^\[[^\]]+\]\s*/, '');
        materials[name] = row.tier3;
      }
      count += row.stageDrops.length;
    }
    if (changed) fs.writeFileSync(at, JSON.stringify(records, null, 2) + '\n');
  }
  fs.writeFileSync(path.resolve(root, 'data/event_materials.json'), JSON.stringify(materials, null, 2));
  console.log('Imported ' + count + ' repeatable material stages for current and upcoming events');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) syncEventStageDrops();
