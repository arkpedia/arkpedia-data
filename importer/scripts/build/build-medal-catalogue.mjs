/** Official EN medal descriptions and set membership, with already-published client icons. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beginStage } from '../lib/quarantine.mjs';

export function buildMedalCatalogue(table, published, geometry = {}) {
  if (!Array.isArray(table.medalList) || !table.medalList.length || !table.medalTypeData) throw new Error('The EN medal table is missing medals or categories.');
  const layouts = Object.assign({}, ...Object.values(geometry.bundles ?? {}).map(b => b.layouts ?? {}));
  const sizes = Object.assign({}, ...Object.values(geometry.bundles ?? {}).map(b => b.sizes ?? {}));
  const types = Object.values(table.medalTypeData).sort((a, b) => a.sortId - b.sortId);
  const medals = table.medalList.map(m => ({ id: m.medalId, name: m.medalName, type: m.medalType, rarity: m.rarity,
    description: m.description ?? '', requirement: m.getMethod ?? '', advanced: m.advancedMedal ?? null, origin: m.originMedal ?? null, ...(sizes[m.medalId] ? { size: sizes[m.medalId] } : {}),
    icon: published.has(`profile-medals/${m.medalId.toLowerCase()}.webp`) ? `/profile-medals/${m.medalId.toLowerCase()}.webp` : null }));
  const ids = new Set(medals.map(m => m.id));
  if (ids.size !== medals.length || medals.some(m => !m.id || !m.name || !m.type)) throw new Error('Invalid medal catalogue.');
  const sets = types.flatMap(type => (Array.isArray(type.groupData) ? type.groupData : []).map(g => ({ id: g.groupId, name: g.groupName,
    description: g.groupDesc ?? '', type: type.medalGroupId, medals: g.medalId, color: /^[a-fA-F0-9]{6}$/.test(g.groupBackColor) ? `#${g.groupBackColor}` : '#394b54',
    ...(layouts[g.groupId] && g.medalId.every(id => layouts[g.groupId].positions.some(p => p.id === id)) ? { layout: layouts[g.groupId] } : {}),
    background: published.has(`profile-medals/${g.groupId.toLowerCase()}-background.webp`) ? `/profile-medals/${g.groupId.toLowerCase()}-background.webp` : geometry.backgrounds?.[g.groupId] ?? null }))).reverse();
  if (sets.some(s => !Array.isArray(s.medals) || !s.medals.length || s.medals.some(id => !ids.has(id)))) throw new Error('A medal set references an unknown medal.');
  return { version: 1, medals, sets, categories: types.map(t => ({ id: t.medalGroupId, name: t.medalName })) };
}
/**
 * A set is published only with its client positions and its official background, the two the
 * site draws it from (the application's test-medal-catalogue.mjs refuses a release without
 * them). A patch import reads a new set from the client tables before the asset mirror the
 * image sync copies from has its art: on 2026-12-11 the import ran at 03:37 UTC, the mirror
 * took the patch at 04:08, and the day's release failed over one new contract set. So a set
 * that is not complete is held instead: one complete in the previous catalogue keeps that
 * version (kept-previous), a new one waits (omitted-new). Each hold is a data/quarantine.json
 * entry, listed in the daily 'Content quarantined' issue and called overdue there if the art
 * never arrives; the set's medals stay in the catalogue either way.
 */
export function holdIncompleteSets(catalogue, previous) {
  const complete = set => Boolean(set?.layout && set.background);
  const ids = new Set(catalogue.medals.map(m => m.id));
  const before = new Map((Array.isArray(previous?.sets) ? previous.sets : []).map(set => [set.id, set]));
  const held = [];
  const sets = catalogue.sets.flatMap(set => {
    if (complete(set)) return [set];
    const reason = [!set.background && 'the image sync has not published its set background', !set.layout && 'the Global client has no medal positions for it'].filter(Boolean).join('; ');
    const last = before.get(set.id);
    const keep = complete(last) && Array.isArray(last.medals) && last.medals.length && last.medals.every(id => ids.has(id));
    held.push({ key: `medal-set:${set.id}`, action: keep ? 'kept-previous' : 'omitted-new', reason });
    return keep ? [last] : [];
  });
  return { catalogue: { ...catalogue, sets }, held };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const source = path.join(process.env.ARKPEDIA_EN || '.cache/upstream/en-gamedata', 'en/gamedata/excel/medal_table.json');
  const output = 'public/medal-catalogue.json';
  const built = buildMedalCatalogue(JSON.parse(fs.readFileSync(source, 'utf8')), new Set(JSON.parse(fs.readFileSync('data/assets/external-asset-index.json', 'utf8')).files),
    fs.existsSync('data/medal-set-layouts.json') ? JSON.parse(fs.readFileSync('data/medal-set-layouts.json', 'utf8')) : {});
  const { catalogue, held } = holdIncompleteSets(built, fs.existsSync(output) ? JSON.parse(fs.readFileSync(output, 'utf8')) : null);
  const report = beginStage(process.cwd(), 'medal-catalogue');
  held.forEach(entry => report.add(entry));
  report.commit();
  fs.writeFileSync(output, `${JSON.stringify(catalogue)}\n`);
  console.log(`Medal catalogue: ${catalogue.medals.length} medals and ${catalogue.sets.length} sets.`);
  for (const entry of held) console.log(`  ! held ${entry.key} (${entry.action}): ${entry.reason}`);
}
