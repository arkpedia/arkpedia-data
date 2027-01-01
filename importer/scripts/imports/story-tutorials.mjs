/** Optional story-linked minigame tutorials. Keep level actions out of the
 * projection and never insert them as progress-bearing Story sections. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { battleLines, battleSource, levelScripts, transcript } from './story-battle.mjs';

const revision = '40b8daff438a09f3b560b807a8b1c69f16545fda';
const titles = ['act3fun_01','act3fun_03','act4fun_tr01'];
const bindings = [
  ['act3fun_guide_01_a','act3fun_guide_01_b'],
  ['act3fun_guide_03'],
  [...'abcde'].map(c => 'training_act4fun_01_' + c),
];

/** The activity table owns these stages. They do not appear in the
 * ordinary stage table, and the story table alone omits UO-TR-1. */
export function tutorialPaths(en) {
  const stages = en.table('activity').actFunData.stages;
  return titles.map((id, index) => {
    const chapter = id.split('_')[0];
    const level = 'activities/' + chapter + '/level_' + id;
    const row = stages[id];
    assert.deepEqual([row.stageId, row.levelId.toLowerCase(), row.code],
      [id, level, ['BF-1','BF-3','UO-TR-1'][index]]);
    const paths = levelScripts(JSON.parse(en.read('levels/' + level + '.json')), () => true);
    assert.deepEqual(paths, bindings[index].map(name => 'activities/' + chapter + '/training/' + name));
    return { id, chapter, level, paths };
  });
}

export function tutorialRows(raw, identify) {
  const lines = [];
  for (const line of battleLines(raw)) {
    if (!line || line.startsWith('//') || /^\[header\b/i.test(line)) continue;
    const tag = /^\[([\w.]+)[^\]]*\]\s*(.*)$/.exec(line);
    assert.ok(tag, 'Malformed activity tutorial command');
    if (!tag[2]) continue;
    const kind = tag[1].toLowerCase();
    assert.ok(kind === 'tutorial' || kind === 'popupdialog', 'Unexpected activity dialogue command ' + kind);
    const [row] = transcript(line, identify);
    assert.ok(row?.speaker && row.text && !/[<>\\]|\{@/.test(row.text), 'Invalid activity dialogue');
    lines.push({ ...row, ...(kind === 'tutorial' && { instruction:true }) });
  }
  return lines;
}

export function tutorialLanguage(input, stages, language) {
  const activity = input.table('activity').actFunData.stages;
  const avatars = JSON.parse(input.read('story/story_variables.json'));
  const chars = input.table('character');
  const ending = 'activities/act3fun/level_act3fun_03_end';
  const scripts = input.scripts([ending, ...stages.flatMap(stage => stage.paths)]);
  // The first two heads are alternate portraits. Verify the corresponding
  // named speakers in the same edition of the BF-3 ending before use.
  const labels = battleLines(scripts.get(ending));
  const speakers = new Map();
  const cast = [
    ['avatar_peacok_fool','avg_npc_380_1','char_159_peacok','avg_npc_380_1'],
    ['avatar_closure','npc_007_closure','char_4228_closur','char_007_closre_1'],
    ['avatar_cammou','char_328_cammou','char_328_cammou'],
    ['avatar_ulika','char_4091_ulika','char_4091_ulika'],
  ];
  for (const [head, expected, id, portrait] of cast) {
    assert.equal(avatars[head], expected);
    const name = chars[id].name;
    if (portrait) assert.ok(labels.some((line,i) =>
      line === '[Character(name="' + portrait + '")]' && labels[i + 1]?.startsWith('[name="' + name + '"]')));
    speakers.set('$' + head, name);
  }
  const chapters = { act3fun:{ guide:[] }, act4fun:{ guide:[] } };
  for (const { id, chapter, level, paths } of stages) {
    const row = activity[id];
    assert.ok(row.stageId === id && row.levelId.toLowerCase() === level && row.name && row.code);
    for (const key of paths) {
      const lines = tutorialRows(scripts.get(key), head => speakers.get(head));
      chapters[chapter].guide.push({ id:path.basename(key), title:row.code + ' · ' + row.name, lines });
    }
  }
  return { version:1, revision, language, chapters };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const [repo, levels, pack, option] = process.argv.slice(2);
  assert.ok(repo && levels && pack && (!option || option === '--check'),
    'Pass the pinned local game checkout, level checkout or -, and object pack or -');
  const en = battleSource(repo, levels, pack, 'en'), stages = tutorialPaths(en);
  const directory = fileURLToPath(new URL('../../story-tutorials', import.meta.url));
  const output = new Map();
  let primary;
  for (const language of ['en','jp','kr','cn','tw']) {
    const input = language === 'en' ? en : battleSource(repo, levels, pack, language);
    const data = tutorialLanguage(input, stages, language);
    const rows = Object.values(data.chapters).flatMap(chapter => chapter.guide);
    assert.deepEqual(rows.map(row => row.lines.length), [19,5,4,8,2,6,3,6]);
    const layout = rows.flatMap(row => row.lines.map(line => !!line.instruction));
    if (primary) assert.deepEqual(layout, primary);
    else primary = layout;
    const bytes = JSON.stringify(data) + '\n';
    assert.ok(Buffer.byteLength(bytes) <= 32 * 1024);
    output.set(path.join(directory,language + '.json'),bytes);
    console.log(language, layout.length, Buffer.byteLength(bytes), createHash('sha256').update(bytes).digest('hex'));
  }
  if (!option) fs.mkdirSync(directory, { recursive:true });
  for (const [file, bytes] of output) {
    if (option === '--check') assert.ok(fs.readFileSync(file, 'utf8') === bytes, 'Stale tutorial ' + file);
    else fs.writeFileSync(file, bytes);
  }
}
