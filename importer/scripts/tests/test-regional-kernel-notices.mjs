import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseRegionalKernelNotice, readRegionalKernelNotices } from '../sync/regional-kernel-notices.mjs';
import { cafeApi, cafeSource } from '../sync/official-cafe.mjs';

// Relevant lines only, from the official JP article and KR café IDs.
// Keep the two KR posts separate. The Kernel Locating rate-ups preceding
// 1248889's adjustment are a different list.
const fixtures = JSON.parse(fs.readFileSync(new URL('./fixtures/regional-kernel-notices.json', import.meta.url)));
const jp = id => 'https://www.arknights.jp/news/' + id;
const parse = (region, id, fields = {}) => parseRegionalKernelNotice({
  region, source: region === 'jp' ? jp(id) : cafeSource(id), ...fixtures[id], ...fields,
});
const brief = result => result.moves.map(m => [m.source, m.banner.type, m.day, m.operators.length]);
const html = id => fixtures[id].lines.map(line => '<p>' + line + '</p>').join('<p>\u200b</p>');
const previous = { through: 'prior' };
const now = new Date('2026-12-30T00:00:00Z');

test('Japan separates departure and entry, including an undated future Kernel promise', () => {
  const post = parse('jp', 4165);
  assert.deepEqual(brief(post), [
    [jp(4165), 'standard', '2026/10/09', 14],
    [jp(4165), 'kernel', '2026/10/20', 14],
  ]);
  assert.equal(post.moves[1].operators.filter(op => op.rarity === 6).length, 7);
  assert.deepEqual(post.moves[1].operators.at(-1), { name: '承曦グレイ', rarity: 5 });
  assert.deepEqual(brief(parse('jp', 765)), [[jp(765), 'standard', '2024/11/22', 25]]);
});

test('Korea independently dates the two lists and only grants Verdant Kernel eligibility', () => {
  const depart = parse('kr', 1247954), enter = parse('kr', 1248889, {
    lines: ['커널 로케이팅 오퍼레이터 범위:', '6★: 켈시 / 위디', ...fixtures[1248889].lines],
  });
  assert.deepEqual(brief(depart), [[cafeSource(1247954), 'standard', '2026/10/09', 14]]);
  assert.deepEqual(brief(enter), [[cafeSource(1248889), 'kernel', '2026/10/20', 14]]);
  assert.deepEqual(enter.moves[0].operators, depart.moves[0].operators);
  const old = parse('kr', 1184143);
  assert.deepEqual(brief(old), [[cafeSource(1184143), 'kernel', '2024/12/17', 26]]);
  assert.deepEqual(old.moves[0].operators.at(-1), { name: '버던트', rarity: 4 });
});

test('rate-ups, selector choices, exclusions and generic updates do not confer membership', () => {
  for (const [region, lines] of [
    ['jp', ['・中堅スカウトの更新', '【中堅スカウト】には追加されません。', '▼対象★6オペレーター', 'リー']],
    ['kr', ['커널 로케이팅 오퍼레이터 범위:', '6★: 켈시 / 위디', '6★/팔라스/가드']],
    ['kr', ['10월 20일(화) 04:00부터 아래에 기재된 오퍼레이터가 [커널 헤드헌팅] 목록에 추가되지 않습니다.', '6★: 리']],
  ]) assert.deepEqual(parse(region, 0, { lines }), { moves: [], problems: [] });
});

test('invalid days, non-reset times and broken rosters do not publish partial statements', () => {
  for (const [old, replacement] of [['10月20日', '2月30日'], ['4:00', '16:00'], ['リー、', 'リー、リー、'], ['▼排出不可能★5', '▼排出不可能★3']]) {
    const result = parse('jp', 4165, { lines: fixtures[4165].lines.map(line => line.replace(old, replacement)) });
    assert.equal(result.moves.length, 0);
    assert.match(result.problems[0], /news\/4165/);
  }
  const lines = fixtures[1248889].lines.map(l => l.replace('10월 20일(화)', '1월 5일(화)'));
  assert.equal(parse('kr', 1248889, { lines, publishTime: +now }).moves[0].day, '2027/01/05');
});

test('JP scans even story bodies, refreshes the same IDs and retries an older pending source', async () => {
  const calls = [];
  const fetcher = async url => {
    calls.push(url);
    const id = Number(new URL(url).searchParams.get('id'));
    if (id) return Response.json({ code: 0, data: { id, publishTime: fixtures[id].publishTime, content: html(id) } });
    return Response.json({ code: 0, data: { rows: [
      { id: 4165, title: 'オムニバスストーリー「十字路」', publishTime: fixtures[4165].publishTime, content: html(4165) },
    ] } });
  };
  const early = await readRegionalKernelNotices({ region: 'jp', now: new Date('2026-10-20'), previous, fetcher });
  assert.equal(early.moves.length, 2);
  assert.equal(calls.length, 1);
  const initial = await readRegionalKernelNotices({ region: 'jp', now, fetcher });
  assert.equal(initial.moves.length, 3);
  const pending = { ...previous, records: { one: { kernel: { source: jp(4165) } }, two: { standard: { source: 'https://example.org/1' } } } };
  const late = await readRegionalKernelNotices({ region: 'jp', now, previous: pending, fetcher });
  assert.deepEqual(late.moves, early.moves);
  assert.ok(calls.every(url => url.startsWith('https://www.arknights.jp/api/resource/news/')));
});

test('KR scans both official menus and later pages, validating each article identity', async () => {
  let wrong = false;
  const fetcher = async (url, options) => {
    assert.match(options.headers['user-agent'], /Arkpedia/);
    const id = Number(url.split('/').pop());
    if (id) {
      assert.equal(url, cafeApi(id));
      return Response.json({ result: { cafeId: 29703924, article: { id: wrong ? 1 : id,
        menu: { id: 3 }, writeDate: fixtures[id].publishTime, contentHtml: html(id) } } });
    }
    const menuId = Number(url.match(/menus\/(\d+)/)[1]);
    const item = (articleId, subject) => ({ item: { articleId, subject, menuId, writeDateTimestamp: +now } });
    const first = new URL(url).searchParams.get('page') === '1';
    const articleList = menuId === 2 ? [item(101, '안내')]
      : first ? Array.from({ length: 30 }, (_, i) => item(200 + i, '공식 만화'))
        : [1247954, 1248889].map(n => item(n, fixtures[n].subject));
    return Response.json({ result: { articleList } });
  };
  const read = previous => readRegionalKernelNotices({ region: 'kr', now, previous, fetcher });
  assert.equal((await read()).moves.length, 3);
  assert.equal((await read(previous)).moves.length, 2);
  wrong = true;
  const failure = await read();
  assert.equal(failure.unavailable, true);
  assert.deepEqual(failure.moves, []);
});

test('an outage cannot appear as a successful empty regional baseline', async () => {
  const result = await readRegionalKernelNotices({ region: 'jp', now, fetcher: async () => new Response('', { status: 503 }) });
  assert.equal(result.unavailable, true);
  assert.deepEqual(result.moves, []);
  assert.match(result.problems[0], /503/);
});

test('truncated seed and revised official formats are held, confirmed notices can age out', async () => {
  const calls = [];
  const fetcher = async url => {
    calls.push(url);
    const id = Number(new URL(url).searchParams.get('id'));
    if (!id) return Response.json({ code: 0, data: { rows: [{ id: 100, content: '<p>更新</p>', publishTime: +now }] } });
    return Response.json({ code: 0, data: { id, publishTime: fixtures[id].publishTime,
      content: html(id).replace('リー、ゴールデングロー', 'リー') } });
  };
  const initial = await readRegionalKernelNotices({ region: 'jp', now, fetcher });
  assert.equal(initial.unavailable, false);
  assert.match(initial.problems[0], /4165: incomplete reviewed/);
  assert.ok(initial.checkedSources.includes(jp(4165)));
  calls.length = 0;
  const prior = { ...previous, records: { one: { kernel: { source: jp(4165), pool: 'confirmed' } } } };
  const later = await readRegionalKernelNotices({ region: 'jp', now, previous: prior, fetcher });
  assert.equal(calls.length, 1);
  assert.deepEqual(later.checkedSources, [jp(100)]);
  assert.deepEqual(later.problems, []);
  const lines = fixtures[1247954].lines.map(line => line.replace('아래에 기재된', '다음'));
  assert.match(parse('kr', 1247954, { lines }).problems[0], /unreadable KR/);
});
