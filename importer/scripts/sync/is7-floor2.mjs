import { readFileSync } from 'node:fs';

// Snapshot and rights notices in config/is7-floor2. Do not infer connections
// from proximity. The community chart numbers cells from the bottom left.
const read = file => readFileSync(new URL('../../config/is7-floor2/' + file, import.meta.url), 'utf8');
const revision = '104e3315cf50bc081bb3b1713d972e5539d0635c';
const width = 5, height = 4;

function cell(coordinate) {
  const [x, y] = coordinate.split(',').map(Number);
  if (!(x >= 0 && x < width && y >= 0 && y < height)) throw Error('Invalid Floor 2 cell ' + coordinate);
  return y * width + x;
}

export function parseLayouts(text) {
  const [index, ...boards] = text.split('## 构型');
  const rows = [...index.replaceAll('*', '').matchAll(/^\| (\d+) \| \((\d,\d)\) \| (\d,\d) \/ (\d,\d) \| (\d+) \|$/gm)];
  if (rows.length !== 10 || boards.length !== rows.length) throw Error('Incomplete Floor 2 layout set');

  return boards.map((board, i) => {
    const [, number, origin, first, second, count] = rows[i];
    const id = Number(number), start = cell(origin), exits = [cell(first), cell(second)];
    if (id !== i + 1 || !board.startsWith(number + '（起点 (' + origin + ')，尽头 ' + first + ' / ' + second + '，' + count + ' 条边，')) {
      throw Error('Floor 2 header disagrees with index at layout ' + id);
    }
    const edges = [];
    const seen = new Set();
    const neighbors = new Map();
    for (const [, from, to] of board.matchAll(/\((\d,\d)\)-\((\d,\d)\)/g)) {
      const a = cell(from), b = cell(to);
      const key = [Math.min(a, b), Math.max(a, b)].join('-');
      if (seen.has(key) || Math.abs(a % width - b % width) + Math.abs(Math.floor(a / width) - Math.floor(b / width)) !== 1) {
        throw Error('Invalid or duplicate edge in Floor 2 layout ' + id);
      }
      seen.add(key);
      edges.push([a, b]);
      for (const [u, v] of [[a, b], [b, a]]) {
        if (!neighbors.has(u)) neighbors.set(u, []);
        neighbors.get(u).push(v);
      }
    }
    const nodes = [...neighbors.keys()].sort((a, b) => a - b);
    const reached = new Set([start]);
    for (const u of reached) for (const v of neighbors.get(u) ?? []) reached.add(v);
    if (edges.length !== Number(count) || !neighbors.has(start) || reached.size !== nodes.length ||
        new Set([start, ...exits]).size !== 3 || !exits.every(exit => reached.has(exit))) {
      throw Error('Incomplete or disconnected Floor 2 layout ' + id);
    }
    return { id, start, exits, nodes, edges };
  });
}

// Actual Global movement Artifacts are MOVE Parts in the Receptacle. They
// have no overlap with the RELIC rows called artifacts by the legacy planner.
export function movementArtifacts(scrap, items, files) {
  const ids = Object.keys(scrap.moveScrapData).sort();
  if (ids.length !== 12) throw Error('Review changed IS7 movement Artifact roster');
  return ids.map(id => {
    const row = scrap.moveScrapData[id], item = items[id];
    const description = row.scrapDesc.replace(/<color=[^>]+>|<\/color>/g, '');
    if (row.scrapId !== id || scrap.scrapItemToType[id] !== 'MOVE' || item?.type !== 'SCRAP' || !item.name ||
        !Number.isInteger(row.count) || row.count < 1 || ![0, 1].includes(row.step) ||
        (row.step === 0) !== description.includes('without using Energy') ||
        typeof row.isRandomMove !== 'boolean' || !['ALL', 'EVENTS,EMPTY', 'BATTLE_SHOP,SCRAP_SHOP'].includes(row.node.join(','))) {
      throw Error('Review IS7 movement rule for ' + id);
    }
    const grids = scrap.moveScrapRangeData[row.range]?.grids;
    if (row.rangeType === 'RANGE' ? !grids?.length : row.rangeType !== 'FULL_MAP' || row.range !== null) {
      throw Error('Invalid IS7 movement range for ' + id);
    }
    // Remove the origin. An offset describes a landing cell, not a walk.
    const offsets = grids?.filter(p => p.col || p.row).map(p => [p.col, p.row]) ?? null;
    const icon = 'content-art/integrated-strategies/itempic/' + item.iconId.toLowerCase() + '.webp';
    return {
      id, name: item.name, description, uses: row.count, energyCost: row.step, offsets,
      targets: row.node, random: row.isRandomMove,
      energyGain: Number(description.match(/gain (\d+) Energy after moving/)?.[1] ?? 0),
      expires: description.includes('cannot be carried over to next floor'),
      ...(files.has(icon) && { icon: '/' + icon }),
    };
  });
}

export function buildFloor2(scrap, items, files) {
  return {
    width, height,
    layouts: parseLayouts(read('references/layouts.md')),
    source: {
      url: 'https://github.com/kamisamax9/arknights-blacksea-route/blob/' + revision + '/references/' + encodeURIComponent('09-二层构型.md'),
      credit: 'Community layouts by the arknights-blacksea-route Authors. Extracted from screenshots, unverified on Global.',
      notice: read('references/LICENSE.md'),
      license: read('LICENSE'),
    },
    artifacts: movementArtifacts(scrap, items, files),
  };
}

// The main areas use the same community charts and notices as Floor 2.
// Their widths vary, including one narrower Floor 5 board. Use coordinates
// only to number the nodes, never to infer whether there is a road.
export function parseMainAreas(rows, bestia) {
  const counts = { 1: 3, 3: 10, 4: 10, 5: 10, 6: 1 };
  const result = Object.fromEntries(Object.keys(counts).map(key => [key, []]));
  for (const { floor, id, start: origin, targets, edges: roads } of rows) {
    const board = 'IS7 floor ' + floor + ' layout ' + id;
    if (result[floor]?.length !== id - 1) throw Error('Unexpected ' + board);
    const width = floor === 5 && id === 8 ? 9 : { 1: 5, 3: 7, 4: 8, 5: 10, 6: 6 }[floor];
    const height = floor === 1 ? 3 : 5;
    const index = point => {
      const [x, y] = point.split(',').map(Number);
      if (!/^\d,\d$/.test(point) || x >= width || y >= height) throw Error('Bad cell in ' + board);
      return x + width * y;
    };
    const start = index(origin), goals = targets.map(index);
    const edges = roads.split(' ').map(road => {
      const ends = road.split('-').map(index);
      const [a, b] = ends;
      if (ends.length !== 2 || !(b === a + width || (b === a + 1 && b % width !== 0))) throw Error('Bad edge in ' + board);
      return ends;
    });
    const nodes = [...new Set(edges.flat())].sort((a, b) => a - b);
    const reached = new Set([start]);
    for (const n of reached) {
      for (const [a, b] of edges) {
        if (a === n) reached.add(b);
        if (b === n) reached.add(a);
      }
    }
    const expected = floor === 4 ? 3 : floor === 1 && id !== 2 ? 2 : 1;
    if (new Set(edges.map(String)).size !== edges.length || !nodes.includes(start) || reached.size !== nodes.length ||
        goals.length !== expected || !goals.every(n => reached.has(n)) || new Set([start, ...goals]).size !== expected + 1) {
      throw Error('Invalid connectivity or goals in ' + board);
    }
    const boss = floor === 3 || floor === 5 || floor === 6;
    result[floor].push({
      id, floor, width, height, start, nodes, edges, exits: boss ? [] : goals,
      ...(floor === 6 && { label: bestia }), ...(boss && { bosses: goals }),
    });
  }
  for (const [key, count] of Object.entries(counts)) {
    if (result[key].length !== count) throw Error('Incomplete IS7 floor ' + key);
  }
  return result;
}

export function buildMainAreas(details) {
  // Only the third ending's extra floor is supported by the selected Global
  // client. The stage book's lateFloors also holds prospective area names.
  const bestia = details.zones.zone_6?.name;
  if (!bestia || !details.endings.ro6_ending_3) throw Error('Missing Global IS7 third ending');
  return {
    floorLayouts: parseMainAreas(JSON.parse(read('references/main-areas.json')), bestia),
    floorLayoutSource: {
      url: 'https://github.com/kamisamax9/arknights-blacksea-route/tree/' + revision + '/references',
      observationsUrl: 'https://github.com/ega0123/hlsh-helper/tree/b81965ba78918d8d6effb0e5006dc3c9b2e617c9/data/templates',
      credit: 'Community layouts by the arknights-blacksea-route Authors. Start positions cross-checked with hlsh-helper. Main areas only. Some connections differ between sources and remain unverified on Global.',
    },
  };
}
