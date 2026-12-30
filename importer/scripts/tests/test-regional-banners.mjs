import test from 'node:test';
import assert from 'node:assert/strict';
import { stageSelection } from '../content/run-stage.mjs';
import { applyRegionalBanners, checkRegionalBanners, localBannerId, standardAdmissions } from '../sync/regional-banners.mjs';
import { reconcileRegionalBanners, regionalNotices } from '../sync/sync-regional-schedules.mjs';
import { archiveUrls, parseRegionalArchive } from '../sync/regional-banner-archive.mjs';

const names = ['六甲', '六乙', '五甲', '五乙', '五丙', '六丙', '六丁', '六戊', '六己', '五丁', '五戊', '五己'];
const rarity = i => names[i].startsWith('六') ? 6 : 5;
const operators = names.map((_, i) => ({ name: 'Operator ' + i, internalName: 'char_' + i, rarity: rarity(i) }));
const characters = Object.fromEntries(operators.map(({ internalName, rarity }, i) => [internalName, { name: names[i], rarity: 'TIER_' + rarity }]));
const ids = (...indices) => indices.map(i => 'char_' + i);
const rotation = { six_stars: ids(1, 0), five_stars: ids(2, 3, 4), four_stars: [], rate_up_six_stars: [] };
const openTime = Date.parse('2026-12-18T04:00:00+09:00') / 1000;
const endTime = openTime + 14 * 86400 - 1;
const now = openTime * 1000;
const iso = seconds => new Date(seconds * 1000).toISOString();
const post = 'https://www.arknights.jp/news/123';
const kr = 'https://cafe.naver.com/f-e/cafes/29703924/articles/456';

function fixture(server = 'jp', type = 'standard', rule = 'DOUBLE') {
  const source = 'https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/' + 'a'.repeat(40) + '/' + server + '/gamedata/excel/gacha_table.json';
  const prefix = rule === 'NORMAL' || rule === 'GACHAWITHSPECIFIED6' ? 'NORM' : rule;
  const poolId = prefix + '_' + server.toUpperCase() + '_99_0_1';
  const title = type === 'joint' ? '連合作戦' : '現地';
  const pool = { gachaPoolId: poolId, gachaRuleType: rule, gachaPoolName: title, openTime, endTime };
  const banner = { name: 'Test', pull_type: type, globalPoolId: prefix + '_EN_99_0_1', six_stars: ['Global'], global_date: '2021/01/01–2021/01/10' };
  const window = { poolId, localName: title, startAt: iso(openTime), endAt: iso(endTime + 1), timingSource: source, status: 'datamined' };
  const windows = { Test: window };
  const schedule = { bannerVersion: 1, banners: windows, sources: { gacha: source } };
  const issues = [], gachaTable = { gachaPoolClient: [pool] };
  const inputs = { server, windows, banners: [banner], operators, characters: structuredClone(characters), gachaTable, source, now,
    candidates: new Map(), onProblem: issue => issues.push(issue) };
  const apply = candidate => {
    inputs.candidates.clear();
    if (candidate) inputs.candidates.set(poolId, candidate);
    applyRegionalBanners(inputs);
    return window.lineup;
  };
  const verify = () => checkRegionalBanners({ ...inputs, schedule, client: { gachaTable, characters: inputs.characters } });
  return { inputs, schedule, window, pool, issues, apply, verify, banner };
}

test('every selected banner refresh includes the pinned clients, boards, schedules and Kernel evidence', () => {
  for (const stage of ['catalogue', 'official-news', 'announced-windows', 'official-bulletins', 'regional-schedules', 'kernel-pool', 'recurring-banners']) {
    const selection = stageSelection(process.cwd(), stage);
    for (const need of ['pin-upstream', 'upstream-en', 'official-bulletins', 'regional-schedules', 'kernel-pool']) assert.ok(selection.has(need));
  }
  assert.equal(stageSelection(process.cwd(), 'lyrics').has('regional-schedules'), false);
});

test('legacy regional pool numbers resolve independently, including the 2023 client numbering shift', () => {
  for (const server of ['jp', 'kr']) {
    const entries = [['Standard Pool #01 (Global)', '0_1_1'], ['[Festival] Earthborn Metals', '6_0_6'],
      ['Standard Pool #85 (Global)', '20_1_3'], ['[Limited-Time] Never Vowed', '20_2_1'], ['Standard Pool #86 (Global)', '20_2_2']];
    for (const [name, suffix] of entries) assert.equal(localBannerId(server, { name }), 'NORM_' + server.toUpperCase() + '_' + suffix);
  }
  assert.equal(localBannerId('en', { name: '[Limited-Time] Never Vowed', globalPoolId: 'NORM_EN_20_2_2' }), 'NORM_EN_20_2_2');
});

test('wrong region, incomplete, duplicate, foreign timing and ambiguous evidence cannot become a roster', () => {
  const f = fixture();
  for (const candidate of [undefined, { ...rotation, source: kr }, { ...rotation, source: post, five_stars: ids(2, 3) },
    { ...rotation, source: post, five_stars: ids(2, 2, 4) }, { ...rotation, source: post, five_stars: ids(2, 3, 5) },
    { ...rotation, source: post, problem: 'conflict' }, { ...rotation, source: post, startAt: iso(openTime), endAt: iso(endTime) }]) {
    assert.equal(f.apply(candidate), null);
  }
  assert.equal(f.issues.length, 7);
  assert.deepEqual(f.apply({ ...rotation, source: post }).six_stars, ['Operator 1', 'Operator 0']);
  assert.deepEqual(f.verify(), []);
  f.inputs.previous = structuredClone(f.inputs.windows);
  assert.equal(f.apply().source, post);
  f.inputs.checked = new Set([post]);
  assert.equal(f.apply(), null);
  f.inputs.characters.char_0.rarity = 'TIER_5';
  assert.equal(f.apply({ ...rotation, source: post }), null);
});

test('a pinned selection uses all candidate IDs and the gate catches same-tier and day substitutions', () => {
  const f = fixture('kr', 'orienteering', 'SPECIAL');
  f.pool.dynMeta = { rarityPickCharDict: { TIER_6: ids(5, 6, 7, 8, 0, 1), TIER_5: ids(2, 3, 4, 9, 10, 11) } };
  const lineup = f.apply();
  assert.equal(lineup.six_stars.length, 6);
  assert.equal(lineup.five_stars.length, 6);
  assert.equal(lineup.lineupSource, 'client');
  assert.deepEqual(f.verify(), []);
  f.pool.dynMeta.rarityPickCharDict.TIER_5.pop();
  assert.match(f.verify().join(), /differs from client/);
  f.window.poolId = 'SPECIAL_JP_99_0_1';
  f.window.timingSource = post;
  assert.match(f.verify().join(), /wrong regional pool/);
  assert.match(f.verify().join(), /invalid regional timing/);
  assert.throws(f.apply, /wrong regional banner/);
});

test('limited returning operators, regional daily pulls, LINKAGE and Joint Operation are separate', () => {
  const f = fixture('jp', 'limited', 'LIMITED');
  f.pool.limitParam = { limitedCharId: 'char_1' };
  f.inputs.gachaTable.freeGacha = [{ poolId: f.window.poolId, openTime, endTime, freeCount: 1 }];
  f.inputs.gachaTable.limitTenGachaItem = [{ endTime }];
  const candidate = { ...rotation, source: post, five_stars: ids(2), rate_up_six_stars: ids(5, 6, 7) };
  assert.deepEqual(f.apply(candidate).rate_up_six_stars, ['Operator 5', 'Operator 6', 'Operator 7']);
  assert.deepEqual([f.window.freeDaily, f.window.freeTicket], [14, 10]);
  assert.deepEqual(f.verify(), []);
  f.pool.limitParam.limitedCharId = 'char_8';
  assert.equal(f.apply(candidate), null);
  const linkage = fixture('kr', 'limited', 'LINKAGE');
  linkage.pool.linkageParam = { guaranteeTarget6Char: 'char_0' };
  linkage.pool.linkageRuleId = 'LINKAGE_R6_01';
  assert.equal(linkage.apply({ ...rotation, source: kr, six_stars: ids(0), five_stars: ids(2) }), null);
  assert.equal(linkage.apply({ ...rotation, source: kr, six_stars: ids(0), five_stars: ids(2, 3) }).six_stars.length, 1);
  assert.equal(linkage.window.freeDaily, undefined);
  const joint = fixture('jp', 'joint', 'NORMAL');
  assert.equal(joint.apply({ ...rotation, source: post }), null);
  assert.equal(joint.apply({ ...rotation, source: post, six_stars: ids(0, 1, 5, 6), five_stars: ids(2, 3, 4, 9, 10, 11) }).five_stars.length, 6);
});

test('missing catalogue identities are reported, excluding the account-only RETURN pool', () => {
  const f = fixture();
  f.inputs.gachaTable.gachaPoolClient.push({ ...f.pool, gachaPoolId: 'RETURN_JP_91_0_1', gachaRuleType: 11 },
    { ...f.pool, gachaPoolId: 'DOUBLE_JP_99_0_2' });
  f.apply({ ...rotation, source: post });
  assert.deepEqual(f.issues.map(i => i.key), ['jp:unmapped:DOUBLE_JP_99_0_2']);
});

test('the scheduled importer reads image-only Standard transcriptions by both local days, never as an announcement', async () => {
  for (const server of ['jp', 'kr']) {
    const f = fixture(server);
    const html = server === 'jp'
      ? '<h3 id="year">2026年</h3><strong>常設スカウト</strong><table><tr><td>12/18</td><td>01/01</td><td></td><td>六甲</td><td>六乙</td><td>五甲</td><td>五乙</td><td>五丙</td></tr></table>'
      : '<h4>한국 서버 일반 헤드헌팅 기록</h4><table><tr><td>2026년 12월 18일<br>2027년 1월 1일</td><td>로테이션 100</td><td>六甲,六乙</td><td>五甲,五乙,五丙</td></tr></table>';
    const fetcher = async url => { assert.equal(url, archiveUrls[server]); return new Response(html); };
    await reconcileRegionalBanners({ ...f.inputs, next: f.schedule, notices: [], tables: { gacha: f.inputs.gachaTable, character: characters }, fetcher });
    assert.equal(f.window.status, 'datamined');
    assert.equal(f.window.lineup.lineupSource, 'archive');
    assert.deepEqual(f.verify(), []);
    assert.deepEqual(parseRegionalArchive({ ...f.inputs, html: html.replace('2026', '2025') }), {});
  }
});

test('only an affirmative dated regional Standard admission can precede the debut close', () => {
  const f = fixture('jp', 'featured', 'SINGLE');
  f.apply({ ...rotation, source: post, six_stars: ids(0), five_stars: ids(2, 3) });
  const lines = ['イベントスカウト「現地」で新オペレーター「★6 六甲」、「★5 五甲」がスカウト可能です。',
    '※ 上記オペレーターは、2026年12月24日(木)4:00以降に新しく開催される全てのスカウトに追加されます。'];
  const check = url => standardAdmissions({ ...f.inputs, notices: [{ url, lines }] });
  assert.deepEqual(check(post).standardAdditions, { 'Operator 0': '2026-12-24T04:00:00+09:00', 'Operator 2': '2026-12-24T04:00:00+09:00' });
  assert.equal(check(kr), undefined);
  lines.pop();
  assert.equal(check(post), undefined);
});

test('a later archive fills #183 only for the region and dates it actually lists', async () => {
  const snapshot = {};
  for (const server of ['jp', 'kr']) {
    const f = fixture(server);
    const name = f.banner.name = 'Standard Pool #183 (Global)';
    f.banner.globalPoolId = 'DOUBLE_EN_43_0_4';
    f.window.poolId = f.pool.gachaPoolId = localBannerId(server, f.banner);
    f.pool.openTime += 14 * 86400;
    f.pool.endTime += 14 * 86400;
    f.window.startAt = iso(f.pool.openTime);
    f.window.endAt = iso(f.pool.endTime + 1);
    f.inputs.windows = f.schedule.banners = { [name]: f.window };
    const run = async html => {
      await reconcileRegionalBanners({ ...f.inputs, next: f.schedule, notices: [], tables: { gacha: f.inputs.gachaTable, character: characters },
        fetcher: async () => new Response(html) });
      assert.deepEqual(f.verify(), []);
    };
    await run('');
    assert.equal(f.window.lineup, null);
    const jp = '<h3>2027年</h3><strong>常設スカウト</strong><table><tr><td>01/01</td><td>01/15</td><td></td><td>六甲</td><td>六乙</td><td>五甲</td><td>五乙</td><td>五丙</td></tr></table>';
    await run(jp);
    if (server === 'kr') {
      assert.equal(f.window.lineup, null);
      await run('<h4>한국 서버 일반 헤드헌팅 기록</h4><table><tr><td>2027년 1월 1일<br>2027년 1월 15일</td><td>로테이션 182</td><td>六丙,六丁</td><td>五甲,五乙,五丙</td></tr></table>');
    }
    snapshot[server] = f.window.lineup.six_stars;
  }
  assert.deepEqual(snapshot, { jp: ['Operator 0', 'Operator 1'], kr: ['Operator 5', 'Operator 6'] });
});

test('Korean menu 2 admits a dated banner post, excluding unrelated news and mismatched article menus', async () => {
  const item = (articleId, subject) => ({ item: { articleId, subject, writeDateTimestamp: now, menuId: 2 } });
  const called = [], issues = [];
  const posts = await regionalNotices('kr', async url => {
    if (url.includes('apis.naver.com')) return Response.json({ result: { articleList: [
      item(1, '헤드헌팅'), item(2, '공지사항'), item(3, '헤드 헌팅'),
    ] } });
    const id = Number(url.split('/').pop());
    called.push(id);
    return Response.json({ result: { article: { id, menu: { id: id === 1 ? 2 : 3 }, contentHtml: '<p>헤드헌팅</p>' } } });
  }, now, [], error => issues.push(error.message));
  assert.deepEqual(called, [1, 3]);
  assert.deepEqual(issues, ['Invalid KR notice']);
  assert.deepEqual(posts.map(post => post.url), ['https://cafe.naver.com/f-e/cafes/29703924/articles/1']);
});
