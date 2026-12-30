// Regional transfers are independent statements. In particular JP 4165
// was posted 71 days before Kernel entry, and KR 1247954 and 1248889
// announced the two boundaries separately.
import { newsLines } from '../build/official-news.mjs';
import { cafeApi, cafeSource, officialMenu } from './official-cafe.mjs';

const JP = 'https://www.arknights.jp/api/resource/news';
const KR = 'https://apis.naver.com/cafe-web/cafe-boardlist-api/v1/cafes/29703924';
const DAY = 86400000;
const LOOKBACK = 120 * DAY;
// Sanity-check the five reviewed seed rosters before the first receipt.
// The notice itself supplies the dates and names.
const bootstrap = {
  jp: { 765: { standard: 25 }, 4165: { standard: 14, kernel: 14 } },
  kr: { 1184143: { kernel: 26 }, 1247954: { standard: 14 }, 1248889: { kernel: 14 } },
};
const sourceOf = (region, id) => region === 'jp' ? `https://www.arknights.jp/news/${id}` : cafeSource(id);
const validId = id => Number.isSafeInteger(id) && id > 0;
const clean = line => line.normalize('NFKC').replace(/[\u200b\ufeff]/g, '').trim();

// Both local clocks are UTC+9. A KR month/day without a year must resolve
// unambiguously near the article date, including across a December rollover.
function localDay(region, text, published) {
  const match = region === 'jp'
    ? /^(\d{4})年(\d{1,2})月(\d{1,2})日(?:\(([日月火水木金土])\))?0?4:00$/.exec(text)
    : /^(?:(\d{4})년)?(\d{1,2})월(\d{1,2})일(?:\(([일월화수목금토])\))?0?4:00$/.exec(text);
  if (!match) throw Error('unsupported transfer date or time');
  const [, year, month, day, weekday] = match;
  const near = new Date(published + 9 * 3600000).getUTCFullYear();
  const candidates = (year ? [+year] : [near - 1, near, near + 1]).filter(y => {
    const d = new Date(Date.UTC(y, month - 1, +day));
    return d.getUTCMonth() === month - 1 && d.getUTCDate() === +day
      && (year || Math.abs(d.getTime() - 5 * 3600000 - published) <= 180 * DAY)
      && (!weekday || (region === 'jp' ? '日月火水木金土' : '일월화수목금토')[d.getUTCDay()] === weekday);
  });
  if (candidates.length !== 1) throw Error('invalid transfer day or weekday');
  return [candidates[0], month.padStart(2, '0'), day.padStart(2, '0')].join('/');
}

// Only the contiguous tier list following a dated sentence belongs to it.
// Never borrow the banner's rate-ups or a Locating selector from elsewhere.
function roster(region, lines, index) {
  const operators = [], seen = new Set();
  while (index < lines.length) {
    const header = region === 'jp'
      ? /^▼(?:排出不可能|対象|追加|排出可能)★([456])オペレーター$/.exec(lines[index].replaceAll(' ', ''))
      : /^\[([456])★\s*오퍼레이터\]$/.exec(lines[index]);
    const inline = region === 'kr' && /^([456])★\s*:\s*(.*)$/.exec(lines[index]);
    if (!header && !inline) {
      if (/^(?:▼[^★]{0,8}★|\[?\d★)/.test(lines[index])) throw Error('unreadable transfer tier');
      break;
    }
    const rarity = Number((header || inline)[1]);
    if (seen.has(rarity)) throw Error('duplicate transfer tier');
    seen.add(rarity);
    const list = header ? lines[++index] : inline[2];
    for (const raw of (list ?? '').split(/[、,/]/)) {
      const name = raw.trim();
      if (!name || /[★▼。]/.test(name) || operators.some(op => op.name === name)) throw Error('missing or duplicate transfer name');
      operators.push({ name, rarity });
    }
    index++;
  }
  if (!operators.length) throw Error('missing transfer roster');
  return { operators, index };
}

function japanese(lines, add) {
  const compact = lines.map(line => line.replaceAll(' ', ''));
  const linked = new Set();
  for (const [i, line] of compact.entries()) {
    const exit = /^(?:また、)?(.+?)以降に新しく開催される【スタンダードスカウト】(?:および【リミテッドスカウト】)?から下記オペレーターが排出されなくなります。?$/.exec(line);
    if (exit) {
      // JP 765 says "in future" with no Kernel date. It only dates the departure.
      const future = /^また、今後開催される【中堅スカウト】の排出可能なオペレーターに下記オペレーターが追加されます。?$/.test(compact[i + 1]);
      const { operators, index } = roster('jp', lines, i + (future ? 2 : 1));
      add('standard', exit[1], operators);
      const entry = /^上記の?オペレーターは、(.+?)より開催される【中堅スカウト】に追加されます。?$/.exec(compact[index]);
      if (entry) {
        add('kernel', entry[1], operators);
        linked.add(index);
      }
      continue;
    }
    const entry = /^(?:また、)?(.+?)より開催される【中堅スカウト】に下記オペレーターが追加されます。?$/.exec(line);
    if (entry) add('kernel', entry[1], roster('jp', lines, i + 1).operators);
    else if (!linked.has(i) && /(?:上記|下記).*オペレーター.*中堅スカウト】に追加されます|スタンダードスカウト】.*下記オペレーター.*排出されなくなります/.test(line)) {
      throw Error('unreadable JP roster adjustment');
    }
  }
}

function korean(lines, add) {
  for (const [i, raw] of lines.entries()) {
    const line = raw.replaceAll(' ', '');
    const exit = /^(?:또한,)?(.+?)부터,?아래에기재된오퍼레이터는\[일반헤드헌팅\](?:및\[한정헤드헌팅\])?목록에서제외(?:되오니,|됩니다\.)/.exec(line);
    const entry = /^(?:또한,)?(.+?)부터,?아래에기재된오퍼레이터가\[커널헤드헌팅\]목록에(?:서)?추가(?:되오니,|됩니다\.)/.exec(line);
    const exclusive = /^(.+?)부터,?아래의오퍼레이터는\[커널헤드헌팅\]에서만등장하게됩니다\.?$/.exec(line);
    if (!exit && !entry && !exclusive) {
      if (/오퍼레이터.*헤드헌팅\].*목록에서?(?:추가|제외)(?:되오니|됩니다)|오퍼레이터.*커널헤드헌팅\]에서만등장하게됩니다/.test(line)) {
        throw Error('unreadable KR roster adjustment');
      }
      continue;
    }
    const label = lines[i + 1]?.replaceAll(' ', '');
    const skip = exit ? label === '[제외오퍼레이터]' : label === '커널헤드헌팅목록추가오퍼레이터:';
    add(exit ? 'standard' : 'kernel', (exit || entry || exclusive)[1], roster('kr', lines, i + (skip ? 2 : 1)).operators);
  }
}

export function parseRegionalKernelNotice({ region, source, publishTime, lines }) {
  const moves = [];
  const add = (type, text, operators) => {
    if (type === 'standard' && operators.some(op => op.rarity === 4)) throw Error('unexpected 4-star Standard removal');
    moves.push({ banner: { type }, day: localDay(region, text, publishTime), operators, source });
  };
  try {
    (region === 'jp' ? japanese : korean)(lines.map(clean).filter(Boolean), add);
    return { moves, problems: [] };
  } catch (error) {
    return { moves: [], problems: [source + ': ' + error.message] };
  }
}

async function discover(region, now, read) {
  const posts = new Map(), since = now - LOOKBACK;
  // JP includes full HTML in the list. Even a story announcement can
  // contain a dated adjustment with no clue in the headline.
  if (region === 'jp') {
    for (let page = 1; page <= 4; page++) {
      const response = await read(`${JP}/list?index=${page}&size=100&type=latest`);
      const rows = response.data?.rows;
      if (response.code !== 0 || !Array.isArray(rows) || !rows.length) throw Error('invalid JP news list');
      for (const row of rows) {
        if (!validId(row.id) || !Number.isFinite(row.publishTime)) throw Error('invalid JP news row');
        if (row.publishTime >= since && row.publishTime <= now) posts.set(row.id, row.content ? row : null);
      }
      if (rows.length < 100 || page * 100 >= response.data.count || rows.at(-1).publishTime < since) break;
    }
  } else {
    // The Korean event and announcement boards carry many unrelated
    // articles. Include Standard, Kernel, Locating and roster changes.
    for (const menu of [3, 2]) {
      for (let page = 1; page <= 8; page++) {
        const response = await read(`${KR}/menus/${menu}/articles?page=${page}&pageSize=30`);
        const rows = response.result?.articleList;
        if (!Array.isArray(rows) || !rows.length) throw Error('invalid KR official board');
        for (const { item } of rows) {
          if (item?.menuId !== menu || !validId(item.articleId) || !Number.isFinite(item.writeDateTimestamp)) throw Error('invalid KR official article');
          if (item.writeDateTimestamp >= since && item.writeDateTimestamp <= now
            && /커널|일반\s*헤드헌팅|(?:헤드헌팅|오퍼레이터).{0,15}(?:조정|제외|범위|변경)/.test(item.subject)) posts.set(item.articleId, null);
        }
        if (rows.length < 30 || rows.at(-1).item.writeDateTimestamp < since) break;
      }
    }
  }
  return posts;
}

async function article(region, id, read) {
  if (region === 'jp') {
    const { code, data } = await read(`${JP}/detail?id=${id}`);
    if (code !== 0 || data?.id !== id) throw Error('invalid JP article ' + id);
    return data;
  }
  const { result } = await read(cafeApi(id));
  const post = result?.article;
  if (result?.cafeId !== 29703924 || post?.id !== id || !officialMenu(post.menu?.id)) throw Error('invalid KR article ' + id);
  return { content: post.contentHtml, publishTime: post.writeDate };
}

export async function readRegionalKernelNotices({ region, now = new Date(), previous, fetcher = fetch }) {
  if (!['jp', 'kr'].includes(region)) throw Error('unsupported Kernel notice region');
  const read = async url => {
    const response = await fetcher(url, { signal: AbortSignal.timeout(20000), redirect: 'error',
      headers: { 'user-agent': 'Arkpedia-refresh/1.0 (+https://arkpedia.net)', accept: 'application/json' } });
    if (!response.ok) throw Error(`HTTP ${response.status} ${url}`);
    return response.json();
  };
  const moves = [], problems = [], checkedSources = [];
  try {
    const posts = await discover(region, now.getTime(), read);
    const required = new Set(previous?.through ? [] : Object.keys(bootstrap[region]).map(Number));
    for (const record of Object.values(previous?.records ?? {})) {
      for (const boundary of [record.standard, record.kernel]) {
        if (!boundary?.source || boundary.pool) continue;
        const id = Number(boundary.source.split('/').pop());
        if (validId(id) && sourceOf(region, id) === boundary.source) required.add(id);
      }
    }
    for (const id of required) if (!posts.has(id)) posts.set(id, null);
    for (const [id, cached] of posts) {
      const post = cached ?? await article(region, id, read);
      const source = sourceOf(region, id);
      if (typeof post.content !== 'string' || !Number.isFinite(post.publishTime)) throw Error('invalid notice ' + source);
      if (post.publishTime > now.getTime()) {
        if (required.has(id)) problems.push(source + ': unexpected future publication');
        continue;
      }
      const parsed = parseRegionalKernelNotice({ region, source, publishTime: post.publishTime, lines: newsLines(post.content) });
      checkedSources.push(source);
      moves.push(...parsed.moves);
      problems.push(...parsed.problems);
      if (required.has(id) && !parsed.moves.length && !parsed.problems.length) problems.push(source + ': expected transfer missing');
      for (const [type, count] of Object.entries(bootstrap[region][id] ?? {})) {
        if (parsed.moves.filter(m => m.banner.type === type).flatMap(m => m.operators).length !== count) {
          problems.push(source + ': incomplete reviewed ' + type + ' roster');
        }
      }
    }
  } catch (error) {
    return { moves: [], problems: [region + ' announcement feed: ' + error.message], unavailable: true };
  }
  return { moves, problems, checkedSources, unavailable: false };
}
