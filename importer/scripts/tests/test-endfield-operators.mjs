import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readQuarantine } from '../lib/quarantine.mjs';
import { attachDialogueAudio, dialoguePage } from '../sync/endfield-dialogue.mjs';
import { operatorFiles } from '../sync/endfield-operator-files.mjs';
import { DIRECTORY, syncEndfieldOperators } from '../sync/sync-endfield-operators.mjs';
import { FILE, UPSTREAM_REPO } from '../sync/sync-endfield-tier-list.mjs';

const op = { name: 'Sample Operator', id: 'chr_test' };
const voiceId = 'chr_test_chrbark_squad_01';
const clip = 'Sample_Operator-009-EN.ogg?a5f311';
const imageBase = 'https://endfield.wiki.gg/images/';
const wikiRow = (source = imageBase + clip) =>
  '<tr><td><div>Operation prep 1</div><div>Let’s go!</div></td><td><audio><source src="' +
  source + '" type="application/ogg"></audio></td></tr>';

function fixture() {
  const charId = op.id;
  const effect = { id: 'effect', desc: { id: 'boost' }, dataList: [{
    modifyType: 2, skillParamModifier: { paramType: 1, paramValue: 0.85 },
    attachBuff: { blackboard: [] }, attachSkill: { blackboard: [] },
  }] };
  const skills = ['attack', 'battle', 'combo', 'ultimate'].map(name => charId + '_' + name);
  return {
    CharacterTable: { [charId]: {
      charId, profileRecord: [{
        id: 'file', charId, recordIndex: 1, recordTitle: { id: 'title' }, recordDesc: { id: 'file' },
        unlockType: 4, unlockValue: 300,
      }],
      profileVoice: [{
        voId: voiceId, charId, voiceIndex: 1, voiceTitle: { id: 'prep' }, voiceDesc: { id: 'SIGNED_TEXT' },
        unlockType: 2, unlockValue: 1,
      }],
    } },
    CharacterPotentialTable: { [charId]: { potentialUnlockBundle: [
      { level: 1, name: { id: 'feature' }, potentialEffectId: 'effect' },
    ] } },
    CharGrowthTable: { [charId]: {
      charId, skillGroupMap: Object.fromEntries(skills.map(key => [key, {
        skillGroupId: key, skillIdList: [key], desc: { id: 'damage' },
      }])),
      talentNodeMap: { one: { nodeType: 4, passiveSkillNodeInfo: {
        level: 1, index: 0, name: { id: 'feature' }, talentEffectId: 'effect', breakStage: 2,
      } } },
    } },
    SkillPatchTable: Object.fromEntries(skills.map(skillId => [skillId, {
      SkillPatchDataBundle: [2, 1].map(level => ({
        skillId, level, blackboard: [{ key: 'scale', value: level * 0.5 }],
        subDescDataList: [{ name: { id: 'label' }, desc: level * 50 + '%' }],
      })),
    }])),
    PotentialTalentEffectTable: { effect },
    SpaceshipCharRelationLevelTable: { 2: { favorability: 300, favorDesc: { id: 'close' } } },
    I18nTextTable_EN: {
      title: 'FILE 1', file: 'A <i>long</i> story. \n\nAfterwards.', close: 'Close', feature: 'Restoration',
      prep: 'Operation Prep 1', '-6121007227902503402': "Let's go!", damage: 'Deals {scale:0%} DMG.',
      label: 'Multiplier', boost: 'Energy cost -{1-costValue:0%}.',
    },
    I18nTextTable_JP: { '-6121007227902503402': '行こう' },
    I18nTextTable_KR: { '-6121007227902503402': '가자' },
    I18nTextTable_CN: { '-6121007227902503402': '走吧' },
  };
}

test('pinned file, voice and skill joins round-trip and survive a damaged or unavailable source', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkpedia-dialogue-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  fs.mkdirSync(path.join(root, 'data'));
  fs.writeFileSync(path.join(root, FILE), JSON.stringify({ operators: [op] }));
  const file = path.join(root, DIRECTORY, op.id + '.json');
  const pin = 'c'.repeat(40);
  const tables = fixture();
  let html = wikiRow();
  const run = (dryRun = false) => syncEndfieldOperators({
    root, dryRun, env: { ARKPEDIA_PIN_RMXLINUX_ENDFIELDDATA: pin }, log: () => {},
    fetcher: async url => {
      if (url === 'https://endfield.wiki.gg/wiki/Sample_Operator/Dialogue') return new Response(html, { status: html ? 200 : 503 });
      const prefix = 'https://raw.githubusercontent.com/' + UPSTREAM_REPO + '/' + pin + '/TableCfg/';
      assert.ok(url.startsWith(prefix));
      const table = tables[url.slice(prefix.length, -5)];
      return new Response(JSON.stringify(table).replace('"SIGNED_TEXT"', '-6121007227902503402'));
    },
  });
  assert.deepEqual((await run(true)).updated, [op.id]);
  assert.equal(fs.existsSync(file), false);
  assert.deepEqual(await run(), { updated: [op.id], skipped: [], clips: 1 });
  const before = fs.readFileSync(file, 'utf8');
  const profile = JSON.parse(before);
  assert.deepEqual(profile.files, [{ id: 'file', title: 'FILE 1', text: 'A long story.\n\nAfterwards.', unlock: 'Trust: Close' }]);
  assert.deepEqual(profile.lines, [{
    id: voiceId, title: 'Operation Prep 1', text: "Let's go!", category: 'Preparation', unlock: 'Promotion 1',
    translations: { JP: '行こう', KR: '가자', CN: '走吧' }, audio: { EN: clip },
  }]);
  assert.deepEqual(profile.audioCredit, { source: dialoguePage(op) });
  assert.ok(!Object.hasOwn(profile, 'audioSource'));
  assert.equal(profile.potentials[0].description, 'Energy cost -15%.');
  assert.equal(profile.talents[0].unlock, 'Promotion 2');
  assert.deepEqual(profile.skillRanks.chr_test_combo[1], {
    level: 2, description: 'Deals 100% DMG.', stats: [{ name: 'Multiplier', value: '100%' }],
  });
  assert.deepEqual((await run()).updated, []);
  tables.I18nTextTable_EN.file = 'New file text';
  for (const bad of ['', '<html>Unavailable</html>', wikiRow().replace('-EN.', '-JP.')]) {
    html = bad;
    assert.equal((await run()).skipped[0].action, 'kept-previous');
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    assert.equal(readQuarantine(root).entries[0].key, 'operator-files:chr_test');
  }
  html = wikiRow();
  tables.I18nTextTable_EN.boost = 'Missing {oops:0}';
  assert.equal((await run()).skipped.length, 1);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  tables.I18nTextTable_EN.boost = 'Recovered';
  assert.deepEqual((await run()).updated, [op.id]);
  assert.deepEqual(readQuarantine(root).entries, []);
  assert.equal(JSON.parse(fs.readFileSync(file)).files[0].text, 'New file text');
});

test('a new operator without recordings keeps every game record, and gets the audio once the wiki has it', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arkpedia-dialogue-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  fs.mkdirSync(path.join(root, 'data'));
  fs.writeFileSync(path.join(root, FILE), JSON.stringify({ operators: [op] }));
  const file = path.join(root, DIRECTORY, op.id + '.json');
  const tables = fixture();
  let html = '';
  const run = () => syncEndfieldOperators({
    root, env: { ARKPEDIA_PIN_RMXLINUX_ENDFIELDDATA: 'c'.repeat(40) }, log: () => {},
    fetcher: async url => url.startsWith('https://endfield.wiki.gg/') ? new Response(html, { status: html ? 200 : 404 })
      : new Response(JSON.stringify(tables[url.split('/').pop().slice(0, -5)]).replace('"SIGNED_TEXT"', '-6121007227902503402')),
  });
  for (const none of ['', '<table><tr><td><div>Operation prep 1</div><div>Let’s go!</div></td><td></td></tr></table>']) {
    html = none;
    assert.deepEqual((await run()).skipped, []);
    const record = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(record.lines[0].text, "Let's go!");
    assert.ok(!record.lines[0].audio && !record.audioCredit);
    assert.equal(record.skillRanks.chr_test_combo.length, 2);
    assert.deepEqual(readQuarantine(root).entries.map(entry => [entry.key, entry.action]), [['operator-audio:chr_test', 'omitted-new']]);
  }
  tables.I18nTextTable_EN.file = 'New file text';
  assert.deepEqual((await run()).updated, [op.id], 'the game records still refresh while the audio is awaited');
  html = wikiRow();
  assert.deepEqual(await run(), { updated: [op.id], skipped: [], clips: 1 });
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).audioCredit, { source: dialoguePage(op) });
  assert.deepEqual(readQuarantine(root).entries, []);
});

test('only unique same-operator dialogue rows with matching text and real source URLs can produce audio', () => {
  const profile = { lines: [{ id: voiceId, title: 'Operation Prep 1', text: "Let's go!" }] };
  for (const bad of [
    wikiRow('https://other.example/images/' + clip), wikiRow(imageBase + '../' + clip),
    wikiRow(imageBase + clip.replace('009', '009-%2e%2e')), wikiRow(imageBase + clip.replace('-EN', '-CN%2f')),
    wikiRow(imageBase + clip.replace('Sample_Operator', 'Other')), wikiRow().replace('go!', 'stay!'),
    wikiRow().replace('prep 1', 'prep 2'), wikiRow() + wikiRow(),
  ]) assert.throws(() => attachDialogueAudio(profile, op, bad));
  const female = { id: 'chr_0003_endminf', name: 'Endministrator (Female)' };
  const both = ['F', 'M'].map(sex => wikiRow(imageBase + 'Endministrator_' + sex + '-001-JP.ogg?cc04ef')).join('');
  assert.deepEqual(attachDialogueAudio(profile, female, both).lines[0].audio, { JP: 'Endministrator_F-001-JP.ogg?cc04ef' });
});

test('unknown trust requirements and wrong file owners are rejected', () => {
  const tables = fixture();
  const record = tables.CharacterTable[op.id].profileRecord[0];
  record.unlockValue = 1000;
  assert.throws(() => operatorFiles(op.id, tables), /unknown trust/);
  record.charId = 'other';
  assert.throws(() => operatorFiles(op.id, tables), /recordIndex/);
});
