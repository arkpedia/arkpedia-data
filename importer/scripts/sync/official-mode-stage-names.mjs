/**
 * Client stage names from the Integrated Strategies and Reclamation tables, keyed
 * by the same level IDs that the site's stage importer stores on its records.
 */
export function modeStageNames(roguelike, sandbox) {
  const names = new Map();
  const ambiguous = new Set();

  const add = (id, value) => {
    if (typeof id !== 'string' || !id || typeof value !== 'string' || !value.trim()) return;
    const key = id.toLowerCase();
    const name = value.trim();
    if (names.has(key) && names.get(key) !== name) ambiguous.add(key);
    else names.set(key, name);
  };

  for (const topic of Object.values(roguelike?.details ?? {})) {
    for (const stage of Object.values(topic.stages ?? {})) {
      add(stage.levelId, stage.name);
      // The client explicitly gives these variants the same entry in the stage list.
      for (const replacement of Array.isArray(stage.levelReplaceIds) ? stage.levelReplaceIds : []) {
        add(replacement, stage.name);
      }
    }
  }
  for (const type of Object.values(sandbox?.detail ?? {})) {
    for (const season of Object.values(type ?? {})) {
      for (const stage of Object.values(season.stageData ?? {})) add(stage.levelId, stage.name);
    }
  }

  for (const id of ambiguous) names.delete(id);
  return Object.fromEntries(names);
}
