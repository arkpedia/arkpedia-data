import { rawUrl } from '../../content/pin-upstream.mjs';
import { fetchAsset } from '../../../lib/assets/githubRetry.mjs';
import { levelKey } from './gamedata.mjs';
import { text } from './text.mjs';

const mirror = 'PuppiizSunniiz/ArknightsGameData_YoStar';

// The regular EN mirror has the V3 levels and basicInfo, but omits the stage hierarchy.
export async function globalOperations(previous) {
  const url = rawUrl(process.cwd(), mirror, 'en_US/gamedata/excel/sandbox_perm_table.json');
  const response = await fetchAsset(url, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`${url} HTTP ${response.status}`);
  return operations(await response.json(), previous);
}

export function operations(table, previous = {}) {
  const topics = {};
  for (const [id, info] of Object.entries(table.basicInfo)) {
    if (info.topicTemplate !== 'SANDBOX_V3') continue;
    const detail = table.detail.SANDBOX_V3?.[id];
    if (!detail || !info.topicName || !info.topicStartTime) throw new Error('Incomplete Reclamation topic ' + id);
    const { storyStageData, exploreStageData, subStageData, randomMapPool, mainMapData } = detail;
    const maps = {}, previews = {};
    for (const [key, row] of Object.entries(subStageData)) {
      const level = levelKey(row.levelId);
      if (!level || row.subStageId !== key) throw new Error('Invalid Reclamation sublevel ' + key);
      maps[key] = level;
      if (row.mapPreviewId) previews[key] = row.mapPreviewId;
    }
    const stages = Object.values(detail.stageData).map(stage => {
      const story = storyStageData[stage.stageId];
      const explore = exploreStageData[stage.stageId];
      const node = Object.values(mainMapData.nodes).find(n => n.stageId === stage.stageId);
      if (!stage.code || !stage.name || Boolean(story) === Boolean(explore)) {
        throw new Error('Invalid Reclamation stage ' + stage.stageId);
      }
      // Preserve empty story slots. An undefined random pool (e.g. subStagePool_all)
      // carries no verified membership and must not be silently expanded to every map.
      const pool = randomMapPool[explore?.subStagePoolId];
      const slots = story ? story.subStageIdList : pool ? Object.keys(pool.elements) : [];
      if ((story && !slots.some(Boolean)) || slots.some(key => key && !Object.hasOwn(maps, key))) {
        throw new Error('Invalid Reclamation map reference ' + stage.stageId);
      }
      return {
        id: stage.stageId, code: stage.code, name: text(stage.name), description: text(stage.description),
        zone: mainMapData.zones[node?.zoneId]?.name ?? null,
        pool: explore?.subStagePoolId ?? null, slots,
      };
    });
    if (!stages.length || !Object.keys(maps).length || new Set(Object.values(maps)).size !== Object.keys(maps).length) {
      throw new Error('Incomplete Reclamation levels ' + id);
    }
    topics[id] = { name: text(info.topicName), start: info.topicStartTime, stages, maps, previews };
  }
  for (const [id, old] of Object.entries(previous)) {
    if (!topics[id] || old.stages.some(s => !topics[id].stages.some(t => t.id === s.id))
      || Object.keys(old.maps).some(key => !topics[id].maps[key])) throw new Error('Reclamation data would regress ' + id);
  }
  return topics;
}

export function operationMetadata(topics) {
  const result = new Map();
  for (const topic of Object.values(topics)) {
    for (const [key, level] of Object.entries(topic.maps)) {
      const parents = topic.stages.filter(s => s.slots.includes(key));
      const story = parents.filter(s => !s.pool);
      const labels = story.length ? story : parents;
      result.set(level, {
        code: key, name: labels.map(s => s.name).join(' / ') || topic.name,
        description: labels.length === 1 ? labels[0].description : null,
      });
    }
  }
  return result;
}
