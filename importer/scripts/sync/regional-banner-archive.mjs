// Some official bulletins (notably the two-week Standard rotations) are
// image-only. Look up their local transcriptions by both client days and
// mechanic. The archive never sets a date or marks a pool announced.
import { serverDay } from '../../lib/time/servers.mjs';

export const archiveUrls = {
  jp: 'https://arknights.wikiru.jp/?%E3%82%AC%E3%83%81%E3%83%A3',
  kr: 'https://namu.moe/w/%EB%AA%85%EC%9D%BC%EB%B0%A9%EC%A3%BC/%ED%97%A4%EB%93%9C%ED%97%8C%ED%8C%85',
};
const clean = value => value.replace(/<[^>]*>|&#91;\w+&#93;|&emsp;/g, '').replace(/&amp;/g, '&').trim();
const fold = value => value.normalize('NFKC').replace(/\s/g, '').toLowerCase();
const pad = n => String(n).padStart(2, '0');
const days = row => [row.startAt, row.endAt].map(iso => serverDay(Date.parse(iso) / 1000, 9).replaceAll('/', '-'));

function japanese(rows, index, year, heading) {
  const [a, z, title, ...rest] = rows[index];
  if (!year || !/^\d\d\/\d\d$/.test(a) || !/^\d\d\/\d\d$/.test(z)) return;
  const start = year + '-' + a.replace('/', '-'), end = (+year + Number(z < a)) + '-' + z.replace('/', '-');
  if (heading === '常設スカウト') return { start, end, type: 'standard', names: rest };
  const notes = rest.pop();
  if (heading === '連合作戦' && rows[index + 1]?.length === 5) {
    return { start, end, type: 'joint', names: [...rest, ...rows[index + 1]] };
  }
  if (!title || !heading.endsWith('スカウト') || /中堅|セレクト|スペシャル/.test(heading)) return;
  const type = heading === 'イベントスカウト' ? 'featured' : 'limited';
  const extra = /実装(.+)復刻/.exec(notes)?.[1].split('、');
  return { start, end, type, title: title.replace(/[(（]復刻[)）]$/, ''), names: rest.filter(Boolean), extra };
}

function korean([period, title, ...rest], heading) {
  if (!title || rest.length < 2) return;
  let type, extra;
  if (/한국 서버 일반 헤드헌팅 기록/.test(heading) && /^로테이션\s*\d+$/.test(title)) type = 'standard';
  else if (/특선 헤드헌팅/.test(heading) && /^연합\s*작전/.test(title)) type = 'joint';
  else if (/이벤트 헤드헌팅/.test(heading) && !/콜라보/.test(heading)) type = 'featured';
  else if (title.includes('(요스타)') && !title.includes('미정')) {
    [period, title] = [title.split('(중국)').at(-1), period];
    type = 'limited';
    if (rest.length === 3 && rest[2].includes('보정 적용')) extra = rest.pop().split('(')[0].split(',');
    if (rest.length !== 2) return;
  } else return;
  const dates = [...period.matchAll(/(20\d\d)년\s*(\d{1,2})월\s*(\d{1,2})일/g)].map(([, y, m, d]) => [y, pad(m), pad(d)].join('-'));
  if (dates.length !== 2) return;
  const named = type === 'featured' || type === 'limited';
  return { start: dates[0], end: dates[1], type, title: named ? title.replace(/\(재개방\)$/, '') : null,
    names: rest.filter(Boolean).flatMap(cell => cell.split(',')), extra };
}

export function parseRegionalArchive({ server, html, characters, windows, banners }) {
  const names = new Map(), byRun = new Map(), found = {}, ambiguous = new Set();
  for (const [id, op] of Object.entries(characters)) {
    if (!id.startsWith('char_') || !op.name || !/^TIER_[456]$/.test(op.rarity)) continue;
    const key = fold(op.name);
    names.set(key, names.has(key) ? null : id);
  }
  for (const banner of banners) {
    const row = windows[banner.name];
    if (!row?.poolId?.includes('_' + server.toUpperCase() + '_')) continue;
    const key = [banner.pull_type, ...days(row)].join('/');
    byRun.set(key, byRun.has(key) ? null : row);
  }
  let year, heading = '', anchor = '';
  for (const [block] of html.matchAll(/<h[2345]\b[^>]*>[\s\S]*?<\/h[2345]>|<strong>[^<]+<\/strong>|<table\b[^>]*>[\s\S]*?<\/table>/gi)) {
    if (block.startsWith('<h')) {
      heading = clean(block);
      year = /^(20\d\d)年/.exec(heading)?.[1];
      anchor = /\bid=["']([\w.-]+)["']/.exec(block)?.[1] ?? '';
      continue;
    }
    if (block.startsWith('<strong>')) {
      if (server === 'jp') heading = clean(block);
      continue;
    }
    const rows = [...block.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(([, row]) =>
      [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(([, cell]) => clean(cell)));
    for (const [i, row] of rows.entries()) {
      const record = server === 'jp' ? japanese(rows, i, year, heading) : korean(row, heading);
      if (!record) continue;
      const { start, end, type, title, names: list, extra = [] } = record;
      const window = byRun.get([type, start, end].join('/'));
      if (!window || title && fold(window.localName) !== fold(title)) continue;
      const id = window.poolId;
      if (ambiguous.has(id)) continue;
      if (found[id]) { delete found[id]; ambiguous.add(id); continue; }
      const ids = list.map(name => names.get(fold(name))), boosted = extra.map(name => names.get(fold(name)));
      if (ids.some(id => !id) || boosted.some(id => !id || characters[id].rarity !== 'TIER_6')) continue;
      // A modern limited banner with missing 5x slots is incomplete.
      if (id.startsWith('LIMITED_') && boosted.length !== 3) continue;
      const tier = n => ids.filter(id => characters[id].rarity === 'TIER_' + n);
      found[id] = { start, end, six_stars: tier(6), five_stars: tier(5), four_stars: tier(4), rate_up_six_stars: boosted,
        source: archiveUrls[server] + (anchor ? '#' + anchor : '') };
    }
  }
  return found;
}

export async function readRegionalArchive(inputs, fetcher, now) {
  const { server, windows } = inputs;
  // Only current and upcoming runs can need a new archive row. The importer
  // retains old evidence after the bounded official feed moves on.
  const recent = Object.fromEntries(Object.entries(windows).filter(([, row]) =>
    /^(?:DOUBLE|SINGLE|LINKAGE|NORM|LIMITED)_/.test(row.poolId) && Date.parse(row.endAt) >= now - 30 * 86400000));
  if (!Object.keys(recent).length) return {};
  const response = await fetcher(archiveUrls[server], { redirect: 'error', signal: AbortSignal.timeout(15000),
    headers: { 'user-agent': 'Arkpedia-refresh/1.0 (+https://arkpedia.net)', accept: 'text/html' } });
  if (!response.ok) throw new Error('Regional archive HTTP ' + response.status);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 4000000) throw new Error('Regional archive too large');
    chunks.push(chunk);
  }
  const html = Buffer.concat(chunks).toString('utf8');
  return parseRegionalArchive({ ...inputs, windows: recent, html });
}
