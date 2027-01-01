/** Offline, text-only stage transcripts. This index is deliberately separate
 * from numbered Story sections and cannot renumber progress or bookmarks. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const revision = '40b8daff438a09f3b560b807a8b1c69f16545fda';
const languages = ['en', 'jp', 'kr', 'cn', 'tw'];
const git = (args, input) => execFileSync('git', args, {
  input, maxBuffer:64 * 1024 * 1024, env:{ ...process.env, GIT_NO_LAZY_FETCH:'1' },
});
const normalize = name => name?.replaceAll('\\', '/').toLowerCase().replace(/\.txt$/, '');
const digest = bytes => createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');

// A sparse EN checkout, a second checkout with most level files and a local
// pack of missing source blobs are all optional storage arrangements. Every
// file must still match the object ID in the same immutable regional tree.
function source(repo, levels, pack, language) {
  const prefix = language + '/gamedata/';
  const raw = git(['-C', repo, 'ls-tree', '-r', '--format=%(objectname) %(path)', revision, '--', prefix]);
  const index = new Map(raw.toString('utf8').trim().split('\n')
    .map(line => [line.slice(41 + prefix.length), line.slice(0, 40)]));
  const gitDir = pack && pack !== '-' ? ['--git-dir=' + pack] : ['-C', repo];
  function read(name) {
    const id = index.get(name);
    assert.ok(id && /^[a-f0-9]{40}$/.test(id), 'No source for ' + prefix + name);
    const candidates = [path.join(repo, prefix, name)];
    if (name.startsWith('levels/') && levels !== '-') candidates.push(path.join(levels, prefix, name));
    if (language !== 'en') candidates.push(path.join(repo, 'en/gamedata', name));
    for (const file of candidates) {
      if (!fs.existsSync(file)) continue;
      const bytes = fs.readFileSync(file);
      if (digest(bytes) === id) return bytes.toString('utf8');
    }
    const bytes = git([...gitDir, 'cat-file', 'blob', id]);
    assert.equal(digest(bytes), id, 'Wrong source for ' + name);
    return bytes.toString('utf8');
  }
  function scripts(names) {
    const file = key => 'story/' + key + '.txt';
    if (language === 'en') return new Map(names.map(key => [key, read(file(key))]));
    const hashes = names.map(key => index.get(file(key)));
    assert.ok(hashes.every(hash => hash && /^[a-f0-9]{40}$/.test(hash)));
    const buffer = git([...gitDir, 'cat-file', '--batch'], hashes.join('\n') + '\n');
    let cursor = 0;
    const result = new Map(names.map((key, i) => {
      const start = buffer.indexOf(10, cursor) + 1;
      const [hash, type, size] = buffer.toString('ascii', cursor, start - 1).split(' ');
      assert.ok(hash === hashes[i] && type === 'blob' && Number(size) > 0, 'Missing ' + key);
      cursor = start + Number(size) + 1;
      const bytes = buffer.subarray(start, cursor - 1);
      assert.equal(digest(bytes), hash, 'Incorrect regional script ' + key);
      return [key, bytes.toString('utf8')];
    }));
    assert.equal(cursor, buffer.length);
    return result;
  }
  return { index, read, scripts, table:name => JSON.parse(read('excel/' + name + '_table.json')) };
}

/** A gameplay description and an unlock prerequisite do not establish a
 * dialogue. Accept only calls in the stage's own ordered actions and boards. */
export function levelScripts(level, isScript) {
  const before = [], during = [], after = [];
  function board(items) {
    for (const { key, valueStr } of Object.values(items ?? {})) {
      const text = normalize(valueStr);
      if (!text || !isScript(text)) continue;
      if (key === 'dialog_before_battle') before.push(text);
      else if (key === 'dialog_after_battle') after.push(text);
      else if (key === 'story') during.push(text);
      else throw Error('Unexpected story board key ' + key);
    }
  }
  board(level.options?.configBlackBoard);
  for (const rune of Object.values(level.runes ?? {})) board(rune.blackboard);
  for (const wave of Object.values(level.waves ?? {})) for (const fragment of Object.values(wave.fragments ?? {})) {
    for (const action of Object.values(fragment.actions ?? {})) {
      if (action.actionType !== 'STORY' && action.actionType !== 'DIALOG') continue;
      const text = normalize(action.key);
      if (text && isScript(text)) during.push(text);
    }
  }
  return [...before, ...during, ...after];
}

function stageOwners(en, chapters) {
  const required = new Map(), zones = new Map();
  const review = en.table('story_review'), zoneTable = en.table('zone').zones;
  for (const [id, chapter] of Object.entries(review)) {
    if (!Object.hasOwn(chapters, id)) continue;
    if (id.startsWith('main_')) for (const [zone, row] of Object.entries(zoneTable)) {
      if (/^act\d+mainss_zone/.test(zone) && row.zoneNameFirst === chapter.name) zones.set(zone, id);
    }
    for (const entry of chapter.infoUnlockDatas) for (const gate of Object.values(entry.requiredStages ?? {})) {
      if (!required.has(gate.stageId)) required.set(gate.stageId, new Set());
      required.get(gate.stageId).add(id);
    }
  }
  return stage => [...new Set([...(required.get(stage.stageId) ?? []),
    stage.zoneId.split('_zone')[0], zones.get(stage.zoneId), normalize(stage.levelId)?.split('/')[1],
  ].filter(id => Object.hasOwn(chapters, id)))];
}

function stageList(en) {
  const chapters = JSON.parse(fs.readFileSync(path.join(root, '../source/data/story-chapters.json'))).chapters;
  const owner = stageOwners(en, chapters);
  const isScript = key => en.index.has('story/' + key + '.txt');
  const storyOnly = new Map();
  for (const [raw, record] of Object.entries(en.table('story'))) {
    const key = normalize(raw);
    if (record.disabled || record.trigger?.type !== 'CUSTOM_OPERATION' || record.trigger.key !== null ||
        !/^(?:obt\/tutorial\/level\/|activities\/[^/]+\/tutorial_)/.test(key) || !isScript(key)) continue;
    const gates = Object.values(record.condition.requiredStages ?? {});
    // A prerequisite can be the preceding stage. In particular the AVG
    // invoked by the 17-18 terminal lists 17-17 as its unlock condition.
    if (gates.length === 1 && key.split('/').at(-1).replace(/^tutorial_/, '') === gates[0].stageId) {
      assert.ok(!storyOnly.has(gates[0].stageId));
      storyOnly.set(gates[0].stageId, key);
    }
  }
  const stages = [], seen = new Map(), cursor = new Map();
  for (const stage of Object.values(en.table('stage').stages)) {
    const { stageId, code, name:title } = stage;
    const owners = owner(stage);
    if (!owners.length) continue;
    const id = owners[0];
    const anchor = chapters[id].find(row => row[1] === code || (!row[1] && row[2] === code));
    if (anchor && code && owners.length === 1) cursor.set(id, anchor[0]);
    if (!stage.levelId) continue;
    const level = normalize(stage.levelId);
    const name = 'levels/' + level + '.json';
    if (!en.index.has(name)) continue;
    if (seen.has(level)) {
      const prior = seen.get(level);
      if (prior) assert.deepEqual([code, title], [prior.code, prior.title], 'Ambiguous level ' + level);
      continue;
    }
    const detail = JSON.parse(en.read(name));
    const paths = levelScripts(detail, isScript);
    let source = 'level';
    if (!paths.length && storyOnly.has(stageId)) {
      paths.push(storyOnly.get(stageId));
      source = 'story';
    }
    if (stageId === 'main_14-10') {
      // The level has no ordinary DIALOG action. The published 14-11
      // operation tables corroborate these four lines in order. Bind
      // only this verified level and pair, never a filename convention.
      assert.deepEqual([owners, code, title, level, anchor, paths], [['main_14'], '14-11', 'Of Heroes',
        'obt/main/level_main_14-10', [20, '14-11', 'Of Heroes', 'before'], []]);
      assert.ok(detail.predefines.characterInsts.some(row => row.inst.characterKey === 'char_4133_logos'));
      assert.ok(detail.enemyDbRefs.some(row => row.id === 'enemy_1555_lrking'));
      assert.ok(detail.enemyDbRefs.some(row => row.id === 'enemy_1427_lrnazg_2'));
      paths.push('obt/tutorial/level/main_14-10_a', 'obt/tutorial/level/main_14-10_b');
      assert.deepEqual(paths.map(key => en.index.get('story/' + key + '.txt')),
        ['9dbb3334064cdec0a81defb96536ccc3b0d662d3', 'bb2d7467efcdf19f800b93081c7b06d7923c9d14']);
      source = '14-11';
    }
    if (stageId === 'act33side_09') {
      // BB-9 has one additional Theresa speech between the final two
      // wave messages. All 17 lines match the published operation order.
      assert.deepEqual([owners, code, title, level, anchor], [['act33side'], 'BB-9', 'The Dust Has Settled',
        'activities/act33side/level_act33side_09', [18, 'BB-9', 'The Dust Has Settled', 'before']]);
      assert.ok(detail.enemyDbRefs.some(row => row.id === 'enemy_3006_tersia'));
      const stem = 'activities/act33side/level/act33side_09_';
      assert.deepEqual(paths, ['a1','a2','b','c','d','e','f'].map(key => stem + key));
      assert.equal(en.index.get('story/' + stem + 's.txt'), '31082414e5c09848ad02a73591cc2949797fd300');
      paths.splice(6, 0, stem + 's');
      source = 'BB-9';
    }
    if (stageId === 'act49side_11') {
      // The TA-11 level has no ordinary DIALOG action. Its indexed Timo
      // transcript matches the ordered lines of this exact file.
      assert.deepEqual([owners, code, title, level, anchor, paths], [['act49side'], 'TA-11', 'Eternal Cycle',
        'activities/act49side/level_act49side_11', [22, 'TA-11', 'Eternal Cycle', 'before'], []]);
      assert.ok(detail.predefines.tokenInsts.some(row => row.inst.characterKey === 'trap_330_ycwang'));
      assert.ok(detail.enemyDbRefs.some(row => row.id === 'enemy_3014_wangw'));
      const key = 'activities/act49side/level/act49side_11_a';
      assert.equal(en.index.get('story/' + key + '.txt'), '23ae3953d25073313df69271c0b9f47ddb0099bb');
      paths.push(key);
      source = 'TA-11';
    }
    if (!paths.length) { seen.set(level, null); continue; }
    assert.equal(owners.length, 1, 'Check competing chapter owners ' + stageId);
    assert.ok(code && title, 'Missing stage label ' + stageId);
    if (stageId === 'tr_06') {
      // All four closing lines match the indexed TR-6 transcript in
      // order at /main/chapter-0/tr-6-battle, confirmed 2027-01-01.
      assert.deepEqual(paths, ['obt/tutorial/training/training_6_a', 'obt/tutorial/training/training_6_b']);
      paths.push('obt/tutorial/training/training_6_c');
      source = 'tr6';
    }
    assert.equal(new Set(paths).size, paths.length);
    // Keep the published address of the preceding stage or introduction
    // solely as a placement hint. It is never an ID for this transcript.
    const intro = chapters[id].findLast(slot => slot[3] === 'intro' || slot[2] === 'Intro' || /-ST-1$/.test(slot[1]));
    const row = { id, stageId, code, title, anchor:cursor.get(id) ?? intro?.[0] ?? null, level, source, paths };
    seen.set(level, row);
    stages.push(row);
  }
  return stages;
}

// Aliases are explicit. Never convert an avatar's file name to a person's
// name, infer a speaker from a line of text or invent a People link.
const aliases = {
  char_340_shwazr6:'char_340_shwaz', npc_105_emperor:'trap_035_emperor',
  npc_052_ines:'char_4087_ines', npc_113_cqbw:'char_113_cqbw', npc_003_kalts:'char_003_kalts',
  char_1001_amiya2:'char_002_amiya', char_010_chen2:'char_010_chen', avg_npc_407:'char_112_siege',
  char_017_huang2:'char_017_huang',
};
const attr = (raw, key) => new RegExp('\\b' + key + '\\s*=\\s*"([^"]*)"', 'i').exec(raw)?.[1];
const strip = text => text.replace(/<(?:@ttu?\.(?:kw|imp)|@tu\.(?:kw|imp)|\/|\/?i|color=#[a-f0-9]+|\/color)>/gi, '').trim();
// Only join the immediate next physical line. An empty continuation in
// TR-28 must not consume the following game action as visible text.
const split = raw => raw.replace(/^\uFEFF/, '').replace(/[ \t]*\\[ \t]*\r?\n[ \t]*/g, ' ').split(/\r?\n/).map(line => line.trim());

export { source as battleSource, split as battleLines };

function speakers(input, scripts) {
  const avatars = JSON.parse(input.read('story/story_variables.json'));
  const names = Object.fromEntries(Object.entries(input.table('character')).map(([key, value]) => [key, value.name]));
  // A named utterance with the exact same avatar ID can supply a localized
  // NPC label. Ambiguous aliases remain anonymous.
  const byAvatar = new Map();
  for (const raw of scripts.values()) for (const line of split(raw)) {
    if (!/^\[name=/i.test(line)) continue;
    const id = attr(line, 'avatarId'), label = attr(line, 'name');
    if (!id || !label || /[?？]/.test(label)) continue;
    if (!byAvatar.has(id)) byAvatar.set(id, new Set());
    byAvatar.get(id).add(label);
  }
  const cast = [...input.read('story/activities/act5d0/level_act5d0_ex01_end.txt').matchAll(/\[name="([^"]+)"\]/gi)];
  assert.equal(cast.length, 133);
  names.npc_111_mousek = cast[2][1];
  return head => {
    if (!head) return;
    const id = head.startsWith('$') ? avatars[head.slice(1)] : head;
    if (!id || id === 'system_100_mys') return;
    const exact = byAvatar.get(id);
    return names[id] ?? names[aliases[id]] ?? (exact?.size === 1 ? [...exact][0] : undefined);
  };
}

/** The only choices in this batch rejoin immediately. Require all authored
 * values at the very next predicate. A future split must be handled before
 * its text can be imported, never combined into a single route. */
export function transcript(raw, identify) {
  const rows = [];
  let pending;
  for (const line of split(raw)) {
    if (!line || line.startsWith('//')) continue;
    const tag = /^\[(\w+)[^\]]*\]\s*(.*)$/.exec(line);
    const command = tag?.[1].toLowerCase() ?? 'plain';
    const body = strip(tag?.[2] ?? line);
    if (command === 'predicate') {
      assert.ok(pending);
      assert.equal(attr(line, 'references'), pending);
      pending = undefined;
      continue;
    }
    if (command === 'header' || (!body && command !== 'decision')) continue;
    assert.equal(pending, undefined, 'Branch text before a common predicate');
    if (command === 'decision') {
      const labels = attr(line, 'options').split(';').map(strip);
      pending = attr(line, 'values');
      const values = pending.split(';');
      assert.equal(labels.length, values.length);
      assert.ok(labels.every(Boolean) && values.every(Boolean) && new Set(values).size === values.length);
      rows.push({ choices:values.map((value, i) => ({ value, label:labels[i] })) });
      continue;
    }
    assert.ok(['name', 'popupdialog', 'tutorial', 'avatarid', 'isavatarright', 'plain'].includes(command),
      'Unknown visible command ' + command);
    assert.ok(!/^\[[a-z][\w.]*(?:\(|=|\])/i.test(body) && body !== '\\' && !/<@/.test(body),
      'Malformed battle text ' + body.slice(0, 36));
    const speaker = command === 'name' ? attr(line, 'name')?.trim() || undefined :
      ['popupdialog', 'tutorial'].includes(command) ? identify(attr(line, 'dialogHead')) : undefined;
    rows.push({ speaker, text:body });
  }
  assert.equal(pending, undefined);
  return rows;
}

// The primary tree contains the BW operation metadata but omits all of
// its level and dialogue files. These mirrors retain the original assets.
// Require the exact level, trigger sequence and both files for an edition.
const bwArchive = 'e51a17c62db332f19f1b031095c3cd6d2472d5c4';
const bwChinese = 'c9e02612fd2129653135c27b6e4409440caf14cf';
const bwTaiwan = '4fca9d4bb1fe0e7594e3004b9bb7326a19939ffc';
const bwFiles = {
  en:[bwArchive, 'gamedata/en_US', 'e48fbab6a1575eebaa594f59de9dc2a459ca236b', '9aa20bcb496c540f215a225e31abada34f89060b'],
  jp:[bwArchive, 'gamedata/ja_JP', 'a4bf24ac05e01e4c308f13f667afbb4aa6e422b3', 'fbe4ca8761d4afd57463c5379bea39765f55ebb6'],
  kr:[bwArchive, 'gamedata/ko_KR', '9fbc5e93189fb61dcbc4f4a4843fa7adc53a5a7e', '055c672d4493ebc691d9bd9f014733597472cfb6'],
  cn:[bwChinese, 'zh_CN/gamedata', 'a2a1c6adcd36a4bebfe9d7131c35f56f37238397', '084c2877d713aadc6984ddc28c39fccf565ba190'],
  tw:[bwTaiwan, 'zh_TW/gamedata', '5558af766300f4ee8bc49a4137dc771575992d0f', 'e331024bfdaca8ca7cb28a4de8809a1e8d12feb2'],
};
function checkedArchive(directory, file, oid) {
  const bytes = fs.readFileSync(path.join(directory, file));
  assert.equal(digest(bytes), oid, 'Wrong archived source ' + file);
  return bytes.toString('utf8').replace(/^\uFEFF/, '');
}

export function archivedStage(en, directory) {
  const { stageId, zoneId, code, name:title, levelId } = en.table('stage').stages.act13mini_s01;
  const level = normalize(levelId);
  assert.deepEqual([stageId, zoneId, code, title, level], ['act13mini_s01', 'act13mini_zone1',
    'BW-S-1', 'Protect Ah Gen', 'activities/act13mini/level_act13mini_sub-1-1']);
  assert.ok(!en.index.has('levels/' + level + '.json'));
  // Both archived levels independently call the same scripts. Require
  // matching wave and fragment indices before accepting either locale.
  const paths = ['activities/act13mini/level/act13mini_sub1-1_a', 'activities/act13mini/level/act13mini_sub1-1_b'];
  for (const [language, oid] of [['cn','d4d79b706ab3c54c43b1ef35d40e910379bcf6c4'],
    ['tw','7b1a6e9fa71d4229b3f45b6faf520122baf61d6e']]) {
    const [commit, locale] = bwFiles[language];
    const raw = checkedArchive(directory, commit + '/' + locale + '/levels/' + level + '.json', oid);
    const calls = JSON.parse(raw).waves.flatMap((wave, w) => wave.fragments.flatMap((fragment, f) =>
      fragment.actions.filter(action => action.actionType === 2).map(action => [w, f, action.key])));
    assert.deepEqual(calls, [[0,2,paths[0]], [0,5,paths[1]]]);
  }
  const book = en.table('story_review').act13mini.infoUnlockDatas;
  assert.deepEqual(book.map(item => item.storyTxt), [1,2,3,4,5,6].map(i => 'activities/act13mini/level_act13mini_st0' + i));
  // Timo ends this vignette with Chill Out, eight battle-only entries
  // and the BW-S-1 dialogue. The last numbered story remains position 5.
  assert.equal(book[5].storyName, 'Chill Out');
  return { stageId, code, title, anchor:5, source:'BW-S-1', level, paths };
}

function archiveTranscript(stage, directory, language, identify, input) {
  const [archiveRevision, locale, ...hashes] = bwFiles[language];
  const { paths, ...header } = stage;
  const parts = paths.map((key, i) => {
    assert.ok(!input.index.has('story/' + key + '.txt'));
    const raw = checkedArchive(directory, archiveRevision + '/' + locale + '/story/' + key + '.txt', hashes[i]);
    const rows = transcript(raw, identify);
    assert.equal(rows.length, i === 0 ? 3 : 2);
    assert.ok(rows.every(row => row.speaker && row.text));
    return { path:key, archiveRevision, oid:hashes[i], rows };
  });
  return { ...header, parts };
}

function compile(input, stages, language, archive, bw) {
  const requested = stages.flatMap(stage => stage.paths);
  assert.equal(new Set(requested).size, requested.length, 'Duplicate stage binding');
  const scripts = input.scripts(requested);
  const identify = speakers(input, scripts);
  const chapters = {};
  for (const { id, paths, ...stage } of stages) {
    const parts = paths.flatMap(key => {
      const rows = transcript(scripts.get(key), identify);
      return rows.length ? [{ path:key, oid:input.index.get('story/' + key + '.txt'), rows }] : [];
    });
    if (stage.source === '14-11') assert.deepEqual(parts.map(part => part.rows.length), [1,3]);
    if (stage.source === 'BB-9') assert.deepEqual(parts.map(part => part.rows.length), [2,4,2,3,2,3,1]);
    if (stage.source === 'TA-11') assert.deepEqual(parts.map(part => part.rows.length), [25]);
    if (parts.length) (chapters[id] ??= []).push({ ...stage, parts });
  }
  assert.ok(!chapters.act13mini);
  // The NPC portrait is followed by an explicitly named Ink Spirit
  // line in each matching region's Invitation to Wine 04 before-story.
  const reference = input.read('story/activities/act15side/level_act15side_04_beg.txt');
  const spirit = /\[Character\(name="avg_npc_143#1",[^\]]+\]\s*\[delay\([^\]]+\]\s*\[name="([^"]+)"\]/i.exec(reference);
  assert.ok(spirit && JSON.parse(input.read('story/story_variables.json')).avatar_spsbr === 'npc_143');
  const name = head => head === '$avatar_spsbr' ? spirit[1] : identify(head);
  chapters.act13mini = [archiveTranscript(bw, archive, language, name, input)];
  return { version:1, revision, language, chapters };
}

export function structure(data) {
  return Object.fromEntries(Object.entries(data.chapters).map(([id, stages]) => [id, stages.map(({ parts, ...stage }) =>
    ({ ...stage, parts:parts.map(({ path, rows }) => [path, rows.map(row => row.choices?.map(option => option.value) ?? 'line')]) }))]));
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const [repo, levels, pack, archive, option] = process.argv.slice(2);
  assert.ok(repo && levels && pack && archive && !archive.startsWith('--') && (!option || option === '--check'),
    'Pass the source checkout, level checkout or -, object pack or -, and archived game text folder');
  const en = source(repo, levels, pack, 'en');
  const bw = archivedStage(en, archive);
  const stages = stageList(en);
  const directory = path.join(root, 'story-battle');
  if (option !== '--check') fs.mkdirSync(directory, { recursive:true });
  let primary;
  for (const language of languages) {
    const data = compile(language === 'en' ? en : source(repo, levels, pack, language), stages, language, archive, bw);
    const shape = structure(data);
    if (!primary) primary = shape;
    else assert.deepEqual(shape, primary, 'Battle scripts must retain the English stage and choice addresses');
    const bytes = JSON.stringify(data) + '\n';
    const file = path.join(directory, language + '.json');
    if (option === '--check') assert.equal(fs.readFileSync(file, 'utf8'), bytes);
    else fs.writeFileSync(file, bytes);
    const entries = Object.values(data.chapters).flat(), parts = entries.flatMap(stage => stage.parts);
    const rows = parts.flatMap(part => part.rows);
    console.log(language, { chapters:Object.keys(data.chapters).length, stages:entries.length, parts:parts.length,
      rows:rows.length, named:rows.filter(row => row.speaker).length, choices:rows.filter(row => row.choices).length,
      bytes:Buffer.byteLength(bytes), sha256:createHash('sha256').update(bytes).digest('hex') });
  }
}
