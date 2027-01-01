import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { characterFile } from '../imports/story-illustrations.mjs';
import { reviewedReplacements } from '../imports/sync-story-portraits.mjs';

const read = file => JSON.parse(fs.readFileSync(new URL('../imports/' + file, import.meta.url), 'utf8'));
const { revision } = read('story-art-index.json');
const characters = read('story-characters.json');
const { files, replacements } = read('story-portraits.json');
const mirror = new Set([...files, ...replacements.files]);

test('only the reviewed face layers use a second source, with their original expression and pose', () => {
  const expected = characters.paths.filter(file =>
    /^(avg_4179_monstr_1|avg_npc_2052_1)\/\1#\d+\$\d+\.png$/.test(file));
  assert.equal(expected.length, 50);
  assert.deepEqual(replacements, { revision, files:expected.map(file => file.split('/')[1]).sort() });
  assert.deepEqual(reviewedReplacements(revision, characters, mirror), replacements);
  for (const path of expected) {
    const name = path.split('/')[1];
    assert.ok(!files.includes(name), 'a replacement is distinct from a missing sprite');
    assert.equal(characterFile(name.slice(0, -4)), path, 'retain the imported path for ' + name);
  }
});

test('the portrait inventory rejects a missing pose on either source and never substitutes another one', () => {
  const missing = 'avg_4179_monstr_1#4$1.png';
  const incomplete = new Set(mirror);
  assert.ok(incomplete.delete(missing));
  assert.ok(incomplete.has('avg_4179_monstr_1#4$2.png'));
  assert.throws(() => reviewedReplacements(revision, characters, incomplete), /Missing exact portrait pair/);
  const paths = characters.paths.filter(file => !file.endsWith('/' + missing));
  assert.throws(() => reviewedReplacements(revision, { ...characters, paths }, mirror), /Missing exact portrait pair/);
});

test('a different English revision or tree requires a fresh inspection of the original sprites', () => {
  assert.throws(() => reviewedReplacements('a'.repeat(40), characters, mirror), /Review portrait replacements/);
  assert.throws(() => reviewedReplacements(revision, { ...characters, tree:'b'.repeat(40) }, mirror),
    /Review portrait replacements/);
});
