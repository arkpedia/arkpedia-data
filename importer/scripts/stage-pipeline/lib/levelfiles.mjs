// The level files present on disk. Content resolution needs this: 168 event
// levels have no stage row at all, and the Battleplan seasons are matched to
// their operations by filename, so "what is in the dump" is an input.
//
// The EN folder only, deliberately. A level file here becomes a stage record even
// without a stage_table row (synthetic.mjs), so listing the CN mirror too would mint
// CN-only stages Global has not got. The CN fallback in gamedata.mjs (levelFile) is
// for stages the EN tables already name. Three families are declared exceptions, all
// below: cnSeasonLevels() (a Battleplan season CN has run and Global has not),
// matrixLevels() (the Holographic Combat Matrix, which a mode table lists level by level)
// and cnTopicLevels() (an Integrated Strategies theme CN has run and Global has not).
import fs from 'node:fs';
import path from 'node:path';
import { cnExcel, cnLevelsDir, excel, levelFile, levelKey, levelsDir } from './gamedata.mjs';
import { list } from './text.mjs';

export function levelIds(dir = levelsDir) {
  const out = new Set();
  const walk = (abs, rel) => {
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      const next = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(abs, e.name), next);
      else if (e.name.endsWith('.json')) out.add(next.slice(0, -5).toLowerCase());
    }
  };
  if (!fs.existsSync(dir)) {
    throw new Error(`no level files under ${dir}\n  the EN sparse checkout needs en/gamedata/levels`);
  }
  walk(dir, '');
  return out;
}

// Contingency Contract Battleplan operations: obt/crisis/v2/level_crisis_v2_<season>-<n>.
const CRISIS_FOLDER = ['obt', 'crisis', 'v2'];
const CRISIS_FILE = /^level_crisis_v2_(\d+)-\d+\.json$/i;

/** Season numbers of a crisis_v2_table's seasonInfoDataMap ('crisis_v2_season_5_1' is 5). */
export function battleplanSeasonNumbers(seasons) {
  const out = new Set();
  for (const seasonId of Object.keys(seasons || {})) {
    const match = /season_(\d+)/.exec(seasonId);
    if (match) out.add(Number(match[1]));
  }
  return out;
}

/**
 * The ONE kind of CN-only level that becomes a stage: an operation of a Battleplan
 * season the CN table lists and the EN table does not yet.
 *
 * CN runs a season about half a year before Global, on maps a reader prepares for in
 * advance, and the season's contracts are already published from CN snapshots; without
 * its operations the page has no map and no enemies for them. The rule is deliberately
 * this narrow. A level qualifies only if it sits in the Battleplan folder, its season
 * number is a row of the CN season table, that number is not an EN season, and the EN
 * mirror has no such file. So no other CN-only stage arrives, and once Global runs the
 * season its EN level files and EN season row take over with nothing to remove here.
 *
 * Returns level keys in the form levelIds() uses. Empty when the CN tables are not on
 * disk: the build then publishes what Global has, as before.
 */
export function cnSeasonLevels(enLevels, {
  enSeasons = excel('crisis_v2_table').seasonInfoDataMap,
  cnSeasons = cnExcel('crisis_v2_table')?.seasonInfoDataMap,
  dir = cnLevelsDir,
} = {}) {
  const out = [];
  const global = battleplanSeasonNumbers(enSeasons);
  const ahead = [...battleplanSeasonNumbers(cnSeasons)].filter((number) => !global.has(number));
  if (!ahead.length) return out;
  // The mirrors do not agree on case, so each folder is found by name, not spelled.
  let folder = dir;
  for (const part of CRISIS_FOLDER) {
    if (!fs.existsSync(folder)) return out;
    const found = fs.readdirSync(folder, { withFileTypes: true }).find((e) => e.isDirectory() && e.name.toLowerCase() === part);
    if (!found) return out;
    folder = path.join(folder, found.name);
  }
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    const match = entry.isFile() ? CRISIS_FILE.exec(entry.name) : null;
    if (!match || !ahead.includes(Number(match[1]))) continue;
    const key = `${CRISIS_FOLDER.join('/')}/${entry.name.slice(0, -5).toLowerCase()}`;
    if (!enLevels.has(key)) out.push(key);
  }
  return out.sort();
}

// The Holographic Combat Matrix (client name recalRune): obt/recalrune/level_recalrune_<batch>-<n>.
export const MATRIX_KIND = 'holographic_combat_matrix';
export const MATRIX_NAME = 'Holographic Combat Matrix';
const MATRIX_LEVEL = /^obt\/recalrune\/(level_recalrune_\d+-\d+)$/;

/** A batch's number: the table's own sortId, else the digits of 'recalRune_season_2'. */
function batchNumber(seasonId, season) {
  const sort = Number(season?.sortId);
  if (Number.isInteger(sort) && sort > 0) return sort;
  const match = /season_(\d+)/.exec(seasonId);
  return match ? Number(match[1]) : null;
}

/**
 * The batches of the Holographic Combat Matrix, each from ONE table: a server's own table
 * where it lists the batch, in the order given (Global first), so the first server that
 * has run a batch names it. `tables` is [[source, recalRuneData], ...]; a server added
 * later (JP, KR) is one more pair, ahead of CN.
 *
 * Only a stage whose id is its level file's name, under obt/recalrune/, is kept: that is
 * the shape every row has, and anything else is not a Matrix level this build knows how
 * to file. `name` is the stage's English name and is null from the CN table, because the
 * site names a thing in English or not at all; `code` (7-18, LS-4) is the code of the
 * story stage the level recreates, which reads the same on every server.
 */
export function matrixBatches({
  tables = [['en', excel('crisis_v2_table').recalRuneData], ['cn', cnExcel('crisis_v2_table')?.recalRuneData]],
} = {}) {
  const byId = new Map();
  for (const [table, data] of tables) {
    const seasons = data?.seasons || {};
    for (const seasonId of Object.keys(seasons).sort()) {
      if (byId.has(seasonId)) continue;
      const season = seasons[seasonId];
      const number = batchNumber(seasonId, season);
      if (number == null) continue;
      const stages = [];
      for (const stageId of Object.keys(season?.stages || {}).sort()) {
        const row = season.stages[stageId];
        const level = levelKey(row?.levelId);
        const match = MATRIX_LEVEL.exec(level);
        if (!match || match[1] !== stageId.toLowerCase()) continue;
        const display = (value) => (typeof value === 'string' && value.replace(/^#/, '').trim()) || null;
        stages.push({
          id: match[1],
          level,
          code: display(row.levelCode),
          name: table === 'en' ? display(row.levelName) : null,
        });
      }
      if (stages.length) byId.set(seasonId, { id: seasonId, number, startTs: season.startTs || 0, table, stages });
    }
  }
  return [...byId.values()].sort((a, b) => a.number - b.number || (a.id < b.id ? -1 : 1));
}

/**
 * The Matrix levels that become stages: every stage a batch lists whose level file a
 * mirror carries, EN first and CN otherwise (levelFile). One row per level:
 * {level, id, code, name, batch, table, file}, where `table` and `file` say which server's
 * table listed the stage and which mirror its level file was read from.
 *
 * This is a declared family like cnSeasonLevels(), and as narrow: a level is admitted
 * only because recalRuneData lists it, never for sitting in obt/recalrune/, and a listed
 * level no mirror carries gets no record (there would be no map and no enemies to show).
 * The mode is a re-run of story stages under fixed rules, on a table of its own, so its
 * levels have no stage_table row on any server; Global ran the first batch and the EN
 * mirror carries those four files, while later batches exist on CN alone until Global
 * runs them. Without the CN tables on disk only what the EN table lists is admitted.
 */
export function matrixLevels({ batches = matrixBatches(), find = levelFile } = {}) {
  const out = [];
  for (const batch of batches) {
    for (const stage of batch.stages) {
      const found = find(stage.level);
      if (!found) continue;
      out.push({ ...stage, batch, table: batch.table, file: found.source });
    }
  }
  return out.sort((a, b) => (a.level < b.level ? -1 : a.level > b.level ? 1 : 0));
}

/**
 * The Integrated Strategies themes the CN roguelike_topic_table has and the EN one does
 * not: [{id, topic, detail}], each the CN table's own rows. IS7 (rogue_6) in 2026-12.
 *
 * CN runs a theme months before Global, and the IS planner already offers it from the CN
 * tables. Global wins wherever both have the theme: once the EN table lists it, it is no
 * longer here and the EN tables, names and level files take over on the next refresh, with
 * nothing to remove. Empty when the CN tables are not on disk.
 */
export function cnTopicsAhead({ cn = cnExcel('roguelike_topic_table'), en } = {}) {
  const out = [];
  // CN first: without the CN tables there is nothing to compare, and the EN table is not read.
  if (!cn?.topics) return out;
  const global = new Set(Object.keys((en ?? excel('roguelike_topic_table'))?.topics || {}));
  for (const id of Object.keys(cn?.topics || {}).sort()) {
    if (global.has(id) || !cn.details?.[id]) continue;
    out.push({ id, topic: cn.topics[id], detail: cn.details[id] });
  }
  return out;
}

/**
 * The levels of such a theme that become stages: every level its CN stage rows name
 * (levelId and levelReplaceIds) that a mirror carries, EN first and CN otherwise
 * (levelFile). level key -> topic id.
 *
 * A declared family like cnSeasonLevels() and matrixLevels(), and as narrow: a level is
 * admitted only because the CN topic table lists it under a theme the EN table lacks,
 * never for sitting under obt/roguelike/, and a listed level no mirror carries gets no
 * record. Its records keep the CN client's Chinese names and descriptions until Global
 * ships the theme (synthetic.mjs, tableLevelMetadata); the swap to English is the EN
 * table taking over.
 */
export function cnTopicLevels({ topics = cnTopicsAhead(), find = levelFile } = {}) {
  const out = new Map();
  for (const { id, detail } of topics) {
    for (const stageId of Object.keys(detail.stages || {}).sort()) {
      const stage = detail.stages[stageId];
      for (const level of [stage.levelId, ...list(stage.levelReplaceIds)].map(levelKey)) {
        if (level && !out.has(level) && find(level)) out.set(level, id);
      }
    }
  }
  return out;
}
