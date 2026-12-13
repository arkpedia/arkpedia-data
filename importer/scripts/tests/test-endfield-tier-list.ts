import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error Node import scripts are plain JavaScript.
import {
  FILE,
  STAGE,
  UPSTREAM_REPO,
  compareVersions,
  mergeEndfieldTierList,
  parsePreservingIds,
  parseVersionInfobox,
  patchSlug,
  syncEndfieldTierList,
} from '../sync/sync-endfield-tier-list.mjs';
// @ts-expect-error Node publication scripts are plain JavaScript.
import { readQuarantine } from '../lib/quarantine.mjs';

const CURRENT_DATA = JSON.parse(fs.readFileSync(FILE, 'utf8'));

test('parsePreservingIds keeps 64-bit signed integer ids exact as strings', () => {
  const raw = '{"map02_lv003":{"id":"map02_lv003","showName":{"id":-5878035639579990515,"text":""}}}';
  const parsed = parsePreservingIds(raw);
  assert.equal(parsed.map02_lv003.showName.id, '-5878035639579990515');
});

test('parseVersionInfobox extracts version and title from wiki wikitext', () => {
  const wikitext = `{{Version tab}}
{{Version infobox
|name     = Echoes of the Frontier
|version  = 1.8
|image    = Echoes of the Frontier version.png
}}`;
  assert.deepEqual(parseVersionInfobox(wikitext), { version: '1.8', title: 'Echoes of the Frontier' });
  assert.equal(parseVersionInfobox('No infobox here'), null);
  assert.equal(patchSlug('1.8', 'Echoes of the Frontier'), '1.8-echoes-of-the-frontier');
  assert.equal(compareVersions('1.8', '1.7'), 1);
  assert.equal(compareVersions('1.10', '1.8'), 1);
  assert.equal(compareVersions('1.7', '1.7'), 0);
});

test('idempotent no-op when upstream matches existing source/data/endfield-tier-list.json', () => {
  const characterTable: Record<string, any> = {};
  const levelDescTable: Record<string, any> = {};
  const i18n: Record<string, string> = {};

  CURRENT_DATA.operators.forEach((op: any, idx: number) => {
    const key = `1000000000000000${String(idx).padStart(3, '0')}`;
    characterTable[op.id] = { charId: op.id, rarity: op.rarity, name: { id: key, text: '' } };
    i18n[key] = op.name;
  });
  // Dummy character that must be filtered out
  characterTable.chr_9000_endmin = { charId: 'chr_9000_endmin', rarity: 6, name: { id: '999999999999999999', text: '' } };
  i18n['999999999999999999'] = 'Endministrator';

  CURRENT_DATA.maps.forEach((m: any, idx: number) => {
    if (!/^map0\d+_lv\d+$/.test(m.id)) return;
    const key = `2000000000000000${String(idx).padStart(3, '0')}`;
    levelDescTable[m.id] = { id: m.id, showName: { id: key, text: '' } };
    // Even if upstream calls map01_lv003 "Aburrey Quarry", existing curated name "The Quarry" is untouched.
    i18n[key] = m.inGameName ?? m.name;
  });
  // Placeholder root level with id 0 is skipped cleanly.
  levelDescTable.map02_lv000 = { id: 'map02_lv000', showName: { id: 0, text: '' } };

  const wikiPatches = CURRENT_DATA.patches.map((p: any) => ({ version: p.version, title: p.title }));

  const result = mergeEndfieldTierList({
    data: CURRENT_DATA,
    characterTable,
    levelDescTable,
    i18n,
    wikiPatches,
    characterStoryBanners: new Set(['Perlica', 'Chen Qianyu']),
  });

  assert.deepEqual(result.added, { operators: 0, patches: 0, maps: 0, characterStories: 0 });
  assert.equal(result.dataVersionChanged, false);
  assert.deepEqual(result.skipped, []);
  assert.deepEqual(result.data, CURRENT_DATA);
});

test('appends new operator, map, 1.8 patch, and character story while preserving curated names and filtering chr_9000_*', () => {
  const characterTable = {
    chr_0004_pelica: { charId: 'chr_0004_pelica', rarity: 5, name: { id: '101', text: '' } },
    chr_0041_zephyr: { charId: 'chr_0041_zephyr', rarity: 6, name: { id: '7777777777777777001', text: '' } },
    chr_0042_breeze: { charId: 'chr_0042_breeze', rarity: 5, name: { id: '7777777777777777002', text: '' } },
    chr_9000_endmin: { charId: 'chr_9000_endmin', rarity: 6, name: { id: '7777777777777777999', text: '' } },
    chr_9000_trial: { charId: 'chr_9000_trial', rarity: 6, name: { id: '7777777777777777998', text: '' } },
  };
  const levelDescTable = {
    map01_lv003: { id: 'map01_lv003', showName: { id: '8888888888888888001', text: '' } },
    map02_lv012: { id: 'map02_lv012', showName: { id: '8888888888888888002', text: '' } },
    indie_dg999: { id: 'indie_dg999', showName: { id: '8888888888888888003', text: '' } },
  };
  const i18n = {
    '101': 'Perlica Upstream Rename Attempt',
    '7777777777777777001': 'Zephyr',
    '7777777777777777002': 'Breeze',
    '7777777777777777999': 'Endministrator',
    '7777777777777777998': 'Trial Unit',
    '8888888888888888001': 'Aburrey Quarry',
    '8888888888888888002': 'Cinder Basin',
    '8888888888888888003': 'Not An Overworld Map',
  };
  const wikiPatches = [
    { version: '1.7', title: 'Overwritten Title Attempt' },
    { version: '1.8', title: 'Echoes of War' },
  ];

  const result = mergeEndfieldTierList({
    data: CURRENT_DATA,
    characterTable,
    levelDescTable,
    i18n,
    wikiPatches,
    // Only Zephyr has a character story banner; Breeze does not.
    characterStoryBanners: new Set(['Zephyr']),
  });

  assert.deepEqual(result.added, { operators: 2, patches: 1, maps: 1, characterStories: 1 });
  assert.equal(result.dataVersionChanged, true);
  assert.equal(result.data.dataVersion, '1.8');
  assert.deepEqual(result.skipped, []);

  // Existing curated entries are untouched
  assert.equal(result.data.operators.find((o: any) => o.id === 'chr_0004_pelica').name, 'Perlica');
  assert.deepEqual(result.data.maps.find((m: any) => m.id === 'map01_lv003'), {
    id: 'map01_lv003',
    name: 'The Quarry',
    inGameName: 'Aburrey Quarry',
    image: '/endfield/maps/The Quarry.webp',
  });
  assert.deepEqual(result.data.bosses.find((b: any) => b.id === 'eny_0159_mushman'), {
    id: 'eny_0159_mushman',
    name: 'Fungal King Lvl 999',
    inGameName: 'Bolete Prince',
    image: '/endfield/bosses/Fungal King Lvl 999.webp',
  });
  assert.equal(result.data.patches.find((p: any) => p.id === '1.7').title, "Meeting You in the World o'Shrooms");

  // Dummy chr_9000_* operators are filtered out
  assert.equal(result.data.operators.some((o: any) => o.id.startsWith('chr_9000_')), false);

  // New operator, map, patch, and character story appended
  assert.deepEqual(result.data.operators.find((o: any) => o.id === 'chr_0041_zephyr'), {
    id: 'chr_0041_zephyr',
    name: 'Zephyr',
    rarity: 6,
    image: '/endfield/operators/Zephyr.webp',
  });
  assert.deepEqual(result.data.maps.find((m: any) => m.id === 'map02_lv012'), {
    id: 'map02_lv012',
    name: 'Cinder Basin',
    image: '/endfield/maps/Cinder Basin.webp',
  });
  assert.equal(result.data.maps.some((m: any) => m.id === 'indie_dg999'), false);
  assert.deepEqual(result.data.patches.find((p: any) => p.id === '1.8'), {
    id: '1.8',
    version: '1.8',
    title: 'Echoes of War',
    name: '1.8 — Echoes of War',
    image: '/endfield/patches/1.8-echoes-of-war.webp',
  });
  assert.deepEqual(result.data.characterStories.find((s: any) => s.operatorId === 'chr_0041_zephyr'), {
    id: 'story-zephyr',
    name: 'Zephyr',
    operatorId: 'chr_0041_zephyr',
    image: '/endfield/character-stories/Zephyr.webp',
  });
  assert.equal(result.data.characterStories.some((s: any) => s.operatorId === 'chr_0042_breeze'), false);
});

test('syncEndfieldTierList uses pinnedRef, respects dryRun, and quarantines unresolvable entries', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arkpedia-endfield-tier-'));
  try {
    fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
    fs.writeFileSync(path.join(tmp, FILE), `${JSON.stringify(CURRENT_DATA, null, 2)}\n`);

    const pin = 'a'.repeat(40);
    const seenUrls: string[] = [];
    const fetcher = async (url: string) => {
      seenUrls.push(String(url));
      const u = String(url);
      if (u.endsWith('/TableCfg/CharacterTable.json')) {
        return new Response(
          '{"chr_0099_mystery":{"charId":"chr_0099_mystery","rarity":6,"name":{"id":5555555555555555555,"text":""}}}',
          { status: 200 },
        );
      }
      if (u.endsWith('/TableCfg/LevelDescTable.json')) {
        return new Response(
          '{"map02_lv099":{"id":"map02_lv099","showName":{"id":6666666666666666666,"text":""}}}',
          { status: 200 },
        );
      }
      if (u.endsWith('/TableCfg/I18nTextTable_EN.json')) {
        return new Response('{}', { status: 200 });
      }
      if (u.includes('endfield.wiki.gg/api.php')) {
        return new Response(JSON.stringify({ query: { pages: [] } }), { status: 200 });
      }
      return new Response('not found', { status: 404 });
    };

    const env = { ARKPEDIA_PIN_RMXLINUX_ENDFIELDDATA: pin };
    const dry = await syncEndfieldTierList({
      root: tmp,
      fetcher,
      env,
      now: new Date('2026-12-10T00:00:00Z'),
      log: () => {},
      dryRun: true,
    });
    assert.equal(dry.skipped.length, 2);
    assert.equal(fs.existsSync(path.join(tmp, 'data/quarantine.json')), false, 'dryRun writes no quarantine');
    assert.ok(
      seenUrls.some(u => u.startsWith(`https://raw.githubusercontent.com/${UPSTREAM_REPO}/${pin}/TableCfg/`)),
      `expected pinned commit URL in ${seenUrls.join(', ')}`,
    );

    await syncEndfieldTierList({
      root: tmp,
      fetcher,
      env,
      now: new Date('2026-12-10T00:00:00Z'),
      log: () => {},
      dryRun: false,
    });
    const quarantine = readQuarantine(tmp);
    const mine = quarantine.entries.filter((e: any) => e.stage === STAGE);
    const omitted = mine.filter((e: any) => e.action === 'omitted-new');
    assert.deepEqual(omitted.map((e: any) => e.key), ['map:map02_lv099', 'operator:chr_0099_mystery']);
    const failed = mine.filter((e: any) => e.action === 'kept-previous');
    assert.deepEqual(failed.map((e: any) => e.key), ['endfield-tier-list:operator-details']);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(tmp, FILE), 'utf8')), CURRENT_DATA);
    assert.ok(seenUrls.some(url => url.endsWith('/' + pin + '/TableCfg/CharGrowthTable.json')));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

function detailFixture() {
  const id = 'chr_test';
  const i18n = {
    name: 'New upstream name', profession: 'Guard', element: 'Heat', skill: 'Skill',
    attack: '<@ba.key>Final Strike</> deals {poise:0} Stagger.',
    battle: 'Recovers {ratio:0%} HP every {seconds:0.0}s.',
    ultimate: 'Deals <@ba.fire>Heat DMG</>.',
    int: '/*Intellect (<@ba.vup>{floor:deck_wisd:0}</>) ≥ Will.*/', intText: 'First effect.',
    will: '/*Will ＞ Intellect (<@ba.vup>{floor:deck_wisd:0}</>).*/', willText: 'Second effect.',
  };
  const stats = [90, 5495, 319, 123.7, 140.8, 96.9, 107.1];
  const attrs = [0, 1, 2, 39, 40, 41, 42].map((attrType, n) => ({ attrType, attrValue: stats[n] }));
  const characterTable = {
    [id]: { charId: id, rarity: 6, name: { id: 'name' }, profession: 0, charTypeId: 'Fire',
      attributes: [
        { breakStage: 4, Attribute: { attrs: [{ attrType: 0, attrValue: 99 }] } },
        { breakStage: 4, Attribute: { attrs: attrs.reverse() } },
      ] },
  };
  const group = (type: number, desc: string, ...keys: string[]) => ({
    skillGroupId: id + '_' + type, skillGroupType: type, name: { id: 'skill' }, desc: { id: desc },
    skillIdList: keys.map(k => id + '_' + k),
  });
  const skillGroupMap = {
    combo: { ...group(3, '0', 'combo'), conditionId1: 'int', conditionId2: 'will',
      conditionDesc1: { id: 'int' }, conditionPostDesc1: { id: 'intText' },
      conditionDesc2: { id: 'will' }, conditionPostDesc2: { id: 'willText' } },
    basic: group(0, 'attack', 'first', 'final'),
    battle: group(1, 'battle', 'battle'),
    ultimate: group(2, 'ultimate', 'ult'),
  };
  const patch = (key: string, params: Record<string, number>) => ({
    SkillPatchDataBundle: [{ skillId: id + '_' + key, level: 1,
      blackboard: Object.entries(params).map(([key, value]) => ({ key, value })) }],
  });
  const detailTables = {
    CharacterConst: { maxBreak: 4, maxLevel: 90 },
    CharGrowthTable: { [id]: { charId: id, skillGroupMap } },
    CharProfessionTable: { 0: { name: { id: 'profession' } } },
    CharTypeTable: { Fire: { name: { id: 'element' } } },
    SkillPatchTable: {
      chr_test_first: patch('first', { poise: 0 }), chr_test_final: patch('final', { poise: 17 }),
      chr_test_combo: patch('combo', {}), chr_test_ult: patch('ult', {}),
      chr_test_battle: patch('battle', { ratio: 0.600000024, seconds: 0.30000001 }),
    },
  };
  return { characterTable, i18n, detailTables, data: { operators: [{ id, name: 'Curated', rarity: 6, image: 'portrait' }] } };
}

test('Endfield details use the configured level cap, raw attributes, named skills and both conditional branches', () => {
  const input = detailFixture();
  const result = mergeEndfieldTierList(input);
  assert.deepEqual(result.skipped, []);
  const { details, ...op } = result.data.operators[0];
  assert.deepEqual(op, input.data.operators[0]);
  assert.equal(details.profession, 'Guard');
  assert.equal(details.element, 'Heat');
  assert.deepEqual(details.stats, { level: 90, hp: 5495, atk: 319, strength: 123.7, agility: 140.8, intellect: 96.9, will: 107.1 });
  assert.deepEqual(details.skills.map((s: any) => [s.kind, s.level, s.description]), [
    ['basic', 1, 'Final Strike deals 17 Stagger.'],
    ['battle', 1, 'Recovers 60% HP every 0.3s.'],
    ['combo', 1, 'Intellect ≥ Will.\nFirst effect.\n\nWill ＞ Intellect.\nSecond effect.'],
    ['ultimate', 1, 'Deals Heat DMG.'],
  ]);
  assert.deepEqual(mergeEndfieldTierList({ ...input, data: result.data }).data, result.data);
  const added = mergeEndfieldTierList({ ...input, data: { operators: [] } });
  assert.deepEqual(added.data.operators[0].details, details);
});

test('a broken skill, mismatched identity or missing stat never replaces a complete Endfield preview', () => {
  const original = mergeEndfieldTierList(detailFixture()).data;
  for (const damage of [
    (x: ReturnType<typeof detailFixture>) => { x.i18n.battle = 'Unknown effect {missing:0%}'; },
    (x: ReturnType<typeof detailFixture>) => { x.i18n.skill = ''; },
    (x: ReturnType<typeof detailFixture>) => { x.detailTables.CharGrowthTable.chr_test.charId = 'chr_wrong'; },
    (x: ReturnType<typeof detailFixture>) => { x.characterTable.chr_test.attributes = []; },
  ]) {
    const input = detailFixture();
    damage(input);
    const result = mergeEndfieldTierList({ ...input, data: original });
    assert.deepEqual(result.data, original);
    assert.equal(result.skipped[0].key, 'operator-details:chr_test');
    assert.equal(result.skipped[0].action, 'kept-previous');
    assert.equal(mergeEndfieldTierList(input).skipped[0].action, 'omitted-new');
  }
});

test('the pinned importer updates existing operator details without touching the curated identity', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkpedia-endfield-details-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { data, characterTable, detailTables, i18n } = detailFixture();
  fs.mkdirSync(path.join(root, 'data'));
  fs.writeFileSync(path.join(root, FILE), JSON.stringify(data));
  const pin = 'c'.repeat(40);
  const tables = new Map(Object.entries({
    ...detailTables, CharacterTable: characterTable, LevelDescTable: {}, I18nTextTable_EN: i18n,
  }));
  const result = await syncEndfieldTierList({
    root, env: { ARKPEDIA_PIN_RMXLINUX_ENDFIELDDATA: pin }, log: () => {},
    fetcher: async (url: string) => {
      const prefix = 'https://raw.githubusercontent.com/' + UPSTREAM_REPO + '/' + pin + '/TableCfg/';
      if (url.includes('endfield.wiki.gg/api.php')) return Response.json({ query: { pages: [] } });
      assert.ok(url.startsWith(prefix));
      const name = url.slice(prefix.length, -5);
      assert.ok(tables.has(name));
      return Response.json(tables.get(name));
    },
  });
  assert.deepEqual(result.failures, []);
  assert.deepEqual(result.skipped, []);
  const [saved] = JSON.parse(fs.readFileSync(path.join(root, FILE), 'utf8')).operators;
  assert.equal(saved.name, 'Curated');
  assert.equal(saved.details.skills.length, 4);
  assert.equal(saved.details.stats.hp, 5495);
});
