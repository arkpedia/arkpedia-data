import { rawUrl } from '../../content/pin-upstream.mjs';
import { fetchAsset } from '../../../lib/assets/githubRetry.mjs';
import { levelKey } from './gamedata.mjs';
import { matrixBatches } from './levelfiles.mjs';
import { text } from './text.mjs';

const yostar = 'PuppiizSunniiz/ArknightsGameData_YoStar';
const table = 'excel/crisis_v2_table.json';
const englishPath = lock => `${lock.repositories[yostar].commit}/en_US/gamedata/${table}`;

// The regular EN level mirror omits recalRuneData even when it carries the maps.
export async function englishMatrix(lock) {
  const url = rawUrl(process.cwd(), yostar, `en_US/gamedata/${table}`);
  if (!url.endsWith(englishPath(lock))) throw new Error('Matrix pin differs from upstream lock');
  const response = await fetchAsset(url, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`${url} HTTP ${response.status}`);
  return (await response.json()).recalRuneData;
}

const professions = { WARRIOR: 1, SNIPER: 2, TANK: 4, MEDIC: 8, SUPPORT: 16, CASTER: 32, SPECIAL: 64, TOKEN: 128, TRAP: 256, PIONEER: 512 };
const tiles = { MELEE: 1, RANGED: 2 };

function mask(value, bits) {
  if (value == null || value === 'ALL' || value === 'NONE' || value === 0) return undefined;
  if (Number.isInteger(value)) return value;
  if (!Object.hasOwn(bits, value)) throw new Error('Unknown Matrix mask ' + value);
  return bits[value];
}

function effect({ key, selector, blackboard }) {
  const { professionMask, buildableMask, ...filters } = selector;
  const selected = Object.entries(filters).filter(([, value]) => value != null && value !== 'ALL' && value !== 'NONE');
  return {
    key,
    selector: { professionMask: mask(professionMask, professions), buildableMask: mask(buildableMask, tiles), ...Object.fromEntries(selected) },
    blackboard: blackboard.map(({ key, value, valueStr }) => valueStr != null ? { key, valueStr } : { key, value }),
  };
}

function display(value) {
  return text(value?.replace(/^#/, '').replace(/\\n/g, '\n').replace(/\r\n?/g, '\n'));
}

function buildStage(cn, en) {
  const stage = en ?? cn;
  const id = cn.stageId;
  if (en && (en.stageId !== id || en.levelId !== cn.levelId)) throw new Error('Mismatched Matrix level ' + id);
  if (!Object.keys(cn.runes).length || (en && Object.keys(cn.runes).length !== Object.keys(en.runes).length)) {
    throw new Error('Incomplete Matrix indicators ' + id);
  }
  const indicators = Object.values(stage.runes).sort((a, b) => a.sortId - b.sortId).map(rune => {
    const originalDescription = display(cn.runes[rune.runeId]?.packedRune.description);
    const description = display(en?.runes[rune.runeId]?.packedRune.description);
    if (!originalDescription || (en && !description)) throw new Error('Missing Matrix indicator ' + id + '/' + rune.runeId);
    return {
      id: rune.runeId, score: rune.score, essential: rune.essential, exclusion: rune.exclusiveGroupId,
      family: rune.packedRune.mutexGroupKey, icon: rune.runeIcon, description, originalDescription,
      effects: rune.packedRune.runes.map(effect),
    };
  });
  return {
    id, level: stage.levelId, code: display(stage.levelCode),
    name: display(en?.levelName), originalName: display(cn.levelName),
    origin: display(en?.sourceName), originalOrigin: display(cn.sourceName),
    originType: display(en?.sourceType), originalOriginType: display(cn.sourceType),
    description: display(en?.levelDesc), originalDescription: display(cn.levelDesc),
    series: display(en?.fixedRuneSeriesName), originalSeries: display(cn.fixedRuneSeriesName),
    logo: stage.logoId, pic: stage.mainPicId, medalScore: stage.juniorMedalScore,
    platedScore: stage.seniorMedalScore, indicators,
  };
}

export function buildMatrix({ cn, en, lock, previous }) {
  if (!Object.keys(en?.seasons ?? {}).length || !cn?.seasons) throw new Error('Missing Matrix seasons');
  const levels = matrixBatches({ tables: [['en', en], ['cn', cn]] });
  const batches = levels.map(({ id, number, startTs, table, stages }) => {
    const original = cn.seasons[id];
    const global = en.seasons[id];
    if (!original || !startTs || stages.length !== Object.keys(original.stages).length ||
        (global && (table !== 'en' || stages.length !== Object.keys(global.stages).length))) {
      throw new Error('Incomplete Matrix batch ' + id);
    }
    return {
      id, number, startTs, pic: original.picId, official: Boolean(global),
      stages: stages.map(row => {
        const stage = buildStage(original.stages[row.id], global?.stages[row.id]);
        if (!stage.originalName || (global && (!stage.name || !stage.description || !stage.series || !stage.origin || !stage.originType))) {
          throw new Error('Incomplete Matrix text ' + row.id);
        }
        return stage;
      }),
    };
  });
  if (batches.length !== Object.keys(cn.seasons).length) throw new Error('Missing Matrix batch');
  for (const old of previous?.batches ?? []) {
    const batch = batches.find(b => b.id === old.id);
    if (!batch || (old.official && !batch.official) || old.stages.some(s => !batch.stages.some(t => t.id === s.id))) {
      throw new Error('Matrix refresh would regress ' + old.id);
    }
  }
  const { repository, commit, folder } = lock.cnTables;
  return {
    schema: 1, source: `https://github.com/${repository}/blob/${commit}/${folder}/${table}`,
    englishSource: `https://github.com/${yostar}/blob/${englishPath(lock)}`,
    locale: 'zh_CN', note: 'Global text and start times where available, otherwise CN.',
    unlock: cn.constData.unlockLevelIds, batches,
  };
}

// Use exactly the published names and server for the ordinary stage records, also offline.
export function archiveLevels(archive) {
  return archive.batches.map(({ id, number, official, startTs, stages }) => ({
    id, number, startTs, table: official ? 'en' : 'cn',
    stages: stages.map(({ id, level, code, name }) => ({ id, level: levelKey(level), code, name })),
  }));
}
