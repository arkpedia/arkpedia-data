/**
 * Which Stronghold Protocol season a client's activity_table holds, in either of the two
 * shapes the game has used.
 *
 *   - The seasonal shape (Global through "Alliance", 2026): activity.AUTOCHESS_SEASON.<actId>
 *     is the season's block itself, holding bondInfoDict, charShopChessDatas and the rest.
 *   - The versioned shape (CN from "Regulation", act3autochess, 2026-11-08): the mode is
 *     permanent, under activity.AUTOCHESS.<actId>, and holds one block per content version
 *     (V3_1, then the V3_1_1 expansion). autoChessData.versionInfoDict dates each version.
 *     Global is expected to follow CN into this shape.
 *
 * A reader that knew only the first shape would quietly keep reading the last seasonal
 * block when a client moves on, which is why every Stronghold reader goes through here.
 */

/** A season block: the one that holds the alliances. */
const isBlock = value => !!value && typeof value === 'object' && !!value.bondInfoDict;

/**
 * Every season block in the table, oldest first. `version` is null for the seasonal shape.
 * `start` and `end` are Unix seconds: a version's own dates where versionInfoDict has them,
 * else the activity's.
 */
export function strongholdSeasons(table) {
  const versions = table?.autoChessData?.versionInfoDict ?? {};
  const out = [];
  for (const [type, entries] of Object.entries(table?.activity ?? {})) {
    // AUTOCHESS_VERIFY1 was the 2024/2025 test event, a different game.
    if (!type.startsWith('AUTOCHESS') || type.startsWith('AUTOCHESS_VERIFY')) continue;
    for (const [id, value] of Object.entries(entries ?? {})) {
      const info = table?.basicInfo?.[id] ?? {};
      const base = { id, type, name: info.name ?? id };
      if (isBlock(value)) {
        out.push({ ...base, version: null, data: value, start: info.startTime ?? 0, end: info.endTime ?? 0 });
        continue;
      }
      for (const [version, part] of Object.entries(value ?? {})) {
        if (!isBlock(part)) continue;
        const dated = versions[version] ?? {};
        out.push({
          ...base,
          // Some dumps nest a seasonal block under its own id once more: not a version.
          version: version === id ? null : version,
          data: part,
          start: dated.startTime ?? info.startTime ?? 0,
          end: dated.endTime ?? info.endTime ?? 0,
        });
      }
    }
  }
  return out.sort((a, b) => a.start - b.start || compareKeys(a.version ?? '', b.version ?? ''));
}

const compareKeys = (a, b) => a.localeCompare(b, 'en', { numeric: true });

/**
 * The season readers play now: of the blocks that have started, the latest. A season a
 * client's data announces ahead of its start (Global's tables often carry the next one
 * early) is not the running one, so it is not picked until its day comes.
 *
 * Null when nothing has started yet.
 */
export function startedSeason(table, now = Math.floor(Date.now() / 1000)) {
  const started = strongholdSeasons(table).filter(season => season.start <= now);
  return started.at(-1) ?? null;
}

/** The newest season block, started or not: what a client is about to play. */
export function newestSeason(table) {
  return strongholdSeasons(table).at(-1) ?? null;
}

/** A stable label for logs and records: act3autochess/V3_1_1, or act2autochess. */
export const seasonLabel = season => (season ? (season.version ? `${season.id}/${season.version}` : season.id) : 'none');
