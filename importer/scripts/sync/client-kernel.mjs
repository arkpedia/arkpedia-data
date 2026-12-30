// A Kernel token proves membership, never an effective date. Keep the last
// complete client observation across runners. Pending entries remember which
// tokens arrived together, even across a preload, an outage or a late notice.
import { ADDED, KERNEL, STANDARD, operatorLookup } from './kernel-pool.mjs';
import { serverDay, SERVER_TIME } from '../../lib/time/servers.mjs';

export const RECEIPT = 'data/kernel-pool.json';
export const REMOVED = 'Standard Removal Date';
const day = pool => serverDay(pool.openTime, SERVER_TIME.en.offset);
const reset = date => date.replaceAll('/', '-') + 'T04:00:00-07:00';
export const rotation = p => ['CLASSIC', 'CLASSIC_DOUBLE', 'FESCLASSIC'].includes(p.gachaRuleType);
const opening = p => Number.isInteger(p.openTime) && p.openTime * 1000 === Date.parse(reset(day(p)))
  && p.endTime === p.openTime + 14 * 86400 - 1;
// A client patch can schedule several consecutive rotations. A gap
// spanning multiple patch numbers does not tell us which patch added
// a token. Never backfill that gap from the oldest or newest opening.
const patch = pool => /_EN_(\d+)_\d+_\d+$/.exec(pool.gachaPoolId)?.[1];
export const featured = ({ dynMeta: m }) => [m?.main6RarityCharId, m?.sub6RarityCharId, ...(m?.rare5CharList ?? []),
  ...(m?.rarityPickCharDict?.TIER_6 ?? []), ...(m?.rarityPickCharDict?.TIER_5 ?? [])].filter(Boolean);

// Recognise only an affirmative roster adjustment, never a permit, a
// recruitment update, a debut, or an announcement's publication timestamp.
// Example: "After December 17, 2024, 04:00 (UTC-7), certain Operators will
// be added in [Kernel Headhunting]." followed by rarity-labelled lists.
export function rosterAdjustments(posts) {
  const moves = [], problems = [];
  for (const { lines, url } of posts) {
    for (const [i, raw] of lines.entries()) {
      const line = raw.trim().replace(/\s+/g, ' ');
      const match = /^(?:After|From|Starting(?: from)?) ([A-Za-z]+ \d{1,2}, 20\d\d), 04:00 \(UTC-7\),? (?:certain|the following) Operators? will be (added (?:in|to) \[?Kernel|removed from \[?Standard) Headhunting\]?\s*[.:]?$/i.exec(line);
      if (!match) continue;
      const ms = Date.parse(match[1] + ' 11:00 UTC');
      const operators = [];
      for (const text of lines.slice(i + 1)) {
        const tier = /^(★{4,6})\s*[:：]\s*(.+)$/.exec(text.trim());
        if (!tier) break;
        for (const name of tier[2].split(/\s*\/\s*|,\s*/)) operators.push({ name, rarity: tier[1].length });
      }
      if (!operators.length || !Number.isFinite(ms) ||
          new Date(ms).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }) !== match[1]) {
        problems.push('Unreadable dated roster adjustment in ' + url);
        continue;
      }
      moves.push({ day: serverDay(ms / 1000, SERVER_TIME.en.offset), banner: { type: /^added/i.test(match[2]) ? 'kernel' : 'standard' }, operators, source: url });
    }
  }
  return { moves, problems };
}

const tokenSuffix = { jp: 'の印（中堅）', kr: '의 커널 증표' };
export function clientTokens({ characters, items, operators, region = 'en' }) {
  const byId = new Map(), errors = [];
  for (const op of operators) {
    if (!op.internalName) continue;
    if (byId.has(op.internalName)) errors.push('Duplicate operator ID ' + op.internalName);
    byId.set(op.internalName, op);
  }
  const ids = new Set([
    ...Object.keys(characters).filter(id => characters[id]?.classicPotentialItemId),
    ...Object.keys(items).filter(id => id.startsWith('class_p_char_')).map(id => id.slice('class_p_'.length)),
  ]);
  for (const id of ids) {
    const op = byId.get(id), character = characters[id], key = 'class_p_' + id;
    const token = items[key];
    if (!op || character?.classicPotentialItemId !== key || token?.itemId !== key
      || character.rarity !== 'TIER_' + op.rarity || token.rarity !== character.rarity
      || (region === 'en' ? !/\bKernel Token$/i.test(token.name) : token.name !== character.name + tokenSuffix[region])) {
      errors.push(id + ': ' + region.toUpperCase() + ' character, Kernel token and operator ID or rarity disagree');
    }
  }
  if (!ids.size) errors.push(region.toUpperCase() + ' client has no Kernel tokens');
  return { ids: [...ids].sort(), byId, errors };
}

// The same checks run offline against the final source tree, after all
// other stages have written operator records. Only the import sees the pin.
export function checkKernelReceipt({ receipt, operators, banners, client }) {
  if (receipt?.version !== 1 || !Array.isArray(receipt.tokens) || !receipt.tokens.length ||
    !receipt.through || !receipt.pending || !receipt.adopted) return ['Missing or invalid Kernel client receipt'];
  const errors = [];
  const byId = new Map(operators.map(op => [op.internalName, op]));
  const tokens = new Set(receipt.tokens);
  if (!banners.some(b => b.globalPoolId === receipt.through)) errors.push('Unknown Kernel receipt rotation');
  if (tokens.size !== receipt.tokens.length) errors.push('Duplicate Kernel receipt token');
  if (client) {
    const seen = clientTokens({ ...client, operators });
    errors.push(...seen.errors);
    if (JSON.stringify(seen.ids) !== JSON.stringify(receipt.tokens)) errors.push('Kernel receipt differs from EN client tokens');
    const pools = client.gachaTable.gachaPoolClient.filter(rotation).sort((a, b) => a.openTime - b.openTime);
    for (const pool of pools) {
      for (const id of featured(pool)) {
        const op = byId.get(id);
        if (!tokens.has(id)) errors.push(pool.gachaPoolId + ': featured operator has no Kernel token ' + id);
        const explicit = op?.howToObtain?.[ADDED];
        const date = receipt.pending[id]?.kernel?.day ?? op?.characterInfo?.[ADDED];
        const start = explicit ? Date.parse(explicit) : date && Date.parse(reset(date));
        if (start > pool.openTime * 1000) errors.push(pool.gachaPoolId + ': featured before Kernel admission ' + id);
      }
    }
    if (pools.at(-1)?.gachaPoolId !== receipt.through) errors.push('Kernel receipt misses the latest EN rotation');
  }
  for (const op of operators) {
    const id = op.internalName;
    if ((op.howToObtain?.[KERNEL] === 'Yes') !== (tokens.has(id) && !receipt.pending[id])) {
      errors.push(op.name + ': Kernel eligibility disagrees with confirmed EN tokens');
    }
  }
  for (const id of tokens) if (!byId.has(id)) errors.push('Unknown Kernel operator ' + id);
  for (const id of Object.keys(receipt.pending)) {
    if (!tokens.has(id) || receipt.adopted[id] || !/^[a-f0-9]{40}$/.test(receipt.pending[id]?.pin)
      || byId.get(id)?.howToObtain?.[STANDARD] !== 'Yes') errors.push(id + ': invalid pending Kernel token');
  }
  for (const [id, entry] of Object.entries(receipt.adopted)) {
    const op = byId.get(id), fields = op?.howToObtain;
    const matches = (pool, instant) => pool && banners.some(b => b.globalPoolId === pool && !b.global_date_estimated
      && Date.parse(b.global_window?.startAt) === Date.parse(instant)) && (!client || client.gachaTable.gachaPoolClient
        .some(p => p.gachaPoolId === pool && opening(p) && p.openTime * 1000 === Date.parse(instant)));
    if (!entry.source && (!entry.cohort?.length || entry.cohort.some(other => !tokens.has(other)
      || byId.get(other)?.rarity < 5 || (receipt.adopted[other] ?? receipt.pending[other])?.pin !== entry.pin))) {
      errors.push(id + ': missing Kernel transfer evidence');
    }
    if (!tokens.has(id) || fields?.[KERNEL] !== 'Yes' || fields?.[ADDED] !== entry.kernel ||
      !matches(entry.pool, entry.kernel) || fields?.[STANDARD] !== (entry.standard ? 'No' : 'Yes') ||
      fields?.[REMOVED] !== entry.standard || (op?.rarity === 4) !== !entry.standard ||
      (entry.standard && (!matches(entry.standardPool, entry.standard) || op.characterInfo?.[ADDED] !== entry.standard.slice(0, 10).replaceAll('-', '/')))) {
      errors.push(id + ': Kernel transfer fields or banner dates differ from the accepted transition');
    }
  }
  return errors;
}

export function planClientKernel({ operators, characters, items, gachaTable, banners, posts, moves = [], previous, pin, now }) {
  const { ids, byId, errors } = clientTokens({ operators, characters, items });
  const pools = gachaTable.gachaPoolClient;
  const rotations = pools.filter(rotation).sort((a, b) => a.openTime - b.openTime);
  const known = new Set(previous?.tokens ?? []);
  const adopted = { ...previous?.adopted };
  const pending = {}, changes = [], holds = [];
  const find = operatorLookup(operators);
  const anchors = new Map(), deferred = [];
  const adjustments = rosterAdjustments(posts);
  errors.push(...adjustments.problems);
  const matches = p => banners.find(b => b.globalPoolId === p.gachaPoolId && !b.global_date_estimated
    && Date.parse(b.global_window?.startAt) === p.openTime * 1000);
  if (!rotations.length || !opening(rotations.at(-1)) || !matches(rotations.at(-1))) errors.push('Missing latest confirmed Kernel rotation');
  if (previous && !rotations.some(p => p.gachaPoolId === previous.through)) errors.push('Previous Kernel rotation missing in EN client');
  for (const id of known) if (!ids.includes(id)) errors.push(id + ': previously observed Kernel token disappeared');
  for (const op of operators) {
    if (op.howToObtain?.[KERNEL] === 'Yes' && !ids.includes(op.internalName)) errors.push(op.name + ': recorded Kernel membership has no EN token');
  }
  // Resolve the complete statement before planning any writes. A Standard
  // banner anchors only the departure. A Kernel banner anchors only arrival.
  for (const [id, evidence] of Object.entries(previous?.pending ?? {})) {
    const pair = {};
    for (const type of ['standard', 'kernel']) {
      const saved = evidence[type];
      if (!saved) continue;
      if (!saved.pool) {
        const op = byId.get(id);
        if (op) deferred.push({ day: saved.day, banner: { type, label: saved.label },
          operators: [{ name: op.name, rarity: op.rarity }], source: saved.source });
        continue;
      }
      const pool = pools.find(p => p.gachaPoolId === saved.pool);
      if (!pool || !opening(pool) || !matches(pool) || day(pool) !== saved.day) {
        errors.push(id + ': pending ' + type + ' date changed in client');
      } else pair[type] = { pool, source: saved.source, cohort: saved.cohort };
    }
    anchors.set(id, pair);
  }
  for (const move of [...deferred, ...moves, ...adjustments.moves]) {
    const { type, label } = move.banner;
    const pool = pools.filter(p => (type === 'kernel' ? rotation(p) : p.gachaRuleType === 'DOUBLE')
      && opening(p) && day(p) === move.day);
    const awaitingClient = !pool.length && Date.parse(reset(move.day)) > now.getTime();
    if (!awaitingClient && (pool.length !== 1 || !matches(pool[0]) || label && matches(pool[0]).name !== label + ' (Global)')) {
      errors.push(move.source + ': no unique client ' + type + ' opening on ' + move.day);
      continue;
    }
    for (const { name, rarity } of move.operators) {
      const op = find(name);
      if (!op || op.rarity !== rarity || rarity < 4 || (rarity === 4 && type === 'standard')) {
        errors.push(move.source + ': conflicting Kernel transfer for ' + name);
        continue;
      }
      const id = op.internalName;
      const fields = op.howToObtain;
      if (fields?.[KERNEL] === 'Yes') {
        const date = fields[type === 'standard' ? REMOVED : ADDED] ?? op.characterInfo?.[ADDED];
        if (date !== move.day && date !== reset(move.day)) errors.push(name + ': transfer conflicts with reviewed ' + type + ' date');
        continue;
      }
      if (!ids.includes(id)) {
        const reason = name + ': dated transfer missing matching EN Kernel token';
        if (awaitingClient || pool[0].openTime * 1000 > now.getTime()) holds.push({ id, reason });
        else errors.push(reason);
        continue;
      }
      const pair = anchors.get(id) ?? {};
      const before = pair[type];
      if (before && (before.day ?? day(before.pool)) !== move.day && !(rarity === 4 && before.cohort)) {
        errors.push(name + ': conflicting ' + type + ' transfer dates');
      }
      pair[type] = { pool: pool[0], day: move.day, label, source: move.source };
      anchors.set(id, pair);
    }
  }
  if (errors.length) return { errors, changes, holds };

  // Only previously unseen tokens can join a cohort. Never associate a
  // longstanding token with an unrelated later patch just because it has
  // no recorded date. The first run can seed history, not manufacture it.
  for (const id of ids) {
    const op = byId.get(id), fields = op.howToObtain;
    if (fields?.[KERNEL] === 'Yes') continue;
    if (![4, 5, 6].includes(op.rarity) || fields?.[STANDARD] !== 'Yes' || fields.Limited === 'Yes' ||
      fields.Welfare === 'Yes' || fields[ADDED] || fields[REMOVED] || !op.characterInfo?.['Release Date'] ||
      ![undefined, null, '', 'N/A'].includes(op.characterInfo[ADDED])) {
      errors.push(op.name + ': token contradicts existing acquisition metadata');
      continue;
    }
    const before = previous?.pending[id];
    if (known.has(id) && !before) errors.push(op.name + ': confirmed Kernel eligibility disappeared');
    pending[id] = before ?? { pin, after: previous?.through ?? null };
  }

  const batch = { ...pending };
  for (const [id, evidence] of Object.entries(batch)) {
    const op = byId.get(id);
    const anchor = anchors.get(id) ?? {};
    const index = rotations.findIndex(p => p.gachaPoolId === evidence.after);
    const prior = rotations[index], next = prior && rotations[index + 1];
    // This transition must be visible in the first new rotation itself.
    // The featured IDs must also have gained tokens in the SAME snapshot.
    // A standalone 4★ token or a later rotation is insufficient evidence.
    const cohort = anchor.kernel?.cohort ?? (next && featured(next).filter(other => batch[other]?.pin === evidence.pin
      && batch[other].after === evidence.after && byId.get(other)?.rarity >= 5));
    const ambiguous = next && (rotations.slice(index + 2).some(p => !patch(next) || patch(p) !== patch(next))
      || rotations.filter(p => p.openTime === next.openTime).length !== 1);
    const corroborated = cohort?.length && next && !ambiguous && opening(next)
      && next.openTime === prior.endTime + 1 && matches(next);
    const kernel = anchor.kernel ? anchor.kernel.pool : corroborated ? next : null;
    const standard = anchor.standard?.pool;
    if (op.rarity > 4 && corroborated && anchor.kernel && kernel !== next ||
      standard && kernel && (standard.openTime > kernel.openTime || !anchor.kernel?.source && standard.endTime < kernel.openTime - 1)) {
      errors.push(op.name + ': Kernel rotation and dated transfer disagree');
      continue;
    }
    if (!kernel || op.rarity > 4 && !standard) {
      const lacks = [!kernel && 'verified Kernel opening', op.rarity > 4 && !standard && 'dated Standard removal'].filter(Boolean).join(' and ');
      const reason = op.name + ': EN token awaiting ' + lacks;
      const alreadyFeatured = rotations.some(p => p.openTime * 1000 <= now.getTime() && featured(p).includes(id));
      if (op.rarity > 4 && (alreadyFeatured || [standard, kernel].some(p => p && p.openTime * 1000 <= now.getTime()))) errors.push(reason);
      else {
        holds.push({ id, reason });
        pending[id] = { ...evidence,
          ...(anchor.kernel && !kernel ? { kernel: anchor.kernel } : {}),
          ...(anchor.standard && !standard ? { standard: anchor.standard } : {}),
          ...(kernel ? { kernel: { pool: kernel.gachaPoolId, day: day(kernel),
            ...(anchor.kernel?.source ? { source: anchor.kernel.source } : { cohort }) } } : {}),
          ...(standard ? { standard: { pool: standard.gachaPoolId, day: day(standard), source: anchor.standard.source } } : {}) };
      }
      continue;
    }
    const release = Date.parse(reset(op.characterInfo['Release Date']));
    if (!Number.isFinite(release) || release >= (standard ?? kernel).openTime * 1000) {
      errors.push(op.name + ': proposed transfer predates its release');
      continue;
    }
    const entry = { pin: evidence.pin, pool: kernel.gachaPoolId, kernel: reset(day(kernel)),
      ...(anchor.kernel?.source ? { source: anchor.kernel.source } : { cohort }),
      ...(standard ? { standardPool: standard.gachaPoolId, standard: reset(day(standard)), standardSource: anchor.standard.source } : {}) };
    const nextOp = structuredClone(op);
    nextOp.howToObtain[KERNEL] = 'Yes';
    nextOp.howToObtain[ADDED] = entry.kernel;
    if (standard) {
      nextOp.howToObtain[STANDARD] = 'No';
      nextOp.howToObtain[REMOVED] = entry.standard;
      // Keep the legacy transfer day used for membership checks against
      // complete permit ranges (e.g. post 4814). This is the verified
      // Standard move day. The simulator gives each explicit instant
      // above priority over this older single-date field.
      nextOp.characterInfo[ADDED] = day(standard);
    }
    delete pending[id];
    adopted[id] = entry;
    changes.push({ op, next: nextOp });
  }
  const receipt = { version: 1, through: rotations.at(-1).gachaPoolId, tokens: ids, pending, adopted };
  return { receipt, errors, changes, holds };
}
