// One-time historical import. See docs/catalogue.md for pinned inputs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const revision = '1be695b5f0b768dc2db6702fa6d0c9d8438ed601';
const repo = 'https://github.com/Kengxxiao/ArknightsGameData';
const bytes = readFileSync(process.argv[2]);
const sourceSha256 = createHash('sha256').update(bytes).digest('hex');
assert.equal(sourceSha256, 'd8fe7ba54565f52f5cb8ce96997f2aa3ae59688f1df3505fd03a38dbacffe11d');
const table = JSON.parse(bytes);
const levels = new Set(JSON.parse(readFileSync(process.argv[3])).map(file => file.name));
const records = Object.values(table.stages);
const byBase = new Map();
for (const variant of records.filter(row => row.isElite)) {
  const { id, levelId, eliteDesc, linkedStageId } = variant;
  const base = table.stages[linkedStageId];
  assert.ok(!base.isElite && !byBase.has(base.id));
  assert.equal(base.levelId, levelId);
  assert.equal(base.name, variant.name);
  byBase.set(base.id, { id, levelId, description: eliteDesc.trim() });
}
const stages = records.filter(row => !row.isElite).map(({ id, code, name, description, levelId }) => {
  assert.ok(levels.delete(basename(levelId) + '.json'), levelId);
  return {
    id, code, name, levelId,
    description: description.replaceAll('<@rolv.rem>', ' ').replaceAll('</>', '').replace(/\s+/g, ' ').trim(),
    emergency: byBase.get(id) ?? null,
  };
});
assert.equal(levels.size, 0);
const endings = Object.values(table.endings).map(({ id, name, description, unlockItemId }) =>
  ({ id, name, description, unlockItemId }));
const items = Object.values(table.itemTable.items).filter(row => row.type === 'RELIC')
  .map(({ id, name, usage, rarity, unlockCondDesc, sortId }) => {
    assert.ok(table.itemTable.relics[id].buffs.length > 0, id);
    return { id, name, usage: usage.trim(), rarity, unlockCondDesc, sortId };
  });

console.log(JSON.stringify({
  title: "Ceobe's Fungimist",
  noticeUrl: 'https://www.arknights.global/news/431',
  // Global notice section 07, inclusive end minutes in server time.
  adventureStart: '2021-02-25T10:00:00-07:00',
  adventureEnd: '2021-03-18T03:59:00-07:00',
  rewardsEnd: '2021-03-25T03:59:00-07:00',
  sourceUrl: `${repo}/blob/${revision}/en_US/gamedata/excel/roguelike_table.json`,
  sourceSha256,
  levelsUrl: `${repo}/tree/${revision}/en_US/gamedata/levels/activities/act12d6`,
  stages, endings,
  relics: items.filter(row => row.rarity !== 'BORN'),
  squads: items.filter(row => row.rarity === 'BORN'),
}, null, 2));
