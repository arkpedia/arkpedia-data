#!/usr/bin/env node
/**
 * Global's own English for CN Stronghold lines, from a season both clients have played.
 *
 *   node scripts/build/stronghold-official-lines.mjs <CN activity_table> <EN activity_table>
 *
 * The CN client of an earlier season (Kengxxiao at 86da4cf, CN's "Alliance" part 2) and the
 * Global client of the same season name the same garrisons, effects, alliances, strategies
 * and choices by the same ids. Where both say a thing in the same number of lines, line i of
 * the CN text IS line i of the English. A later CN season that repeats such a line word for
 * word means what Global already wrote, so build-stronghold-season.mjs uses that English
 * rather than a provisional translation.
 *
 * Writes the `official` map of config/stronghold-provisional-en.json, keeping its other keys.
 * A CN line Global wrote two ways is left out, so nothing here is a guess.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { PROVISIONAL, splitWarning, strip } from './build-stronghold-season.mjs';
import { strongholdSeasons } from '../lib/stronghold-season.mjs';

export function officialLines(cnTable, enTable) {
  const found = new Map();
  const add = (cn, en) => {
    if (!cn || !en) return;
    const a = strip(cn).split('\n').map(s => s.trim());
    const b = strip(en).split('\n').map(s => s.trim());
    if (a.length !== b.length) return;
    a.forEach((line, i) => {
      if (!line || !b[i]) return;
      if (!found.has(line)) found.set(line, new Set());
      found.get(line).add(b[i]);
    });
  };
  const both = (cn, en) => {
    const x = splitWarning(cn);
    const y = splitWarning(en);
    if (!!x.warning === !!y.warning) { add(x.effect, y.effect); add(x.warning, y.warning); } else add(cn, en);
  };
  const cnSeasons = strongholdSeasons(cnTable);
  const enSeasons = strongholdSeasons(enTable);
  for (const cn of cnSeasons) {
    const en = enSeasons.find(s => s.id === cn.id && s.version === cn.version);
    if (!en) continue;
    const pair = (field, each) => {
      for (const [id, row] of Object.entries(cn.data[field] ?? {})) if (en.data[field]?.[id]) each(row, en.data[field][id]);
    };
    pair('garrisonDataDict', (c, e) => { both(c.garrisonDesc, e.garrisonDesc); add(c.eventTypeDesc, e.eventTypeDesc); });
    pair('effectInfoDataDict', (c, e) => { both(c.effectDesc, e.effectDesc); add(c.effectName, e.effectName); });
    pair('bondInfoDict', (c, e) => { both(c.desc, e.desc); add(c.name, e.name); });
    pair('bandDataListDict', (c, e) => both(c.bandDesc, e.bandDesc));
    pair('effectChoiceInfoDict', (c, e) => { add(c.name, e.name); add(c.desc, e.desc); });
    pair('modeDataDict', (c, e) => { add(c.name, e.name); add(c.desc, e.desc); add(c.unlockText, e.unlockText); });
  }
  const cg = cnTable.autoChessData ?? {};
  const eg = enTable.autoChessData ?? {};
  for (const [id, c] of Object.entries(cg.enemyTypeDatas ?? {})) {
    const e = eg.enemyTypeDatas?.[id];
    if (e) { add(c.name, e.name); add(c.description, e.description); }
  }
  for (const [id, c] of Object.entries(cg.bandDataDict ?? {})) {
    const e = eg.bandDataDict?.[id];
    if (e) { add(c.unlockDesc, e.unlockDesc); add(c.bandName, e.bandName); }
  }
  const out = {};
  for (const [line, english] of [...found].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (english.size === 1 && line !== [...english][0]) out[line] = [...english][0];
  }
  return out;
}

if (process.argv[1]?.endsWith('stronghold-official-lines.mjs')) {
  const [cnFile, enFile] = process.argv.slice(2);
  if (!cnFile || !enFile) throw new Error('usage: stronghold-official-lines.mjs <CN activity_table> <EN activity_table>');
  const read = file => JSON.parse(readFileSync(file, 'utf8'));
  const official = officialLines(read(cnFile), read(enFile));
  const config = existsSync(PROVISIONAL) ? read(PROVISIONAL) : {};
  writeFileSync(PROVISIONAL, `${JSON.stringify({ ...config, official }, null, 2)}\n`);
  console.log(`${Object.keys(official).length} CN lines with Global's English -> ${PROVISIONAL}`);
}
