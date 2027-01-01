/** Standalone, offline companion to the English Story package. Run
 * node importer/scripts/imports/story-related.mjs <ArknightsGamedata checkout> [regional object store]
 * with the pinned trees and blobs present locally. No media or delivery changes. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const revision = '40b8daff438a09f3b560b807a8b1c69f16545fda';
const storyPackage = 'cd758bf6e2f24b61805c019f63c70f64c2940dc2';
const values = obj => Object.values(obj ?? {});
const root = new URL('../../../', import.meta.url);
const output = new URL('importer/story-related.json', root);

function table(repo, language, name, objects = repo) {
  const git = (directory, ...args) => execFileSync('git', ['-C', directory, ...args], {
    env: { ...process.env, GIT_NO_LAZY_FETCH: '1' }, maxBuffer: 80 * 1024 * 1024,
  });
  const file = language + '/gamedata/excel/' + name + '.json';
  const oid = git(repo, 'rev-parse', '--verify', revision + ':' + file).toString().trim();
  assert.match(oid, /^[0-9a-f]{40}$/);
  return JSON.parse(git(objects, 'cat-file', 'blob', oid));
}

function remember(map, id, value) {
  assert(!map.has(id), 'Ambiguous owner for ' + id);
  map.set(id, value);
}

// Never derive an operator from a localized title, a slug or an ID suffix.
export function storyOwners(entries, reviews, handbook, equipment, patches) {
  const records = new Map();
  const modules = new Map();
  for (const [owner, profile] of Object.entries(handbook.handbookDict)) {
    for (const set of values(profile.handbookAvgList)) {
      assert.equal(set.charId, owner);
      remember(records, set.storySetId, set);
    }
  }
  for (const [owner, ids] of Object.entries(equipment.charEquip)) {
    for (const id of values(ids)) remember(modules, id, owner);
  }
  const operators = {};
  const events = {};
  for (const { id, category } of entries) {
    const review = reviews[id];
    if (category === 'record') {
      const set = records.get(id);
      assert(set && values(set.avgList).length, 'Missing handbook story ' + id);
      const identity = row => [row.storyId, row.storyTxt];
      assert.deepEqual(values(set.avgList).map(identity), values(review.infoUnlockDatas).map(identity),
        'Mismatched record scripts ' + id);
      operators[id] = set.charId;
    } else if (category === 'module') {
      const equip = equipment.equipDict[id];
      const owner = modules.get(id);
      assert.equal(equip?.uniEquipId, id);
      // Some modules carry the base character's ID even when only one of its
      // alternate classes can equip them. Require an explicit class relation.
      assert(owner && (owner === equip.charId || patches.infos[equip.charId]?.tmplIds.includes(owner)),
        'Unconfirmed module owner ' + id);
      operators[id] = owner;
    } else if ((category === 'mini' || category === 'side') && review?.name) {
      events[id] = review.name;
    }
  }
  return { operators, events };
}

function text(row, id, description) {
  assert.equal(row?.id, id);
  assert(row.name?.trim() && row[description]?.trim(), 'Empty furniture text ' + id);
  return [row.name, row[description]];
}

export function furnitureIndex({ themes, furnitures }) {
  const pieces = [];
  const listed = new Set();
  function add(id, themeId) {
    const row = furnitures[id];
    assert.equal(row?.themeId, themeId, 'Wrong furniture set ' + id);
    assert(!listed.has(id), 'Repeated furniture ' + id);
    listed.add(id);
    pieces.push([id, themeId, ...text(row, id, 'description')]);
  }
  const groups = Object.entries(themes).map(([id, theme]) => {
    for (const piece of theme.furnitures) add(piece, id);
    return [id, ...text(theme, id, 'desc')];
  });
  for (const [id, row] of Object.entries(furnitures)) {
    if (!row.themeId) add(id, '');
  }
  assert.equal(listed.size, Object.keys(furnitures).length, 'Unlisted themed furniture');
  return { themes: groups, pieces };
}

// Use English identities and order for every language. A missing localized
// object has an explicit null slot so later descriptions can never shift.
export function furnitureText(index, { themes, furnitures }) {
  return [
    ...index.themes.map(([id]) => themes[id] ? text(themes[id], id, 'desc') : null),
    ...index.pieces.map(([id, themeId]) => {
      if (!furnitures[id]) return null;
      assert.equal(furnitures[id].themeId, themeId, 'Wrong regional furniture set ' + id);
      return text(furnitures[id], id, 'description');
    }),
  ];
}

export function buildRelated(repo, objects) {
  assert(repo, 'A local ArknightsGamedata checkout is required');
  const en = name => table(repo, 'en', name);
  const { entries } = JSON.parse(fs.readFileSync(new URL('source/data/story-reader-library.json', root)));
  const owners = storyOwners(entries, en('story_review_table'), en('handbook_info_table'),
    en('uniequip_table'), en('char_patch_table'));
  const index = furnitureIndex(en('building_data').customData);
  const languages = {};
  for (const lang of ['jp', 'kr', 'cn', 'tw']) {
    languages[lang] = furnitureText(index, table(repo, lang, 'building_data', objects).customData);
  }
  return { version: 1, package: storyPackage, revision, ...owners, ...index, languages };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const data = buildRelated(process.argv[2], process.argv[3]);
  fs.writeFileSync(output, JSON.stringify(data) + '\n');
  console.log(data.themes.length, 'themes,', data.pieces.length, 'pieces,', Object.keys(data.operators).length,
    'operator links,', Object.keys(data.events).length, 'source event names');
}
