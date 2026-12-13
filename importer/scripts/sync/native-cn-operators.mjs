import fs from 'node:fs';
import { createHash } from 'node:crypto';

/* A reviewed exception for the CN-only records that predate the Global tables. Never
   extend this list on a failed EN join. When a character reaches Global, the ordinary
   English refresh and the ordinary four-client join own it again. */
const reviews = JSON.parse(fs.readFileSync(new URL('../../config/native-cn-operators.json', import.meta.url), 'utf8'));

export function nativeReview(record, language, en, client) {
  const id = record?.internalName;
  if (language !== 'zh-CN' || record?.sourceRegion !== 'CN' || !Object.hasOwn(reviews, id)) return null;
  if (!en?.characters || Object.hasOwn(en.characters, id) || client?.characters?.[id]?.isNotObtainable !== false) return null;
  return reviews[id];
}

/* A skill slot in these records has no game id, and can have hand-written English.
   Bind the reviewed source to its exact CN skill, including non-printed blackboard
   values. A changed description or board needs review even if the digits agree. */
export function skillReceipt(source, skill) {
  const levels = skill.levels.map(({ name, description, skillType, duration, spData, blackboard }) => [
    name, description, skillType, duration, spData?.spType, spData?.initSp, spData?.spCost,
    blackboard.map(({ key, value, valueStr }) => [key, value, valueStr]),
  ]);
  const pair = [source.name, source.recoveryType, source.activationType, source.levels, skill.skillId, levels];
  return createHash('sha256').update(JSON.stringify(pair)).digest('hex');
}

/* Traits, potentials and talent rows have no immutable slot ids. The source includes
   translated wording and mode-specific rows, so matching shapes alone is insufficient. */
export function unkeyedReceipt(record, client) {
  const c = client.characters[record.internalName];
  const masterIds = client.meta?.charIdMasterListMap?.[record.internalName] ?? [];
  const pair = [
    record.trait, record.potential?.levels, record.talents?.map(t => [t.name, t.rows]),
    c.description, c.trait, c.potentialRanks, c.talents,
    masterIds.map(id => client.meta.charMasterDataMap?.[id]),
  ];
  return createHash('sha256').update(JSON.stringify(pair)).digest('hex');
}

/* Both tables must be present before absence in EN can authorize a CN-only join. */
export function characterTables(read, region) {
  const characters = read('character_table.json');
  const patch = read('char_patch_table.json')?.patchChars;
  if (region && (!patch || !Object.keys(patch).length)) throw new Error(`${region}: missing patch characters`);
  if (region && (!characters || Object.keys(characters).length < 600)) throw new Error(`${region}: too few characters`);
  return { ...characters, ...patch };
}
