import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { foldName, TRANSLIT } from '../lib/name-fold.mjs';
import { lineupNameLookup } from '../sync/catalogue-model.mjs';
import { checkTicketOperators } from '../build/build-event-rewards.mjs';

const DATA = path.resolve(import.meta.dirname, '../../../source/data');
const records = () => fs.readdirSync(DATA).filter(dir => /^operators-[1-6]star$/.test(dir))
  .flatMap(dir => fs.readdirSync(path.join(DATA, dir)).filter(file => file.endsWith('.json'))
    .map(file => JSON.parse(fs.readFileSync(path.join(DATA, dir, file), 'utf8'))));

test('a name spelled without its composed letters folds to the same key', () => {
  assert.equal(foldName('Młynar'), foldName('Mlynar'));
  assert.equal(foldName('Pozëmka'), foldName('Pozemka'));
  assert.equal(foldName("Ch'en the Holungday"), 'chentheholungday');
  assert.notEqual(foldName('Тоска'), foldName('Toska'), 'other scripts are names of their own, not spellings');
});

test('the wiki lineup "Mlynar" finds the Młynar record (CN Stronghold Headhunting, 2026-11-08)', () => {
  const lookup = lineupNameLookup([['Młynar', 'char_4064_mlynar'], ['Mlynar Fan', 'other']]);
  assert.equal(lookup('Mlynar'), 'char_4064_mlynar');
  const rewards = { E: { groups: [{ tickets: { T: { operators: ['Mlynar'] } } }] } };
  assert.deepEqual(checkTicketOperators(rewards, [{ name: 'Młynar' }]), []);
  assert.deepEqual(rewards.E.groups[0].tickets.T.operators, ['Młynar'], 'written back as the record spells it');
});

test('every operator record name folds to a-z and digits, or keeps a script of its own', () => {
  // A Latin letter outside a-z that survives the fold is one TRANSLIT lacks: an English source
  // writing the name without it would never match. Add it to TRANSLIT (scripts/lib/name-fold.mjs).
  const missed = new Set();
  for (const op of records()) {
    for (const name of [op.name, ...(op.aliases ?? [])].filter(Boolean)) {
      for (const ch of foldName(name)) if (/\p{Script=Latin}/u.test(ch) && !/[a-z]/.test(ch)) missed.add(`${ch} (${name})`);
    }
  }
  assert.deepEqual([...missed], [], `letters to add to TRANSLIT, which has ${Object.keys(TRANSLIT).join('')}`);
});
