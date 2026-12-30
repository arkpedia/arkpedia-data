// A regional announcement identifies the change. The local character and
// item tables establish identity and Kernel membership, and the local pool
// confirms the exact reset. No EN date, token or lineup dates another server.
import { ADDED, KERNEL, STANDARD } from './kernel-pool.mjs';
import { clientTokens, featured, REMOVED, rotation } from './client-kernel.mjs';

export const REGIONS = ['jp', 'kr'];
const sources = {
  jp: /^https:\/\/www\.arknights\.jp\/news\/[1-9]\d*$/,
  kr: /^https:\/\/cafe\.naver\.com\/f-e\/cafes\/29703924\/articles\/[1-9]\d*$/,
};
const validPin = pin => /^[a-f0-9]{40}$/.test(pin);
const field = (region, name) => region.toUpperCase() + ' ' + name;
const localName = name => String(name ?? '').normalize('NFKC').replace(/\s/g, '').replace(/[’‘]/g, "'");
const instant = day => day.replaceAll('/', '-') + 'T04:00:00+09:00';
const validDay = day => /^20\d\d\/\d\d\/\d\d$/.test(day) && Number.isFinite(Date.parse(instant(day)))
  && new Date(day.replaceAll('/', '-') + 'T00:00Z').toISOString().slice(0, 10) === day.replaceAll('/', '-');
const dateField = { standard: REMOVED, kernel: ADDED };
const poolId = (region, kind, id) => new RegExp('^' + (kind === 'kernel' ? '(?:CLASSIC(?:_DOUBLE)?|FESCLASSIC)' : '(?:DOUBLE|NORM)')
  + '_' + region.toUpperCase() + '_[0-9_]+$').test(id);

function regionalClient(region, client, operators) {
  const { ids, byId, errors } = clientTokens({ ...client, operators, region });
  const pools = client.gachaTable.gachaPoolClient;
  const rotations = pools.filter(rotation).sort((a, b) => a.openTime - b.openTime);
  const names = new Map();
  for (const [id, character] of Object.entries(client.characters)) {
    const key = localName(character.name);
    if (!key || !byId.has(id)) continue;
    names.set(key, names.has(key) ? null : id);
  }
  if (!rotations.length || rotations.some(p => !poolId(region, 'kernel', p.gachaPoolId))) {
    errors.push(region + ': missing or foreign Kernel rotations');
  }
  const openings = (kind, day) => pools.filter(p => (kind === 'kernel' ? rotation(p) : ['DOUBLE', 'NORMAL'].includes(p.gachaRuleType))
    && p.openTime * 1000 === Date.parse(instant(day)) && p.endTime === p.openTime + 14 * 86400 - 1
    && poolId(region, kind, p.gachaPoolId));
  return { ids, byId, names, errors, rotations, openings, characters: client.characters };
}

// Historical operators were already in Kernel before regional tracking.
// Preserve their reviewed flags and only fill missing, independently dated
// overrides. A *new* adoption anywhere enables explicit flags on BOTH
// servers, so a missing notice cannot inherit Global's switch.
function legacyIds(receipt) {
  return new Set(receipt.tokens.filter(id => !receipt.adopted[id] && !receipt.pending[id]));
}
function expectedFields(receipt) {
  const legacy = legacyIds(receipt);
  const tracked = new Set(Object.keys(receipt.adopted));
  const fields = new Map();
  for (const region of REGIONS) {
    for (const [id, record] of Object.entries(receipt.regions[region].records)) {
      for (const [kind, name] of Object.entries(dateField)) {
        const entry = record[kind];
        if (!entry?.pool) continue;
        if (!legacy.has(id)) tracked.add(id);
        const row = fields.get(id) ?? {};
        row[field(region, name)] = instant(entry.day);
        fields.set(id, row);
      }
    }
  }
  for (const id of tracked) {
    const row = fields.get(id) ?? {};
    for (const region of REGIONS) {
      row[field(region, KERNEL)] = row[field(region, ADDED)] ? 'Yes' : 'No';
      row[field(region, STANDARD)] = row[field(region, REMOVED)] ? 'No' : 'Yes';
    }
    fields.set(id, row);
  }
  return { fields, tracked, legacy };
}

function reconcileRegion({ region, client, notices, previous, legacy, pin, now, errors, holds }) {
  const records = structuredClone(previous?.records ?? {});
  const { ids, byId, names, rotations, openings, characters } = client;
  const fail = reason => errors.push(region.toUpperCase() + ': ' + reason);
  const wait = (id, reason, sourceRef) => holds.push({ id: region + ':' + id, reason: region.toUpperCase() + ': ' + reason, sourceRef });
  const tokens = new Set(ids);
  if (previous?.through && !rotations.some(p => p.gachaPoolId === previous.through)) fail('previous Kernel rotation disappeared');
  for (const id of previous?.tokens ?? []) if (!tokens.has(id)) fail(id + ': Kernel token disappeared');
  for (const id of ids) {
    if (legacy.has(id)) continue;
    records[id] ??= {};
    records[id].token ??= pin;
  }
  if (notices.unavailable) {
    wait('feed', 'Official roster announcements unavailable. Retrying on the next import.');
  } else {
    for (const problem of notices.problems) fail(problem);
    const checked = new Set(notices.checkedSources ?? []);
    const confirmed = new Set();
    for (const { banner, day, operators, source } of notices.moves) {
      const kind = banner?.type;
      if (!sources[region].test(source) || !validDay(day) || !Object.hasOwn(dateField, kind) || !operators?.length) {
        fail('Invalid regional roster announcement');
        continue;
      }
      for (const { name, rarity } of operators) {
        const id = names.get(localName(name));
        const op = byId.get(id);
        if (!op || op.rarity !== rarity || characters[id].rarity !== 'TIER_' + rarity ||
          ![4, 5, 6].includes(rarity) || (kind === 'standard' && rarity === 4)) {
          fail('Unresolved name or rarity for ' + name + ' in ' + source);
          continue;
        }
        checked.add(source);
        confirmed.add([source, id, kind, day].join('|'));
        const record = records[id] ??= {};
        if (record[kind] && record[kind].day !== day) fail(id + ': conflicting ' + kind + ' announcement dates');
        else record[kind] ??= { day, source };
      }
    }
    // A rechecked article that silently drops one name must not carry a
    // stale pending transition into the next client update.
    for (const [id, prior] of Object.entries(previous?.records ?? {})) {
      for (const kind of Object.keys(dateField)) {
        const entry = prior[kind];
        if (entry && checked.has(entry.source) && !confirmed.has([entry.source, id, kind, entry.day].join('|'))) {
          fail(id + ': ' + kind + ' transfer missing from rechecked ' + entry.source);
        }
      }
    }
  }
  for (const [id, record] of Object.entries(records)) {
    const op = byId.get(id);
    if (!op || !characters[id] || characters[id].rarity !== 'TIER_' + op.rarity || !op.howToObtain ||
        ![4, 5, 6].includes(op.rarity) || op.howToObtain.Limited === 'Yes' || op.howToObtain.Welfare === 'Yes') {
      fail(id + ': invalid transfer candidate');
      continue;
    }
    if (!record.kernel && record.token) wait(id, op.name + ': token awaiting a dated regional Kernel announcement');
    for (const kind of Object.keys(dateField)) {
      const entry = record[kind];
      if (!entry) continue;
      const date = instant(entry.day);
      const release = op.characterInfo?.['Release Date'];
      if (!validDay(release) || instant(release) >= date) {
        fail(id + ': transfer must follow release');
        continue;
      }
      const pools = openings(kind, entry.day);
      if (pools.length > 1 || entry.pool && entry.pool !== pools[0]?.gachaPoolId) {
        fail(id + ': conflicting regional ' + kind + ' opening');
        continue;
      }
      if (!pools.length || kind === 'kernel' && !tokens.has(id)) {
        const reason = op.name + ': ' + kind + ' announcement on ' + entry.day + ' awaits ' + (!pools.length ? 'local rotation' : 'local Kernel token');
        if (Date.parse(date) <= now.getTime()) fail(reason);
        else wait(id + ':' + kind, reason, entry.source);
        continue;
      }
      if (!entry.pool && notices.unavailable) {
        const reason = op.name + ': awaiting recheck of the dated regional ' + kind + ' announcement';
        if (Date.parse(date) <= now.getTime()) fail(reason);
        else wait(id + ':' + kind, reason, entry.source);
        continue;
      }
      // Standard exits can predate the token (e.g. October 2026).
      entry.pool ??= pools[0].gachaPoolId;
      entry.pin ??= pin;
    }
    if (record.standard && record.kernel && record.standard.day > record.kernel.day) fail(id + ': Standard removal after Kernel admission');
  }
  return { ...(previous?.through || !notices.unavailable ? { through: rotations.at(-1)?.gachaPoolId } : {}), tokens: ids, records };
}

export function planRegionalKernel({ operators, receipt, previous, clients, notices, pin, now }) {
  const errors = [], holds = [], regions = {}, changes = [];
  for (const region of REGIONS) {
    const client = regionalClient(region, clients[region], operators);
    errors.push(...client.errors);
    if (!client.errors.length) regions[region] = reconcileRegion({ region, client, notices: notices[region],
      previous: previous?.regions?.[region], legacy: legacyIds(receipt), pin, now, errors, holds });
  }
  if (errors.length) return { errors, holds, changes };
  const { fields, tracked } = expectedFields({ ...receipt, regions });
  for (const op of operators) {
    const row = fields.get(op.internalName);
    if (!row) continue;
    const obtain = op.howToObtain;
    if (tracked.has(op.internalName) && obtain?.[STANDARD] !== 'Yes' && !receipt.adopted[op.internalName]) {
      errors.push(op.name + ': inconsistent Standard membership');
      continue;
    }
    for (const [key, date] of Object.entries(row)) {
      if (key.endsWith(' Date') && obtain?.[key] && obtain[key] !== date) errors.push(op.name + ': conflicting reviewed ' + key);
    }
    if (Object.entries(row).some(([key, value]) => obtain?.[key] !== value)) {
      changes.push({ op, next: { ...op, howToObtain: { ...obtain, ...row } } });
    }
  }
  return { errors, holds, changes, regions };
}

// The published receipt can be checked without a checkout. The importer
// additionally repeats the joins against each region's own pinned tables,
// after downstream stages have finished writing the final source tree.
export function checkRegionalKernel({ operators, receipt, clients, now }) {
  if (!receipt?.regions || REGIONS.some(region => !receipt.regions[region]?.records || !Array.isArray(receipt.regions[region].tokens))) {
    return ['Missing or invalid regional Kernel receipt'];
  }
  const errors = [];
  const { fields, tracked, legacy } = expectedFields(receipt);
  const byId = new Map(operators.map(op => [op.internalName, op]));
  for (const region of REGIONS) {
    const { records, tokens, through } = receipt.regions[region];
    const fail = reason => errors.push(region.toUpperCase() + ': ' + reason);
    if (!tokens.length || new Set(tokens).size !== tokens.length || through && !poolId(region, 'kernel', through)) fail('invalid regional token snapshot');
    for (const id of legacy) if (!tokens.includes(id)) fail(id + ': reviewed membership without regional Kernel token');
    for (const id of tokens) {
      if (!byId.has(id) || !legacy.has(id) && !records[id]?.token) fail(id + ': missing regional Kernel token evidence');
    }
    const client = clients && regionalClient(region, clients[region], operators);
    if (client) {
      errors.push(...client.errors);
      if (JSON.stringify(tokens) !== JSON.stringify(client.ids)) fail('receipt differs from regional client tokens');
      if (through && client.rotations.at(-1)?.gachaPoolId !== through) fail('stale regional Kernel rotation');
      for (const p of client.rotations) {
        for (const id of featured(p)) {
          if (!tokens.includes(id)) fail(id + ': featured operator without regional Kernel token');
          if (!legacy.has(id) && p.openTime * 1000 <= now?.getTime() && !records[id]?.kernel?.pool) {
            fail(id + ': already featured without confirmed local Kernel admission');
          }
          const start = records[id]?.kernel?.day;
          if (start && Date.parse(instant(start)) > p.openTime * 1000) fail(id + ': featured before regional Kernel admission');
        }
      }
    }
    for (const [id, record] of Object.entries(records)) {
      const op = byId.get(id);
      if (!op || record.token && (!validPin(record.token) || !tokens.includes(id)) ||
        record.standard && (op.rarity === 4 || record.kernel && record.standard.day > record.kernel.day)) {
        fail(id + ': invalid regional Kernel record');
      }
      for (const kind of Object.keys(dateField)) {
        const entry = record[kind];
        if (!entry) continue;
        if (!validDay(entry.day) || !sources[region].test(entry.source)) {
          fail(id + ': invalid regional transfer evidence');
          continue;
        }
        if (!entry.pool) {
          if (Date.parse(instant(entry.day)) <= now?.getTime()) fail(id + ': unresolved regional ' + kind + ' deadline');
          continue;
        }
        const pools = client?.openings(kind, entry.day);
        if (!poolId(region, kind, entry.pool) || !validPin(entry.pin) ||
          kind === 'kernel' && !tokens.includes(id) || pools && (pools.length !== 1 || pools[0].gachaPoolId !== entry.pool)) {
          fail(id + ': mismatched ' + kind + ' client evidence');
        }
      }
    }
    for (const op of operators) {
      const row = fields.get(op.internalName);
      for (const key of [KERNEL, STANDARD, ADDED, REMOVED]) {
        const name = field(region, key);
        if (legacy.has(op.internalName) && !row?.[name] && key.endsWith(' Date')) continue;
        if (op.howToObtain?.[name] !== row?.[name]) fail(op.name + ': ' + name + ' disagrees with regional evidence');
      }
      if (tracked.has(op.internalName) && op.rarity === 4 && op.howToObtain?.[STANDARD] !== 'Yes') {
        fail(op.name + ': 4★ Kernel transfer must preserve Standard eligibility');
      }
    }
  }
  return errors;
}
