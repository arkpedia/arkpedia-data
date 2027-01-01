import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { doctorRows } from '../imports/story-doctor-markers.mjs';

test('only source tokens contribute offsets, including their copies in predicates and choices', () => {
  function parse(raw) {
    const [speech, label] = raw.split('\n');
    return [
      { kind:'dialogue', text:speech, rowId:5 },
      { kind:'choice', text:'1. ' + label, decision:[{ label, value:'1' }] },
      { kind:'choice', text:'Choice: ' + label, branch:{ decision:1, values:['1'] } },
    ];
  }
  const original = parse('Doctor. Doctor, Doctor.\nDoctor.');
  const source = 'Doctor. Dr. {@nickname}, {@Nickname}.\n{@nickname}.';
  assert.deepEqual(doctorRows(source, parse, original), {
    count:3, rows:{
      5:{ text:[[8,1],[16,0]] },
      1:{ text:[[3,0]], choices:{ 0:[[0,0]] } },
      2:{ text:[[8,0]] },
    },
  });
  assert.throws(() => doctorRows(source, () => original, original), /Unmapped/);
  assert.throws(() => doctorRows(source, parse, parse('Other.\nDoctor.')));
  assert.throws(() => doctorRows('\uE000' + source, parse, original));
});

test('frozen English index contains addresses only and matches the app projection', () => {
  const bytes = readFileSync(new URL('../../story-doctor-markers.json', import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), 'bfb47e56fc0d4814d6f4444eb7cc037ce5dd7db1021fd80a8746be49f9d3d260');
  const data = JSON.parse(bytes);
  assert.equal(data.version, 1);
  assert.equal(data.package, 'cd758bf6e2f24b61805c019f63c70f64c2940dc2');
  assert.equal(data.revision, '40b8daff438a09f3b560b807a8b1c69f16545fda');
  assert.equal(Object.keys(data.episodes).length, 200);
  assert.deepEqual(data.episodes['act14side/2'].rows[289], { text:[[3,0]], choices:{ 0:[[0,0]] } });
  assert.deepEqual(data.episodes['act1lock/0'], data.episodes['act1lock/1']);
  assert.deepEqual(data.episodes['act6fun/0'], data.episodes['act6fun/1']);
  for (const { key, rows } of Object.values(data.episodes)) {
    assert.match(key, /^\d+-[a-z0-9]+$/);
    for (const [id, row] of Object.entries(rows)) {
      assert.match(id, /^\d+$/);
      for (const marks of [row.text, ...Object.values(row.choices ?? {})]) {
        let next = 0;
        for (const [offset, title] of marks) {
          assert.ok(Number.isInteger(offset) && offset >= next);
          assert.ok(title === 0 || title === 1);
          next = offset + 6;
        }
      }
    }
  }
});
