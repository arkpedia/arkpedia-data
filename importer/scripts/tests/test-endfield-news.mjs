import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { FILE, syncEndfieldNews } from '../sync/sync-endfield-news.mjs';

const cover = 'https://web-static.hg-cdn.com/upload/image/20261123/sample.PNG';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkpedia-endfield-news-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, FILE);
  fs.mkdirSync(path.dirname(file));
  const rows = Array.from({ length: 21 }, (_, index) => ({
    cid: String(740 + index).padStart(4, '0'), tab: ['notices', 'news', 'events'][index % 3],
    sticky: index === 0, title: 'Update ' + index, displayTime: Date.UTC(2026, 10, 25) / 1000 + index - 1,
    cover: index === 0 ? '' : cover, brief: 'Article text must stay out of the archive',
  }));
  const run = (alter = () => {}, dryRun = false) => syncEndfieldNews({
    root, dryRun,
    fetcher: async (url, options) => {
      const page = Number(new URL(url).searchParams.get('page'));
      assert.equal(url, 'https://web-news.gryphline.com/api/bulletin?lang=en-us&code=arknights_endfield_official&page=' + page + '&pageSize=20');
      assert.equal(options.redirect, 'error');
      const payload = { code: 0, data: {
        current: page, pageSize: 20, total: rows.length, list: structuredClone(rows.slice((page - 1) * 20, page * 20)),
      } };
      return (page === 2 && alter(payload)) || Response.json(payload);
    },
  });
  return { file, rows, run, saved: () => fs.readFileSync(file, 'utf8') };
}

test('English news preserves leading zeroes and missing art, and sorts by seconds before projecting to UTC days', async t => {
  const { file, run, saved } = fixture(t);
  const dry = await run(undefined, true);
  assert.equal(fs.existsSync(file), false);
  const { posts } = await run();
  assert.deepEqual(dry, { posts });
  assert.deepEqual(JSON.parse(saved()), { posts });
  assert.equal(posts.length, 21);
  assert.deepEqual(posts[0], {
    id: '0760', title: 'Update 20', category: 'events', date: '2026-11-25',
    cover, url: 'https://endfield.gryphline.com/en-us/news/0760', sticky: false,
  });
  assert.deepEqual(posts.at(-1), {
    id: '0740', title: 'Update 0', category: 'notices', date: '2026-11-24',
    cover: '', url: 'https://endfield.gryphline.com/en-us/news/0740', sticky: true,
  });
});

test('an incomplete, duplicate or invalid second page cannot replace a good archive, and a retry can', async t => {
  const { run, rows, saved } = fixture(t);
  await run();
  const previous = saved();
  rows[0].title = 'Corrected title';
  for (const alter of [
    () => new Response('', { status: 503 }),
    () => new Response('{'),
    payload => { payload.code = 1; },
    ({ data }) => { data.current = 1; },
    ({ data }) => { data.total++; },
    ({ data }) => { data.pageSize = 1; },
    ({ data }) => { data.list = []; },
    ...[
      { cid: '0740' }, { cid: 760 }, { cid: '../760' }, { cid: '9999' },
      { tab: 'other' }, { title: ' ' }, { sticky: 1 }, { displayTime: 1_796_958_540_000 },
      { cover: null }, { cover: cover.replace('.com/', '.com.example.org/') },
      { cover: cover.replace('https:', 'http:') }, { cover: cover.replace('sample.PNG', '../sample.PNG') },
    ].map(patch => ({ data }) => { Object.assign(data.list[0], patch); }),
  ]) {
    await assert.rejects(run(alter));
    assert.equal(saved(), previous);
  }
  rows.pop();
  await assert.rejects(run(), /Missing previous Endfield bulletin 0760/);
  assert.equal(saved(), previous);
  rows.push({ ...rows[1], cid: '0760' });
  await run();
  assert.equal(JSON.parse(saved()).posts.at(-1).title, 'Corrected title');
  const recovered = saved();
  await run();
  assert.equal(saved(), recovered);
});

test('an empty bulletin feed cannot create a new snapshot', async t => {
  const { file, run, rows } = fixture(t);
  rows.length = 0;
  await assert.rejects(run(), /Incomplete or inconsistent/);
  assert.equal(fs.existsSync(file), false);
});
