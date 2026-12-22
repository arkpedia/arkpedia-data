import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { plain, syncOfficialStrongholdText } from '../sync/sync-official-stronghold-text.mjs';

const records = {
  alliances: [{ alliance: 'Yan', effect: '[Yan] ATK up\nSummon a guardian' }, { alliance: 'Sargon', effect: 'Site wording' }],
  tactical_decisions: [{ name: 'Barrier Drill', effect_id: 'eff_drill', effect: 'Next battle has 3 barriers' }],
  bounty_decisions: [{ name: 'Renamed by the site', effect_id: 'eff_bounty', effect: 'Whatever' }],
  strategies: [{ effect: '[Heroes All Around] The first two refreshes are special' }, { effect: '[Quiet] Site wording' }],
  items: [{ name: 'Solvent', base_effect: 'Takes 60 True damage, +40% ATK', advanced_effect: 'Takes 60 True damage, +60% ATK' }],
};
const season = (names, extra = {}) => ({ activity: { AUTOCHESS_SEASON: { act2autochess: { act2autochess: {
  bondInfoDict: { yanShip: { bondId: 'yanShip', name: names.yan, desc: names.yanDesc }, sargonShip: { bondId: 'sargonShip', name: names.sargon, desc: names.sargonDesc } },
  effectInfoDataDict: {
    eff_drill: { effectId: 'eff_drill', effectName: names.drill, effectDesc: names.drillDesc },
    eff_bounty: { effectId: 'eff_bounty', effectName: names.bounty, effectDesc: 'x' },
    eff_heroes: { effectId: 'eff_heroes', effectName: names.heroes, effectDesc: names.heroesDesc },
    eff_quiet: { effectId: 'eff_quiet', effectName: names.quiet, effectDesc: 'Client wording' },
    eff_solvent: { effectId: 'eff_solvent', effectName: names.solvent, effectDesc: names.solventBase },
    eff_solvent_2: { effectId: 'eff_solvent_2', effectName: names.solvent, effectDesc: names.solventAdvanced },
  },
  ...extra,
} } } } });
const english = season({
  yan: 'Yan', yanDesc: '[Yan] <@ba.vup>ATK</> up\nSummon a <@autochess.gray>guardian</>', sargon: 'Sargon', sargonDesc: 'Client wording',
  drill: 'Barrier Drill', drillDesc: 'Next battle has <@ba.vup>3</> barriers', bounty: 'Bounty', heroes: 'Heroes All Around', heroesDesc: '[Heroes All Around] The first two refreshes are special',
  quiet: 'Quiet', solvent: 'Solvent', solventBase: 'Takes <@ba.vdown>60</> True damage, +40% ATK', solventAdvanced: 'Takes 60 True damage, +60% ATK',
});
const japanese = season({
  yan: '炎', yanDesc: '【炎】攻撃力上昇\n守護者を召喚', sargon: 'サルゴン', sargonDesc: 'クライアント',
  drill: 'バリア特訓', drillDesc: '次の戦闘でバリア<@ba.vup>3</>個', bounty: '懸賞', heroes: '英雄', heroesDesc: '【英雄】特別',
  quiet: '静か', solvent: '源石溶剤', solventBase: '確定ダメージ60、攻撃力+40%', solventAdvanced: '確定ダメージ60、攻撃力+60%',
});
// A later season (as CN runs): alliances keep their bond ids, effect ids carry other effects.
const later = { activity: { AUTOCHESS: { act3autochess: { bondInfoDict: { yanShip: { bondId: 'yanShip', name: '炎', desc: '新' }, sargonShip: { bondId: 'sargonShip', name: '萨尔贡', desc: '新' } },
  effectInfoDataDict: { eff_drill: { effectId: 'eff_drill', effectName: '别的效果', effectDesc: '别的' } } } } } };

function run(tables) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stronghold-text-'));
  const dir = path.join(root, 'data/gamemodes/stronghold');
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, rows] of Object.entries(records)) fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(rows));
  const file = (name, value) => { const at = path.join(root, `${name}.json`); fs.writeFileSync(at, JSON.stringify(value)); return at; };
  const paths = Object.fromEntries(Object.entries(tables).map(([lang, value]) => [lang, typeof value === 'string' ? value : file(lang, value)]));
  return { root, result: () => syncOfficialStrongholdText(root, paths) };
}

test('markup comes out and line breaks stay', () => {
  assert.equal(plain(' a <@ba.vup>b</>  c\n d '), 'a b c\nd');
});

test('joins through the EN season by id; lines only where the EN client prints the record', () => {
  const { root, result } = run({ en: english, ja: japanese, ko: japanese, 'zh-CN': later });
  try {
    const text = result();
    assert.deepEqual(text.ja.alliances, { Sargon: { name: 'サルゴン' }, Yan: { name: '炎', effect: '【炎】攻撃力上昇\n守護者を召喚' } });
    assert.deepEqual(text.ja.decisions, { eff_drill: { name: 'バリア特訓', effect: '次の戦闘でバリア3個' } }, 'a record whose EN name differs is not joined');
    assert.deepEqual(text.ja.strategies, { 'Heroes All Around': { name: '英雄', effect: '【英雄】特別' }, Quiet: { name: '静か' } });
    assert.deepEqual(text.ja.items, { Solvent: { name: '源石溶剤', base: '確定ダメージ60、攻撃力+40%', advanced: '確定ダメージ60、攻撃力+60%' } });
    assert.deepEqual(text['zh-CN'], { alliances: { Sargon: { name: '萨尔贡' }, Yan: { name: '炎' } }, decisions: {}, strategies: {}, items: {} }, 'another season gives alliance names only');
    const file = JSON.parse(fs.readFileSync(path.join(root, 'data/official-stronghold-text.json'), 'utf8'));
    assert.equal(file.season, 'act2autochess');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a client naming too few alliances, or a missing one, fails and yesterday\'s file stays', () => {
  const empty = { activity: { AUTOCHESS_SEASON: { act2autochess: { bondInfoDict: {}, effectInfoDataDict: {} } } } };
  const { root, result } = run({ en: english, ja: japanese, ko: empty, 'zh-CN': japanese });
  try {
    fs.writeFileSync(path.join(root, 'data/official-stronghold-text.json'), 'yesterday');
    assert.throws(result, /ko: only 0 of 2 alliances/);
    assert.equal(fs.readFileSync(path.join(root, 'data/official-stronghold-text.json'), 'utf8'), 'yesterday');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
  const missing = run({ en: english, ja: japanese, ko: '/nonexistent.json', 'zh-CN': japanese });
  try { assert.throws(missing.result, /ENOENT/); } finally { fs.rmSync(missing.root, { recursive: true, force: true }); }
});

test('the nightly stage runs after official names, whose JP and KR checkout it reuses', () => {
  const run = fs.readFileSync('scripts/content/run-imports.sh', 'utf8');
  assert.match(run, /^stage official-stronghold-text --needs upstream-cn,upstream-en,official-names,stronghold-global -- node scripts\/sync\/sync-official-stronghold-text\.mjs$/m);
  assert.ok(run.indexOf('stage official-stronghold-text ') > run.indexOf('stage official-names '));
  assert.ok(JSON.parse(fs.readFileSync('config/import-stages.json', 'utf8')).stages.includes('official-stronghold-text'));
});
