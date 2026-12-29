import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileBannerEligibility } from '../sync/banner-eligibility.mjs';

const key = 'Standard Addition Date';
const instant = '2026-12-31T04:00:00-07:00';
const fixture = () => ({
  operators: ['Aphrissa', 'Pedro', 'Cairn'].map(name => ({
    name, internalName: 'char_' + name, characterInfo: { 'Release Date': '2026/12/17' },
    howToObtain: name === 'Pedro' ? null : { 'Standard Headhunting': 'Yes' },
  })),
  banners: [{ global_date: '2026/12/17–2026/12/31', six_stars: ['Aphrissa'], five_stars: ['Pedro', 'Cairn'] }],
  posts: [{ id: 5338, url: 'https://www.arknights.global/news/5338',
    lines: ['- Aphrissa and Pedro will become available in other [Standard Headhuntings] after December 31, 2026, 04:00 (UTC-7).'] }],
});

test('confirmed notice sets Standard dates, keeps the debut date and leaves the other featured operator alone', () => {
  const input = fixture();
  assert.deepEqual(reconcileBannerEligibility(input), { changed: true, quarantine: [] });
  const [six, five, other] = input.operators;
  assert.equal(six.characterInfo['Release Date'], '2026/12/17');
  assert.equal(six.howToObtain[key], instant);
  assert.deepEqual(five.howToObtain, { 'Standard Headhunting': 'Yes', [key]: instant });
  assert.equal(other.howToObtain[key], undefined);
  assert.deepEqual(reconcileBannerEligibility(input), { changed: false, quarantine: [] });
});

test('tier rows, bracketed names and the final inclusive minute describe a single reset', () => {
  const input = fixture();
  input.posts[0].lines = [
    'DETAILS: The following operators will become available in other [Standard Headhuntings] after December 31, 2026, 04:00 (UTC-7).',
    '★★★★★★： Aphrissa', '★★★★★: Pedro',
    '- After the [Debut] banner ends, [Aphrissa] and [Pedro] will become available in other [Standard Headhuntings] after 12/31 03:59 AM.',
  ];
  assert.deepEqual(reconcileBannerEligibility(input), { changed: true, quarantine: [] });
  for (const op of input.operators.slice(0, 2)) assert.equal(op.howToObtain[key], instant);
});

test('unresolved names, duplicate identities, contradictory dates and forecasts hold the statement without a partial write', () => {
  for (const change of [
    i => { i.operators[0].name = 'Other'; },
    i => { i.operators.push(structuredClone(i.operators[0])); },
    i => { i.posts[0].lines.push(i.posts[0].lines[0].replace('31,', '30,')); },
    i => { i.operators[0].characterInfo['Release Date'] = '2026/12/13'; },
    i => { i.banners[0].global_date_estimated = true; },
    i => { i.banners[0].globalLineupPending = true; },
    i => { i.operators[0].howToObtain = { Limited: 'Yes', 'Standard Headhunting': 'No' }; },
  ]) {
    const input = fixture();
    change(input);
    const previous = structuredClone(input.operators);
    const result = reconcileBannerEligibility(input);
    assert.equal(result.changed, false);
    assert.equal(result.quarantine.length, 1);
    assert.deepEqual(input.operators, previous);
  }
});

test('a later Kernel transfer keeps its old Standard entry and a disputed correction requires review', () => {
  const input = fixture();
  input.operators[0].howToObtain = { 'Standard Headhunting': 'No', 'Kernel Headhunting': 'Yes', [key]: instant };
  input.operators[1].howToObtain = { 'Standard Headhunting': 'Yes', [key]: '2027-01-02T04:00:00-07:00' };
  const previous = structuredClone(input.operators);
  const result = reconcileBannerEligibility(input);
  assert.equal(result.changed, false);
  assert.equal(result.quarantine.length, 1);
  assert.equal(result.quarantine[0].key, 'operator:char_Pedro');
  assert.deepEqual(input.operators, previous);
});
