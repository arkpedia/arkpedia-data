/** The prologue's two battles sit between numbered parts 0 and 1. Both
 * bridges are readable alternatives, never an inferred player state. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { battleSource, battleLines, levelScripts, transcript } from './story-battle.mjs';

const revision = '40b8daff438a09f3b560b807a8b1c69f16545fda';
const beg = 'obt/guide/beg/';
const entry = beg + '0_welcome_to_guide', resume = beg + '2_guide_to_home';
const after = beg + '1a_guide_1to2', restart = beg + '1b_guide_1to2';
const languages = ['en', 'jp', 'kr', 'cn', 'tw'];
const active = stageId => ({ stageId, minState:'UNLOCKED', maxState:'PLAYED' });

/** Only the chapter's own start, stage and post-battle bindings qualify.
 * File names alone do not establish when a tutorial can be shown. */
export function guidePaths(input) {
  const stories = input.table('story'), stages = input.table('stage').stages;
  function verify(id, type, key, requiredStages) {
    const story = stories[id];
    assert.ok(story?.id === id && !story.disabled && !story.videoResource);
    assert.deepEqual(story.trigger, { type, key, useRegex:false });
    assert.deepEqual(story.condition, {
      minProgress:0, maxProgress:-1, minPlayerLevel:1, requiredFlags:{}, excludedFlags:{}, requiredStages,
    });
  }
  verify(entry,'GAME_START',null,[active('guide_01')]);
  verify(after,'AFTER_BATTLE','guide_01',[active('guide_02')]);
  verify(restart,'GAME_START',null,[active('guide_02'),
    { stageId:'guide_01', minState:'PASS', maxState:'COMPLETE' }]);
  verify(resume,'AFTER_BATTLE','guide_02',{});
  function actions(stageId, suffixes) {
    const stage = stages[stageId];
    const level = 'obt/guide/level_' + stageId;
    assert.deepEqual([stage.stageType, stage.stageId, stage.levelId.toLowerCase()], ['GUIDE', stageId, level]);
    const paths = levelScripts(JSON.parse(input.read('levels/' + level + '.json')), () => true);
    assert.deepEqual(paths, [...suffixes].map(c => 'obt/tutorial/level/' + stageId + '_' + c));
    return paths;
  }
  return {
    first:actions('guide_01','abcd'), after:[after], restart:[restart], second:actions('guide_02','abcdefghi'),
  };
}

export function verifyStart(raw, stageId) {
  const lines = battleLines(raw).filter(line => line && !line.startsWith('//'));
  const triggers = lines.filter(line => /^\[(?:startbattle|skiptothis|tutorial|gotopage)\b/i.test(line));
  assert.deepEqual(triggers, ['[SkipToThis]', '[StartBattle(stageId="' + stageId + '")]',
    '[Tutorial(waitForSignal="battle_start")]']);
  assert.deepEqual(lines.slice(-3), triggers);
}

/** Keep the source speaker, tutorial-vs-dialogue distinction and keyword
 * spans. The browser receives inert text only, never focus targets or
 * instructions that it could interpret as control or navigation events. */
export function guideRows(raw, identify, bridge = false) {
  const rows = [];
  for (const line of battleLines(raw)) {
    if (!line || line.startsWith('//')) continue;
    const tag = /^\[([\w.]+)[^\]]*\]\s*(.*)$/i.exec(line);
    assert.ok(tag, 'Malformed prologue line');
    const name = tag[1].toLowerCase(), body = tag[2].trim();
    if (name === 'header') continue;
    if (!body) {
      assert.ok((bridge ? ['character','blocker','skiptothis','startbattle','tutorial'] :
        ['battle.pause','battle.unlockfunction','battle.ensuremincost','battle.ensureminsp','inputblocker','delay'])
        .includes(name), 'Unexpected empty guide command ' + name);
      continue;
    }
    assert.ok(bridge ? name === 'name' : name === 'popupdialog' || name === 'tutorial',
      'Unexpected guide command ' + name);
    const [row] = transcript(line, identify);
    const runs = body.split(/<@tu\.kw>([^<>]+)<\/>/gi);
    assert.ok(row?.speaker && runs.join('') === row.text && !/[<>\\]/.test(row.text));
    rows.push({ speaker:row.speaker, runs, ...(name === 'tutorial' && { instruction:true }) });
  }
  return rows;
}

export function guideLanguage(input, paths, language) {
  const avatars = JSON.parse(input.read('story/story_variables.json')), characters = input.table('character');
  const identify = head => {
    const id = avatars[head?.slice(1)];
    assert.ok(head === '$avatar_amiya' && id === 'char_002_amiya' ||
      head === '$avatar_doberm' && id === 'char_130_doberm');
    return characters[id].name;
  };
  const scripts = input.scripts([entry, resume, ...Object.values(paths).flat()]);
  verifyStart(scripts.get(entry),'guide_01');
  for (const key of [after, restart]) verifyStart(scripts.get(key),'guide_02');
  assert.ok(battleLines(scripts.get(resume)).some(line => /^\[GotoPage\(dest="home"\)\]$/i.test(line)));
  const groups = {};
  for (const [group, keys] of Object.entries(paths)) {
    groups[group] = keys.map(key => ({
      path:key, oid:input.index.get('story/' + key + '.txt'),
      rows:guideRows(scripts.get(key), identify, key === after || key === restart),
    }));
  }
  return { version:1, revision, language, groups };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const [repo, levels, pack, option] = process.argv.slice(2);
  assert.ok(repo && levels && pack && (!option || option === '--check'),
    'Pass the pinned local game checkout, level checkout or -, and object pack or -');
  const en = battleSource(repo, levels, pack, 'en'), paths = guidePaths(en);
  const editions = {};
  let primary;
  for (const language of languages) {
    const input = language === 'en' ? en : battleSource(repo, levels, pack, language);
    const data = guideLanguage(input, paths, language);
    const files = Object.values(data.groups).flat();
    assert.deepEqual(files.map(part => part.rows.length), [4,14,5,7,1,3,3,12,2,2,3,3,2,1,3]);
    const layout = files.flatMap(p => p.rows.map(r => [!!r.instruction, r.runs.join('').includes('{@nickname}')]));
    if (!primary) primary = layout;
    else assert.deepEqual(layout, primary, 'Unexpected regional prologue layout');
    editions[language] = data;
  }
  const bytes = JSON.stringify({ version:1, revision, editions }) + '\n';
  const file = fileURLToPath(new URL('../../story-guide.json', import.meta.url));
  if (option === '--check') assert.ok(fs.readFileSync(file, 'utf8') === bytes, 'Stale guide projection');
  else fs.writeFileSync(file, bytes);
  console.log({ languages:languages.length, rows:primary.length, bytes:Buffer.byteLength(bytes),
    sha256:createHash('sha256').update(bytes).digest('hex') });
}
