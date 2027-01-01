/**
 * Offline, additive index for the pinned English Story package.
 * Invoke from the app with node --import tsx, passing its root, the local
 * EN checkout and the immutable story-reader directory. No network access.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { storySource } from './story-source.mjs';
import { storyCues } from './story-cues.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const file = path.join(root, 'story-doctor-markers.json');
const read = name => JSON.parse(fs.readFileSync(name, 'utf8'));
const revision = '40b8daff438a09f3b560b807a8b1c69f16545fda';
const packageRevision = 'cd758bf6e2f24b61805c019f63c70f64c2940dc2';
// These eleven archive-only scripts have no nickname markers. A new
// archive or revision must be reviewed against its original source.
const reviewedArchives = new Map([
  ['act1sandbox', ['0d714c5426d7f3d947607122eab688fa72d5f4eb', 4]],
  ['act17d1', ['0d714c5426d7f3d947607122eab688fa72d5f4eb', 1]],
  ['act13mini', ['e51a17c62db332f19f1b031095c3cd6d2472d5c4', 6]],
]);
const token = /(?:Dr\.\s*)?\{@?(?:nickname|playerName)\}/gi;
const marker = /\uE000(\d{4})\uE001/g;

/** The ordinary parser turns both literal and marked titles into Doctor.
 * Use unique tags of the same length so emphasis offsets remain valid.
 * The parser can repeat a decision label on the numbered row and several
 * predicates. Every source marker must survive, in exactly the same text. */
export function doctorRows(text, parse, original) {
  const titles = [];
  assert.ok(!text.includes('\uE000'));
  const marked = text.replace(token, match => {
    const id = titles.push(/^Dr\./i.test(match) ? 1 : 0) - 1;
    assert.ok(id < 10000);
    return '\uE000' + String(id).padStart(4, '0') + '\uE001';
  });
  const found = new Set();
  const rows = {};
  const lines = parse(marked);
  assert.equal(lines.length, original.length);
  function scan(value, expected) {
    assert.equal(value.replace(marker, 'Doctor'), expected);
    return Array.from(value.matchAll(marker), match => {
      const id = Number(match[1]);
      found.add(id);
      assert.ok(id < titles.length);
      return [match.index, titles[id]];
    });
  }
  for (const [i, line] of lines.entries()) {
    const source = original[i];
    const id = line.rowId ?? i;
    assert.equal(id, source.rowId ?? i);
    assert.equal(line.kind, source.kind);
    assert.equal(line.speaker, source.speaker);
    assert.equal(line.caption, source.caption);
    assert.deepEqual(line.branch, source.branch);
    const marks = scan(line.text, source.text);
    const choices = {};
    assert.equal(line.decision?.length, source.decision?.length);
    for (const [option, answer] of (line.decision ?? []).entries()) {
      assert.equal(answer.value, source.decision[option].value);
      const offsets = scan(answer.label, source.decision[option].label);
      if (offsets.length) choices[option] = offsets;
    }
    const hasChoices = Object.keys(choices).length > 0;
    if (hasChoices) assert.ok(marks.length);
    if (marks.length) {
      assert.ok(!rows[id]);
      rows[id] = hasChoices ? { text:marks, choices } : { text:marks };
    }
  }
  assert.equal(found.size, titles.length, 'Unmapped nickname in English story source');
  return { rows, count:titles.length };
}

async function generate(app, en, directory) {
  const load = name => import(pathToFileURL(path.resolve(app, 'lib/story', name + '.ts')).href);
  const { parseNativeStory } = await load('nativeStory');
  const { applyStoryEffects } = await load('storyEffects');
  const { doctorScriptKey } = await load('storyDoctor');
  const base = path.join(en, 'en/gamedata/story');
  const pictures = new Set(read(path.join(root, 'scripts/imports/story-art-index.json')).backgrounds);
  const readCue = storyCues(read(path.join(base, 'story_variables.json')));
  const episodes = {};
  let sections = 0, native = 0, extra = 0;
  function extract(id, section, loadRows) {
    const script = section.path;
    assert.ok(/^[\w/-]+$/.test(script));
    const raw = fs.readFileSync(path.join(base, script + '.txt'), 'utf8');
    const count = Array.from(raw.matchAll(token)).length;
    if (!count) return 0;
    const source = storySource(raw, script, pictures, undefined, readCue);
    const parse = input => parseNativeStory(input, source.frames, source.cues);
    const original = loadRows();
    const marked = doctorRows(source.text, parse, original);
    assert.equal(marked.count, count, script);
    const address = id + '/' + section.index;
    assert.ok(!episodes[address]);
    episodes[address] = { key:doctorScriptKey(original), rows:marked.rows };
    return count;
  }
  const supplement = path.join(root, 'story-supplement');
  const chapters = fs.readdirSync(directory).filter(name => name.endsWith('.json')).sort();
  for (const name of [...chapters, 'sandbox_2.json']) {
    const dir = name === 'sandbox_2.json' ? supplement : directory;
    const stats = read(path.join(dir, name));
    if (!Array.isArray(stats.sections)) continue;
    assert.equal(stats.revision, revision);
    const id = path.basename(name, '.json');
    for (const section of stats.sections) {
      sections++;
      native += extract(id, section, () =>
        applyStoryEffects(id, section.index, read(path.join(dir, id, section.index + '.json'))));
    }
  }
  assert.equal(sections, 1988);
  assert.equal(native, 575);
  const more = read(path.join(root, 'story-catalogue-supplement.json'));
  assert.equal(more.package, packageRevision);
  assert.equal(more.revision, revision);
  for (const { id, category, archiveRevision, sections:parts } of more.entries) {
    if (category === 'module') continue;
    if (archiveRevision) {
      assert.deepEqual([archiveRevision, parts.length], reviewedArchives.get(id), 'Unaudited archive ' + id);
      continue;
    }
    for (const section of parts) {
      extra += extract(id, section, () => section.lines);
    }
  }
  assert.equal(extra, 11);
  assert.equal(Object.keys(episodes).length, 200);
  console.log({ native, extra, sections:Object.keys(episodes).length });
  return { version:1, package:packageRevision, revision, episodes };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [, , app, en, directory, mode] = process.argv;
  assert.ok(directory && (!mode || mode === '--check'),
    'Expected APP_ROOT EN_CHECKOUT STORY_READER [--check]');
  const bytes = JSON.stringify(await generate(app, en, directory)) + '\n';
  if (mode) {
    for (const source of [file, path.join(app, 'lib/story/storyDoctorData.json')]) {
      assert.ok(fs.readFileSync(source, 'utf8') === bytes, 'Stale Doctor markers in ' + source);
    }
  } else fs.writeFileSync(file, bytes);
}
