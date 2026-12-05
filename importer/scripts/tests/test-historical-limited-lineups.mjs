import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function readData(file) {
  return JSON.parse(readFileSync(new URL(`../../../source/data/${file}`, import.meta.url), 'utf8'));
}

const catalogue = readData('headhunting_banners.json');
const planner = readData('pull-sources.json').banners;

// Official Global notice sections distinguish the featured pair from the boosted off-banner pool.
const cases = [
  { pool: 'LIMITED_56_0_1', notice: 283, featured: ['Lappland the Decadenza', 'Vulpisfoglia'],
    returning: ['Texas the Omertosa', 'Muelsyse', 'Virtuosa'] },
  { pool: 'LIMITED_58_0_1', notice: 1326, featured: ['Yu', 'Blaze the Igniting Spark'],
    returning: ['Shu', 'Chongyue', 'Ling'] },
  { pool: 'LIMITED_53_0_1', notice: 291, featured: ['Pepe', 'Narantuya'],
    returning: ['Eyjafjalla the Hvít Aska', 'Gavial the Invincible', "Ch'en the Holungday"] },
  { pool: 'LIMITED_14_0_1', notice: 428, featured: ['Rosmontis', 'Mudrock'], returning: [] },
];

for (const { pool, notice, featured, returning } of cases) {
  test(`${pool} matches the six-star groups in arknights.global/news/${notice}`, () => {
    const banner = catalogue.find(row => row.cnPoolId === pool);
    const projection = planner.find(row => row.poolId === pool);
    assert.ok(banner && projection);
    assert.deepEqual(banner.six_stars.toSorted(), featured.toSorted());
    assert.deepEqual(banner.rate_up_six_stars.toSorted(), returning.toSorted());
    assert.deepEqual(projection.sixStars, banner.six_stars);
    assert.deepEqual(projection.alsoRatedUp, banner.rate_up_six_stars);
  });
}
