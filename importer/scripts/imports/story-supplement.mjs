/**
 * Freeze the one missing English chapter for the existing immutable Story
 * package. Run manually after the app's full build-story-reader compile.
 * The normal reader import and publication do not run this step.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const chapter = 'sandbox_2';
const parts = ['entry', 'ending_1', 'ending_2', 'ending_3', 'ending_4', 'xb2smy', 'xb2amy'];
const packageRevision = 'cd758bf6e2f24b61805c019f63c70f64c2940dc2';
const digest = value => createHash('sha256').update(value).digest('hex');
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function build(directory) {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const native = path.join(root, 'data/story-reader/sandbox_2.json');
  const source = read(native);
  const index = read(path.join(root, 'data/story-reader/index.json'));
  const compiled = name => read(path.join(directory, name + '.json'));
  const stats = compiled(chapter);
  const people = compiled('people');
  const { revision, artRevision } = stats;
  assert.equal(revision, '40b8daff438a09f3b560b807a8b1c69f16545fda');
  assert.equal(artRevision, index.artRevision);
  assert.ok(index.ids.includes(chapter));
  assert.equal(source.sections.length, parts.length);
  assert.equal(stats.sections.length, parts.length);
  assert.deepEqual(compiled('main_17').next, { chapter, part: 0 });
  const files = { 'sandbox_2.json': stats };
  for (const [i, suffix] of parts.entries()) {
    const section = stats.sections[i];
    assert.equal(section.index, i);
    assert.equal(section.path, 'obt/sandboxperm/sandbox_2/sandbox_2_' + suffix);
    assert.equal(section.path, source.sections[i].path);
    assert.equal(section.title, source.sections[i].title);
    const rows = compiled(chapter + '/' + i);
    assert.ok(Array.isArray(rows) && rows.length);
    for (const { id, lines, firstLine } of section.cast) {
      assert.equal(rows.filter(row => row.person === id).length, lines);
      assert.equal(rows.find((row, j) => (row.rowId ?? j) === firstLine)?.person, id);
    }
    files[chapter + '/' + i + '.json'] = rows;
  }
  // An insertion offset refers to the original journey order. Keep the two
  // original totals alongside it so a different cast fails closed.
  const visits = {};
  for (const member of stats.cast) {
    const id = stats.redirects?.[member.id] ?? member.id;
    const list = people.journeys[id];
    const at = list.findIndex(row => row.chapter === chapter);
    const first = stats.sections.find(row => row.cast.some(person => person.id === member.id));
    assert.ok(at >= 0 && !visits[id] && first && list.filter(row => row.chapter === chapter).length === 1);
    assert.deepEqual(list[at], { chapter, title: stats.title, category: 'sandbox', lines: member.lines,
      firstPart: first.index, firstLine: member.firstLine });
    const total = people.cast.find(person => person.id === id).lines;
    visits[id] = { at, chapters: list.length - 1, lines: total - member.lines };
  }
  assert.equal(Object.keys(visits).length, 30);
  const hashes = {};
  const target = path.join(root, 'story-supplement');
  fs.mkdirSync(path.join(target, chapter), { recursive: true });
  for (const name of ['story-release-dates.json', 'story-manga-dates.json']) {
    const table = path.join(root, 'data', name);
    assert.ok(Object.keys(read(table)).length > 0);
    fs.copyFileSync(table, path.join(target, name));
  }
  for (const [name, record] of Object.entries(files)) {
    const bytes = JSON.stringify(record) + '\n';
    hashes[name] = digest(bytes);
    fs.writeFileSync(path.join(target, name), bytes);
  }
  const manifest = { version: 1, package: packageRevision, revision, artRevision,
    source: { revision: index.revision, sha256: digest(fs.readFileSync(native)) }, files: hashes, visits };
  fs.writeFileSync(path.join(target, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
}

if (process.argv.length !== 3) throw Error('Expected the freshly compiled public/story-reader directory.');
build(process.argv[2]);
