import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildGacha, FILE, syncEndfieldGacha } from '../sync/sync-endfield-gacha.mjs';

const operators = [['new', 6], ['before', 6], ['standing', 6], ['five', 5], ['four', 4]].map(([id, rarity]) => ({ id, rarity }));
const weapons = [['blade', 6], ['w1', 6], ['w2', 6], ['w5', 5], ['w4', 4]].map(([id, rarity]) => ({ id, rarity }));
const list = (key, ids, stars, up) => ids.map(id => ({ [key]: id, isHardGuaranteeItem: id === up, starLevel: stars.find(item => item.id === id).rarity, randomWeight: id === up ? 20 : 10 }));
const rates = { star6BaseRate: 8000, star5BaseRate: 80000, star4BaseRate: 912000, star5SoftGuarantee: 10 };
const character = { ...rates, softGuarantee: 80, hardGuarantee: 120, star6RatePromotePullCount: [66], star6RatePromoteValue: [50000], intervalAutoRewardPerPullCount: 240 };
const weapon = { star6BaseRate: 40000, star5BaseRate: 150000, star4BaseRate: 810000, star5SoftGuarantee: 10, softGuarantee: 40, hardGuarantee: 80, intervalAutoRewardStartPullCount: 20, intervalAutoRewardPerPullCount: 80 };
const fixture = () => structuredClone({
  GachaCharPoolTypeTable: { 0: { ...character, type: 0, freeTenPullRewardPullCount: [30, 0, 0], testimonialPullCount: 60 }, 4: { ...character, type: 4, freeTenPullRewardPullCount: [30, 60, 90], testimonialPullCount: 0 } },
  GachaCharPoolTable: { special_1_7_1: { id: 'special_1_7_1', type: 0, upCharIds: ['new'] }, b: { id: 'b', type: 4, upCharIds: ['before'] }, standard: { id: 'standard', type: 2, upCharIds: [] } },
  GachaCharPoolContentTable: { special_1_7_1: { list: list('charId', operators.map(({ id }) => id), operators, 'new') }, b: { list: list('charId', ['before', 'standing', 'five', 'four'], operators, 'before') } },
  GachaWeaponPoolTypeTable: { 0: { ...weapon, type: 0 }, 1: { ...weapon, type: 1 } },
  GachaWeaponPoolTable: { weaponbox_1_6_2: { id: 'weaponbox_1_6_2', type: 0, upWeaponIds: ['blade'] }, d: { id: 'd', type: 1, upWeaponIds: ['blade'] }, weaponbox_constant_1: { id: 'weaponbox_constant_1', type: 0, upWeaponIds: ['w1'] } },
  GachaWeaponPoolContentTable: Object.fromEntries(['weaponbox_1_6_2', 'd'].map(id => [id, { list: list('itemId', weapons.map(({ id }) => id), weapons, 'blade') }])),
});
const build = tables => buildGacha(tables, { operators, weapons });

test('the rules come from the tables in pulls, issues and shares', () => {
  const { headhunting, issue, pools } = build(fixture());
  assert.deepEqual(headhunting['Chartered Headhunting'], { rates: { six: 0.008, five: 0.08, four: 0.912 }, risesAt: 66, rise: 0.05,
    fiveWithin: 10, sixWithin: 80, upWithin: 120, urgentAt: [30], dossierAt: 60, tokenEvery: 240 });
  assert.deepEqual(headhunting['RE-Factor Headhunting'].urgentAt, [30, 60, 90]);
  assert.equal('dossierAt' in headhunting['RE-Factor Headhunting'], false);
  assert.deepEqual(issue['Arsenal Issue'], { rates: { six: 0.04, five: 0.15, four: 0.81 }, fiveWithin: 10, sixWithinIssues: 4, upWithinIssues: 8, rewardAt: 10, rewardEvery: 8 });
  // Only the dated banners: neither the Basic one nor the constant issues.
  assert.deepEqual(pools.map(({ id }) => id), ['b', 'special_1_7_1', 'd', 'weaponbox_1_6_2']);
  assert.deepEqual(pools[1], { id: 'special_1_7_1', kind: 'Chartered Headhunting', version: '1.7', up: 'new', six: ['new', 'before', 'standing'], five: ['five'], four: ['four'] });
  assert.equal(pools[2].upShare, 0.5);
  assert.deepEqual(pools.map(({ version }) => version), [undefined, '1.7', undefined, '1.6']);
});

test('a table that does not hold together is refused', () => {
  const broken = change => { const tables = fixture(); change(tables); return () => build(tables); };
  assert.throws(broken(t => { t.GachaCharPoolTypeTable[0].star5BaseRate = 90000; }), /do not add up/);
  assert.throws(broken(t => { t.GachaCharPoolTypeTable[0].hardGuarantee = 0; }), /rate-up guarantee/);
  assert.throws(broken(t => { t.GachaCharPoolContentTable.special_1_7_1.list[1].charId = 'stranger'; }), /not in the records/);
  assert.throws(broken(t => { t.GachaCharPoolContentTable.special_1_7_1.list[3].starLevel = 6; }), /not 6★/);
  assert.throws(broken(t => { t.GachaCharPoolContentTable.special_1_7_1.list.pop(); }), /incomplete/);
  assert.throws(broken(t => { t.GachaCharPoolContentTable.special_1_7_1.list[1].isHardGuaranteeItem = true; }), /guarantees before/);
  assert.throws(broken(t => { t.GachaWeaponPoolContentTable.weaponbox_1_6_2.list[1].randomWeight = 5; }), /unevenly/);
  assert.throws(broken(t => { delete t.GachaWeaponPoolTypeTable[1]; }), /no RE-Factor Issue/);
});

test('a failed read keeps the last good file', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkpedia-endfield-gacha-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'data'));
  fs.writeFileSync(path.join(root, 'data/endfield-tier-list.json'), JSON.stringify({ operators }));
  fs.writeFileSync(path.join(root, 'data/endfield-reference.json'), JSON.stringify({ weapons }));
  const tables = fixture(), fetcher = async url => Response.json(tables[url.match(/(\w+)\.json$/)[1]]);
  await syncEndfieldGacha({ root, fetcher });
  const saved = fs.readFileSync(path.join(root, FILE), 'utf8');
  assert.equal(JSON.parse(saved).pools.length, 4);
  await assert.rejects(syncEndfieldGacha({ root, fetcher: async () => new Response('', { status: 503 }) }), /HTTP 503/);
  assert.equal(fs.readFileSync(path.join(root, FILE), 'utf8'), saved);
});
