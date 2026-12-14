/**
 * Arknights: Endfield's tier-list entities, in data/endfield-tier-list.json. Runs as the
 * release job's `endfield-tier-list` stage, right beside `endfield-albums`.
 *
 * Where it reads:
 *
 * - `rmxlinux/EndfieldData` at the run's pinned commit (pinnedRef):
 *   - TableCfg/CharacterTable.json (playable operators, excluding dummy `chr_9000_*` entries)
 *   - CharacterConst, CharGrowthTable, SkillPatchTable, CharProfessionTable and CharTypeTable for operator previews
 *   - CharBattleTagTable, CharacterPotentialTable, PictureItemTable, PictureTable,
 *     ItemTable, WeaponBasicTable and WeaponUpgradeTemplateTable
 *     for the operator and weapon reference in data/endfield-reference.json
 *   - TableCfg/LevelDescTable.json (overworld maps matching `map0*_lv*`)
 *   - TableCfg/I18nTextTable_EN.json (English display names keyed by 64-bit integer string IDs)
 * - The Endfield wiki MediaWiki API (WIKI_API):
 *   - Category:Versions pages' `Version infobox` wikitext for newly released patches
 *   - `File:<Name> Banner.png` existence checks for newly added operators' character stories
 *
 * What it will NOT do: drop existing entries or overwrite curated names/inGameNames/images
 * (e.g. "The Quarry", "Fungal King Lvl 999"). Everything is merged non-destructively.
 *
 * What it reports (data/quarantine.json, stage 'endfield-tier-list'), never failing the release:
 *
 * - endfield-tier-list:endfield-data / endfield-tier-list:wiki, kept-previous: an upstream
 *   source could not be read tonight.
 * - operator:<id> / map:<id> / patch:<id>, omitted-new: a newly discovered upstream record
 *   could not be resolved cleanly and was skipped.
 *
 * Usage: node scripts/sync/sync-endfield-tier-list.mjs [--dry-run] [--check]
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { operatorDetails } from './endfield-operator-details.mjs';
import { mergeEndfieldReference, REFERENCE_FILE, REFERENCE_TABLES } from './endfield-reference.mjs';
import { pinnedRef } from '../content/pin-upstream.mjs';
import { beginStage, defaultNow } from '../lib/quarantine.mjs';

export const STAGE = 'endfield-tier-list';
export const FILE = 'data/endfield-tier-list.json';
export const UPSTREAM_REPO = 'rmxlinux/EndfieldData';
export const WIKI_API = 'https://endfield.wiki.gg/api.php';

const HEADERS = { 'user-agent': 'Arkpedia/1.0 (https://arkpedia.org)' };
const TIMEOUT = 30_000;
const OVERWORLD_MAP_ID = /^map0\d+_lv\d+$/;
const DUMMY_CHAR_ID = /^chr_9000_/;

/**
 * Parses JSON while preserving 64-bit signed integer `"id"` values as exact decimal strings
 * (via JSON.parse reviver `context.source`, Node 22+), avoiding IEEE-754 precision loss when
 * looking up keys in I18nTextTable_EN.json.
 */
export function parsePreservingIds(text) {
  return JSON.parse(text, (key, value, context) => {
    if (key === 'id' && typeof value === 'number' && context?.source && /^-?\d{16,}$/.test(context.source)) {
      return context.source;
    }
    return value;
  });
}

export function slugify(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function patchSlug(version, title) {
  const titleSlug = slugify(title);
  return titleSlug ? `${version}-${titleSlug}` : String(version);
}

/** Compares dotted numeric versions such as "1.7" and "1.10". Returns -1, 0, or 1. */
export function compareVersions(a, b) {
  const pa = String(a ?? '').split('.').map(n => Number.parseInt(n, 10));
  const pb = String(b ?? '').split('.').map(n => Number.parseInt(n, 10));
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = Number.isFinite(pa[i]) ? pa[i] : 0;
    const vb = Number.isFinite(pb[i]) ? pb[i] : 0;
    if (va !== vb) return va < vb ? -1 : 1;
  }
  return 0;
}

/** Parses `{{Version infobox ...}}` wikitext into `{ version, title }` or null. */
export function parseVersionInfobox(wikitext, fallbackTitle = '') {
  const text = String(wikitext ?? '');
  if (!/\{\{\s*Version infobox\b/i.test(text)) return null;
  const versionMatch = text.match(/\|\s*version\s*=\s*([^\n|}]+)/i);
  const nameMatch = text.match(/\|\s*name\s*=\s*([^\n|}]+)/i);
  const version = versionMatch?.[1]?.trim() ?? '';
  const title = (nameMatch?.[1]?.trim() || String(fallbackTitle ?? '').trim());
  if (!/^\d+\.\d+(?:\.\d+)?$/.test(version) || !title) return null;
  return { version, title };
}

function resolveI18n(i18n, field) {
  if (!field || typeof field !== 'object') return '';
  const id = field.id != null ? String(field.id) : '';
  if (id && id !== '0' && i18n && typeof i18n[id] === 'string' && i18n[id].trim()) {
    return i18n[id].trim();
  }
  if (typeof field.text === 'string' && field.text.trim()) {
    return field.text.trim();
  }
  return '';
}

function isPlaceholderId(field) {
  const id = field?.id;
  const text = typeof field?.text === 'string' ? field.text.trim() : '';
  return (id === 0 || id === '0' || id == null) && !text;
}

/**
 * Pure non-destructive merge of upstream EndfieldData tables and Endfield wiki metadata
 * into `source/data/endfield-tier-list.json` (returns a fresh clone; input is not mutated).
 *
 *   data:                  existing tier-list JSON object
 *   characterTable:        parsed CharacterTable.json (with 64-bit IDs preserved) or null
 *   levelDescTable:        parsed LevelDescTable.json (with 64-bit IDs preserved) or null
 *   i18n:                  parsed I18nTextTable_EN.json or null
 *   wikiPatches:           [{ version, title }] discovered from the Endfield wiki
 *   characterStoryBanners: Set<string> of operator names (or ids) that have `File:<Name> Banner.png`
 */
export function mergeEndfieldTierList({
  data,
  characterTable = null,
  levelDescTable = null,
  i18n = null,
  detailTables = null,
  wikiPatches = [],
  characterStoryBanners = new Set(),
}) {
  const next = structuredClone(data);
  if (!Array.isArray(next.operators)) next.operators = [];
  if (!Array.isArray(next.patches)) next.patches = [];
  if (!Array.isArray(next.maps)) next.maps = [];
  if (!Array.isArray(next.characterStories)) next.characterStories = [];

  const added = { operators: 0, patches: 0, maps: 0, characterStories: 0 };
  const skipped = [];
  const newlyAddedOperators = [];

  // 1. Playable operators from CharacterTable.json
  if (characterTable && typeof characterTable === 'object') {
    const existingOpIds = new Set(next.operators.map(op => op.id));
    const candidateIds = Object.keys(characterTable)
      .filter(id => id.startsWith('chr_') && !DUMMY_CHAR_ID.test(id))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    for (const id of candidateIds) {
      if (existingOpIds.has(id)) continue;
      const entry = characterTable[id];
      const name = resolveI18n(i18n, entry?.name) || (typeof entry?.engName === 'string' ? entry.engName.trim() : '');
      const rarity = entry?.rarity;
      if (!name || !Number.isInteger(rarity) || rarity <= 0) {
        skipped.push({
          key: `operator:${id}`,
          action: 'omitted-new',
          reason: !name
            ? 'operator name could not be resolved from EndfieldData English text table'
            : 'operator rarity is missing or invalid in EndfieldData CharacterTable',
        });
        continue;
      }
      const record = {
        id,
        name,
        rarity,
        image: `/endfield/operators/${name}.webp`,
      };
      next.operators.push(record);
      existingOpIds.add(id);
      newlyAddedOperators.push(record);
      added.operators++;
    }
  }

  // Keep hand-maintained names, portraits and roster order. Only details are refreshed.
  if (detailTables) {
    for (const op of next.operators) {
      try {
        op.details = operatorDetails(op.id, characterTable[op.id], i18n, detailTables);
      } catch (error) {
        skipped.push({
          key: 'operator-details:' + op.id,
          action: op.details ? 'kept-previous' : 'omitted-new',
          reason: error.message,
        });
      }
    }
  }

  // 2. Version patches from Endfield wiki
  if (Array.isArray(wikiPatches) && wikiPatches.length) {
    const existingPatchIds = new Set(next.patches.map(p => p.id));
    const existingPatchVersions = new Set(next.patches.map(p => p.version));
    const sortedPatches = [...wikiPatches].sort((a, b) => compareVersions(a?.version, b?.version));

    for (const patch of sortedPatches) {
      const version = typeof patch?.version === 'string' ? patch.version.trim() : '';
      const title = typeof patch?.title === 'string' ? patch.title.trim() : '';
      if (!/^\d+\.\d+(?:\.\d+)?$/.test(version) || !title) {
        if (version || title) {
          skipped.push({
            key: `patch:${version || slugify(title) || 'unknown'}`,
            action: 'omitted-new',
            reason: 'version patch from the Endfield wiki is missing a valid version number or title',
          });
        }
        continue;
      }
      if (existingPatchIds.has(version) || existingPatchVersions.has(version)) continue;
      next.patches.push({
        id: version,
        version,
        title,
        name: `${version} \u2014 ${title}`,
        image: `/endfield/patches/${patchSlug(version, title)}.webp`,
      });
      existingPatchIds.add(version);
      existingPatchVersions.add(version);
      added.patches++;
    }
  }

  // Update dataVersion if any patch has a higher version
  let dataVersionChanged = false;
  let highestVersion = typeof next.dataVersion === 'string' ? next.dataVersion : '0.0';
  for (const patch of next.patches) {
    if (patch?.version && compareVersions(patch.version, highestVersion) > 0) {
      highestVersion = patch.version;
    }
  }
  if (highestVersion !== next.dataVersion && highestVersion !== '0.0') {
    next.dataVersion = highestVersion;
    dataVersionChanged = true;
  }

  // 3. Overworld maps (`map0*_lv*`) from LevelDescTable.json
  if (levelDescTable && typeof levelDescTable === 'object') {
    const existingMapIds = new Set(next.maps.map(m => m.id));
    const candidateMapIds = Object.keys(levelDescTable)
      .filter(id => OVERWORLD_MAP_ID.test(id))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    for (const id of candidateMapIds) {
      if (existingMapIds.has(id)) continue;
      const entry = levelDescTable[id];
      if (isPlaceholderId(entry?.showName)) continue;
      const name = resolveI18n(i18n, entry?.showName);
      if (!name) {
        skipped.push({
          key: `map:${id}`,
          action: 'omitted-new',
          reason: 'overworld map name could not be resolved from EndfieldData English text table',
        });
        continue;
      }
      next.maps.push({
        id,
        name,
        image: `/endfield/maps/${name}.webp`,
      });
      existingMapIds.add(id);
      added.maps++;
    }
  }

  // 4. Character stories for newly added operators that have a `File:<Name> Banner.png`
  if (newlyAddedOperators.length && characterStoryBanners && characterStoryBanners.size) {
    const existingStoryIds = new Set(next.characterStories.map(s => s.id));
    const existingStoryOpIds = new Set(next.characterStories.map(s => s.operatorId));

    for (const op of newlyAddedOperators) {
      if (!characterStoryBanners.has(op.name) && !characterStoryBanners.has(op.id)) continue;
      const storyId = `story-${slugify(op.name)}`;
      if (existingStoryOpIds.has(op.id) || existingStoryIds.has(storyId)) continue;
      next.characterStories.push({
        id: storyId,
        name: op.name,
        operatorId: op.id,
        image: `/endfield/character-stories/${op.name}.webp`,
      });
      existingStoryIds.add(storyId);
      existingStoryOpIds.add(op.id);
      added.characterStories++;
    }
  }

  return { data: next, added, dataVersionChanged, skipped };
}

// ---------------------------------------------------------------------------------------
// Upstream readers.

async function fetchText(fetcher, url) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT), headers: HEADERS });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`);
  return response.text();
}

/** Fetches CharacterTable, LevelDescTable, and I18nTextTable_EN from pinned rmxlinux/EndfieldData. */
export async function readEndfieldData(fetcher, env = process.env) {
  const ref = pinnedRef(UPSTREAM_REPO, env);
  const base = `https://raw.githubusercontent.com/${UPSTREAM_REPO}/${ref}/TableCfg`;
  const [charText, levelText, i18nText] = await Promise.all([
    fetchText(fetcher, `${base}/CharacterTable.json`),
    fetchText(fetcher, `${base}/LevelDescTable.json`),
    fetchText(fetcher, `${base}/I18nTextTable_EN.json`),
  ]);
  return {
    ref,
    characterTable: parsePreservingIds(charText),
    levelDescTable: parsePreservingIds(levelText),
    i18n: JSON.parse(i18nText),
  };
}

// Keep this read independent. A missing preview table must not block roster or map updates.
export function readOperatorTables(fetcher, ref) {
  return readTables(fetcher, ref, ['CharacterConst', 'CharGrowthTable', 'SkillPatchTable', 'CharProfessionTable', 'CharTypeTable']);
}

export async function readTables(fetcher, ref, tables) {
  const base = `https://raw.githubusercontent.com/${UPSTREAM_REPO}/${ref}/TableCfg`;
  return Object.fromEntries(await Promise.all(tables.map(async name => {
    const body = await fetchText(fetcher, `${base}/${name}.json`);
    // Translation keys are already strings. Only game records have 64-bit numeric text IDs.
    return [name, name.startsWith('I18nTextTable_') ? JSON.parse(body) : parsePreservingIds(body)];
  })));
}

async function queryWiki(fetcher, params) {
  const url = new URL(WIKI_API);
  url.searchParams.set('format', 'json');
  url.searchParams.set('formatversion', '2');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return JSON.parse(await fetchText(fetcher, url.toString()));
}

/** Reads version patches from Category:Versions pages on the Endfield wiki. */
export async function readWikiPatches(fetcher) {
  const json = await queryWiki(fetcher, {
    action: 'query',
    generator: 'categorymembers',
    gcmtitle: 'Category:Versions',
    gcmlimit: '50',
    prop: 'revisions',
    rvprop: 'content',
    rvslots: 'main',
  });
  const pages = json?.query?.pages ?? [];
  const patches = [];
  for (const page of pages) {
    if (page.missing) continue;
    const wikitext = page.revisions?.[0]?.slots?.main?.content ?? '';
    const parsed = parseVersionInfobox(wikitext, page.title);
    if (parsed) patches.push(parsed);
  }
  return patches.sort((a, b) => compareVersions(a.version, b.version));
}

/** Checks which operator names have `File:<Name> Banner.png` on the Endfield wiki. */
export async function readCharacterStoryBanners(fetcher, operatorNames) {
  const names = [...new Set(operatorNames.filter(Boolean))];
  const found = new Set();
  // MediaWiki allows up to 50 titles per query.
  for (let i = 0; i < names.length; i += 50) {
    const batch = names.slice(i, i + 50);
    const titles = batch.map(name => `File:${name} Banner.png`).join('|');
    const json = await queryWiki(fetcher, {
      action: 'query',
      titles,
      prop: 'imageinfo',
    });
    const normalized = new Map((json?.query?.normalized ?? []).map(n => [n.to, n.from]));
    for (const page of json?.query?.pages ?? []) {
      if (page.missing) continue;
      const original = normalized.get(page.title) ?? page.title;
      const match = original.match(/^File:(.+) Banner\.png$/i);
      if (match) found.add(match[1]);
    }
  }
  return found;
}

// ---------------------------------------------------------------------------------------

export function readTierList(root) {
  const file = path.join(root, FILE);
  if (!fs.existsSync(file)) throw new Error(`Missing ${FILE}`);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(`${FILE} is not a JSON object`);
  }
  return data;
}

export const formatTierList = data => `${JSON.stringify(data, null, 2)}\n`;

/** One night's run: reads upstream sources, merges non-destructively, writes file & quarantine. */
export async function syncEndfieldTierList({
  root = process.cwd(),
  fetcher = fetch,
  env = process.env,
  now = defaultNow(),
  log = console.log,
  dryRun = false,
} = {}) {
  const current = readTierList(root);
  const failures = [];

  let characterTable = null;
  let levelDescTable = null;
  let i18n = null;
  let ref;
  try {
    const tables = await readEndfieldData(fetcher, env);
    ref = tables.ref;
    characterTable = tables.characterTable;
    levelDescTable = tables.levelDescTable;
    i18n = tables.i18n;
  } catch (error) {
    log(`  ! EndfieldData tables did not load (${error.message})`);
    failures.push({
      key: 'endfield-tier-list:endfield-data',
      reason: 'the EndfieldData game tables could not be read',
      sourceRef: `https://github.com/${UPSTREAM_REPO}`,
    });
  }

  let detailTables = null;
  if (characterTable && i18n) {
    try {
      detailTables = await readOperatorTables(fetcher, ref);
    } catch (error) {
      log(`  ! Endfield operator details did not load (${error.message})`);
      failures.push({
        key: 'endfield-tier-list:operator-details',
        reason: 'the Endfield operator preview tables could not be read',
        sourceRef: `https://github.com/${UPSTREAM_REPO}/tree/${ref}/TableCfg`,
      });
    }
  }

  let wikiPatches = [];
  try {
    wikiPatches = await readWikiPatches(fetcher);
  } catch (error) {
    log(`  ! Endfield wiki version patches did not load (${error.message})`);
    failures.push({
      key: 'endfield-tier-list:wiki-patches',
      reason: 'the Endfield wiki version list could not be read',
      sourceRef: `${WIKI_API}?action=query&list=categorymembers&cmtitle=Category:Versions`,
    });
  }

  // Only query operator banners for newly discovered playable operators.
  let characterStoryBanners = new Set();
  if (characterTable && i18n) {
    const existingOpIds = new Set((current.operators ?? []).map(op => op.id));
    const newOpNames = Object.keys(characterTable)
      .filter(id => id.startsWith('chr_') && !DUMMY_CHAR_ID.test(id) && !existingOpIds.has(id))
      .map(id => resolveI18n(i18n, characterTable[id]?.name) || (typeof characterTable[id]?.engName === 'string' ? characterTable[id].engName.trim() : ''))
      .filter(Boolean);

    if (newOpNames.length) {
      try {
        characterStoryBanners = await readCharacterStoryBanners(fetcher, newOpNames);
      } catch (error) {
        log(`  ! Endfield wiki operator banners did not load (${error.message})`);
        failures.push({
          key: 'endfield-tier-list:wiki-banners',
          reason: 'the Endfield wiki operator banners could not be read',
          sourceRef: WIKI_API,
        });
      }
    }
  }

  const merged = mergeEndfieldTierList({
    data: current,
    characterTable,
    levelDescTable,
    i18n,
    detailTables,
    wikiPatches,
    characterStoryBanners,
  });

  // Reuse the large character, text and skill tables at exactly the same pin.
  // Losing a reference-only table leaves the independent tier list refresh intact.
  const referenceFile = path.join(root, REFERENCE_FILE);
  let reference;
  if (detailTables) {
    const previous = fs.existsSync(referenceFile) ? JSON.parse(fs.readFileSync(referenceFile, 'utf8')) : {};
    try {
      const tables = await readTables(fetcher, ref, REFERENCE_TABLES);
      if (REFERENCE_TABLES.some(name => !Object.keys(tables[name]).length)) throw new Error('empty reference table');
      const result = mergeEndfieldReference({
        previous, roster: merged.data.operators, characters: characterTable, i18n,
        patches: detailTables.SkillPatchTable, tables,
      });
      reference = result.data;
      merged.skipped.push(...result.skipped);
      log(`Endfield reference: ${Object.keys(reference.operators).length} operators, ${reference.weapons.length} weapons`);
    } catch (error) {
      log(`  ! Endfield reference did not load (${error.message})`);
      failures.push({
        key: 'endfield-tier-list:reference',
        reason: 'the Endfield reference tables could not be read',
        sourceRef: `https://github.com/${UPSTREAM_REPO}/tree/${ref}/TableCfg`,
      });
    }
  }

  log(
    `Endfield tier list (v${merged.data.dataVersion}): `
    + `${merged.data.operators.length} operators (+${merged.added.operators}), `
    + `${merged.data.operators.filter(op => op.details).length} with details, `
    + `${merged.data.patches.length} patches (+${merged.added.patches}), `
    + `${merged.data.maps.length} maps (+${merged.added.maps}), `
    + `${merged.data.characterStories.length} character stories (+${merged.added.characterStories})`,
  );

  if (dryRun) return { ...merged, reference, failures };

  for (const [file, data] of [[path.join(root, FILE), merged.data], [referenceFile, reference]]) {
    if (!data) continue;
    const text = formatTierList(data);
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) fs.writeFileSync(file, text);
  }

  const stage = beginStage(root, STAGE, now);
  for (const failure of failures) stage.add({ ...failure, action: 'kept-previous' });
  for (const entry of merged.skipped) stage.add(entry);
  const written = stage.commit();
  if (written.length) {
    log(`${written.length} record(s) flagged:\n${written.map(entry => `  ! ${entry.key} (${entry.action}): ${entry.reason}`).join('\n')}`);
  }
  return { ...merged, reference, failures };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dryRun = process.argv.includes('--dry-run') || process.argv.includes('--check');
  syncEndfieldTierList({ dryRun }).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
