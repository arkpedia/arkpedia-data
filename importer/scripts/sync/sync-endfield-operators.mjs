// A separate stage keeps the larger per-operator files out of roster previews
// and uses the same run-stage pin as the tier list and visual reference.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { pinnedRef } from '../content/pin-upstream.mjs';
import { beginStage, defaultNow } from '../lib/quarantine.mjs';
import { attachDialogueAudio, dialoguePage } from './endfield-dialogue.mjs';
import { operatorFiles } from './endfield-operator-files.mjs';
import { readTables, readTierList, UPSTREAM_REPO } from './sync-endfield-tier-list.mjs';

export const STAGE = 'endfield-operators';
export const DIRECTORY = 'data/endfield-operators';
export const TABLES = [
  'CharacterTable', 'CharacterPotentialTable', 'CharGrowthTable', 'SkillPatchTable',
  'PotentialTalentEffectTable', 'SpaceshipCharRelationLevelTable',
  'I18nTextTable_EN', 'I18nTextTable_CN', 'I18nTextTable_JP', 'I18nTextTable_KR',
];

function assertComplete(profile, previous) {
  const { id, files, lines, skillRanks, potentials, talents } = profile;
  if (Object.keys(skillRanks).length !== 4 || !talents.length ||
      !potentials.every((row, index) => row.level === index + 1)) throw new Error('invalid gameplay records');
  if (!previous) return;
  const byId = new Map(lines.map(line => [line.id, line]));
  if (id !== previous.id || previous.files.some(old => !files.some(file => file.id === old.id)) ||
      previous.lines.some(old => !byId.has(old.id)) || potentials.length < previous.potentials.length ||
      talents.length < previous.talents.length || Object.entries(previous.skillRanks).some(([key, ranks]) =>
        !skillRanks[key] || skillRanks[key].length < ranks.length)) throw new Error('incomplete operator records');
  for (const old of previous.lines) {
    if (Object.keys(old.audio ?? {}).some(lang => !byId.get(old.id).audio?.[lang])) throw new Error('lost voice clip');
  }
}

export async function syncEndfieldOperators({
  root = process.cwd(), env = process.env, fetcher = fetch, now = defaultNow(), dryRun = false, log = console.log,
} = {}) {
  const { operators } = readTierList(root);
  if (!operators?.length || operators.some(op => !/^chr_[a-z0-9_]+$/.test(op.id))) throw new Error('invalid Endfield roster');
  const ref = pinnedRef(UPSTREAM_REPO, env);
  const tables = await readTables(fetcher, ref, TABLES);
  const stage = beginStage(root, STAGE, now);
  const directory = path.join(root, DIRECTORY);
  const pages = new Map();
  const skipped = [];
  const updated = [];
  let clips = 0;
  for (const op of operators) {
    const file = path.join(directory, op.id + '.json');
    const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    const previous = before === null ? null : JSON.parse(before);
    let sourceRef = 'https://github.com/' + UPSTREAM_REPO + '/tree/' + ref + '/TableCfg';
    let profile;
    let silent = false;
    try {
      profile = operatorFiles(op.id, tables);
      sourceRef = dialoguePage(op);
      try {
        if (!pages.has(sourceRef)) {
          const response = await fetcher(sourceRef, {
            headers: { 'user-agent': 'Arkpedia/1.0 (https://arkpedia.org)' }, signal: AbortSignal.timeout(30_000),
          });
          if (!response.ok) throw new Error('HTTP ' + response.status);
          pages.set(sourceRef, await response.text());
        }
        profile = attachDialogueAudio(profile, op, pages.get(sourceRef));
      } catch (error) {
        // The wiki adds a new operator's recordings some time after the patch. Their files, skill ranks,
        // talents and written lines are the game's own, so they do not wait for it: the record goes
        // out without audio and each run asks again. An operator who has recordings keeps them.
        if (previous?.audioCredit) throw error;
        log('Endfield operator ' + op.id + ', no recordings yet: ' + error.message);
        silent = true;
      }
      assertComplete(profile, previous);
    } catch (error) {
      log('Endfield operator ' + op.id + ': ' + error.message);
      const entry = {
        key: 'operator-files:' + op.id, sourceRef,
        action: previous ? 'kept-previous' : 'omitted-new',
        reason: 'the operator records or matching dialogue sources were incomplete',
      };
      skipped.push(entry);
      stage.add(entry);
      continue;
    }
    if (silent) stage.add({
      key: 'operator-audio:' + op.id, sourceRef, action: 'omitted-new',
      reason: 'the dialogue page has no matching recordings yet; the written lines are kept',
    });
    const contents = JSON.stringify(profile, null, 2) + '\n';
    clips += profile.lines.reduce((count, line) => count + Object.keys(line.audio ?? {}).length, 0);
    if (before === contents) continue;
    updated.push(op.id);
    if (!dryRun) {
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(file, contents);
    }
  }
  if (!dryRun) stage.commit();
  log(`Endfield profiles: ${operators.length - skipped.length} complete, ${clips} audio links, ${updated.length} changed, ${skipped.length} held`);
  return { updated, skipped, clips };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await syncEndfieldOperators({ dryRun: process.argv.includes('--dry-run') });
}
