/** Compile opt-in text for the English catalogue supplement only.
 * All source lookups are offline at a fixed Git tree, with lazy fetch disabled. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chatLines, popupLines } from './story-catalogue-supplement.mjs';

const folder = fileURLToPath(new URL('../../', import.meta.url));
const version = '40b8daff438a09f3b560b807a8b1c69f16545fda';
const primary = 'f354962b9f7efd446988d5656224ea81d3c688a6a8d11cb2c922ecc750a5a558';
const locales = ['jp', 'kr', 'cn', 'tw'];
const absentTW = ['uniequip_002_aphris', 'uniequip_002_mcnist', 'uniequip_003_blaze2', 'uniequip_003_reed2'];
const archiveRevision = '0d714c5426d7f3d947607122eab688fa72d5f4eb';
const archiveLocale = { jp:'ja_JP', kr:'ko_KR' };
// The same historical YoStar client as these five English sections for
// JP and KR. CN and TW preserve matching scripts in their own archives.
const archiveDigests = {
  'activities/act1sandbox/level_act1sandbox_entry': {
    cn:'eb67986dbe2af0f28f9a18307a2e976daaddfd806e5c50a157e254b20a7606ee',
    tw:'d4f0478dba6110dca67c33358458da0cc70ae35c641d37279da974094f69cc52',
    jp:'c451137b4d468df4cd190a7ad6b6b0c49db26bab10e9b3d8a0a22ed9f88f574f',
    kr:'9341da43188797811d2973c6b21095104bb95ee1fd24ab49d94c0e061130cddb',
  },
  'activities/act1sandbox/level_act1sandbox_ending_1': {
    cn:'73c49d0430b19d8f0cb35846ad431c5e9f9c893292c0785287df10a86540c797',
    tw:'53d02af4d39b1d80b77d4322ea64a029c6a27b443bfc80870aa696087b300bc5',
    jp:'9f0e9d24cd3a4b8b9ca737c57a3b617e8636fed974da758bf986a18a235fce39',
    kr:'e16f2ddc4ae2ac10c3b42970482067d9146722bec2fe33fde9b6f69c5b6edccb',
  },
  'activities/act1sandbox/level_act1sandbox_ending_2': {
    cn:'d20692599749d314c6ee94fad96a3a31d636961ddb2b7155a576425f08cac5b5',
    tw:'3f0a7234809aafbfebf5930b831142459c71084b1f349169cbfd006a72bde33d',
    jp:'fc374bbc2cadb539eccd2de50423277786e229f12f59de86eedd59b8af860ef8',
    kr:'f058f10cad1b853da54d388520293e3a737da8c08f9002280cd506b0ffe68677',
  },
  'activities/act1sandbox/level_act1sandbox_ending_3': {
    cn:'664283e3c24e8dd12733d8ccd67f8e0be2cad87f640fe235a5ac42f505bf6a30',
    tw:'03d0728344f49dadfef3fd85079f255640ad7483b52eaf5a3cbc2b4ecc8c748b',
    jp:'dddc9ed19ce90986dba4f887416ba981b79d391ff0d911786cd333afb87e066d',
    kr:'37cc616a1aee46038a176d959a1da85b83b11ee30121b8affafb6d0e9ee8fcaa',
  },
  'activities/act17d1/level_act17d1_entry': {
    cn:'c31f08298ee9383db2ad0a580c1485123454a2e1fc298306a3e8e3b23cfcdec4',
    tw:'f849dfb7318e582fdab1647866a7d6b81e014fe812474f77064670cfb02ec51e',
    jp:'d1537ee7a00f33d615efa9798e979a41df6f630a583c01f8f04cd21eeb7a816e',
    kr:'059b6572053d8e4a88ea1760995a068043ecf13f0c141ea397899703725a934b',
  },
};

const miniRevision = 'e51a17c62db332f19f1b031095c3cd6d2472d5c4';
const archiveChina = 'c9e02612fd2129653135c27b6e4409440caf14cf';
// The TW collaboration scripts were removed after the event. The original
// zh_TW client in aelurum/ArknightsGameData also includes its review table.
const archiveTaiwan = '4fca9d4bb1fe0e7594e3004b9bb7326a19939ffc';
const miniDigests = {
  tw:[
    '3a450f463cdad752274dfc402f18b652ee35f7d156ce9559d6edcb55702bcfc8',
    '7e201002cfe015f52c840a1b44bbbe5741e95d314044c4e760dfa6d56d047b95',
    '6d7fee5248274a408e1c20a5794d25824005892b31f587fdb77278b43b128c62',
    '57e2ea3091fb378b1f5311abca94de7836b83f4cc5a2c4622451726f650292c8',
    '363ce1b282a2b35b0ad8ab54950015fcd3cdd0b63fe5faab5d3a9996bbdc813a',
    '95e76cfa3b86c45459c28e59b1dbb9aeece0bea242f19712a2c68466463bcb24',
  ],
  jp:[
    'cc1fc074245fa016d65a18313eda9417d29e30d0edde8651cb18edfe33b4d172',
    'a6bea30cf1a7ab77c8c8d62ed3cf6045bc281ad1a632d5315b12404305615f73',
    '4c8c658403b3c2687a4e18635f29e0cf47f6b7740d22b271e27e2b8da4b5243c',
    '95d78e3e91656d23ec951538e6d95c4e58e988527a21089c9df026d8c6c7fddf',
    '44d06cd9aa67e6efcb80674e23ef348322e26fe0ba7de19d44ad3c58a7217d34',
    '7094cbd56c0868b290598d9764c95e94970bd91d38155eea58d499d9316d1f8a',
  ],
  kr:[
    '23543a71df00b3b99facd4c1a9784041cfe4ef067ff5949b8e6eeb86032d6afa',
    'c89179781c87f98a30b91e9cb9b2cec818501109b6c51bad8ade39717330d07b',
    'ae8ebb7d526da5ed2f7ffd4d3915af91fbdbad44a135aa6c8e36fcc0125f6b26',
    'e803e12b7c7b5b5a1990f0132f2161d3fdc7fd42f84f53c1e6b37bbda2042eb5',
    '3fafe0a47047e466787b52d7a8cfed4d548679b297a52e337159b2a13c5af1f0',
    '0fb74dd98a857148f3649ee0932798ed04eaa774ce3a12df0d63332744fea0ce',
  ],
  cn:[
    'd4627b79f02a1aa7bb2789a2984f495c119b4405ab4d8aa21b50aeafc0426416',
    'de8dd76f8ba0f56eca056c09a594861ce598bd789155beb2bb3ef8e61f9b830a',
    'a310f4d5855e14d6c04006e2980039eb817e263edb6f2d909ab9cf4042e2b08c',
    '949ad6b4601f47769ef74b99590aa7036e878f8bf55b9e59054633ba3753927f',
    'e9395f329478215874ba777f0adfc7c5b7e8d35347dc3453b40fdbad983a2302',
    '7eece87209b0571774fee2367b5b96a15a9bf2455d7a82c9e8ad5f31eaedba75',
  ],
};

export function archiveFiles(root, language) {
  const files = new Map();
  function add(folder, key, digest) {
    const file = path.join(root, folder, key + '.txt');
    const bytes = fs.readFileSync(file);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, 'Invalid archive ' + key);
    files.set(key, bytes.toString('utf8').replace(/^\uFEFF/, '').trim());
  }
  if (locales.includes(language)) {
    const directory = language === 'cn' ? archiveChina + '/zh_CN/gamedata/story' :
      language === 'tw' ? version + '/tw/gamedata/story' : path.join(archiveRevision, archiveLocale[language], 'gamedata/story');
    for (const [key, digest] of Object.entries(archiveDigests)) add(directory, key, digest[language]);
  }
  if (Object.hasOwn(miniDigests, language)) {
    const directory = language === 'cn' ? archiveChina + '/zh_CN/gamedata/story'
      : language === 'tw' ? archiveTaiwan + '/zh_TW/gamedata/story'
      : miniRevision + '/gamedata/' + archiveLocale[language] + '/story';
    if (language === 'tw') {
      const bytes = fs.readFileSync(path.join(root, directory, '../excel/story_review_table.json'));
      assert.equal(createHash('sha256').update(bytes).digest('hex'),
        '4828803a565703350c77ba7832ed0b3fb5832ae99e1aa0dd43a5ed446622b5c3');
      const book = JSON.parse(bytes).act13mini.infoUnlockDatas;
      assert.deepEqual(book.map(row => row.storyTxt), miniDigests.tw.map((_, i) =>
        'activities/act13mini/level_act13mini_st0' + (i + 1)));
    }
    for (const [i, digest] of miniDigests[language].entries()) {
      add(directory, 'activities/act13mini/level_act13mini_st0' + (i + 1), digest);
    }
  }
  return files;
}
const git = (args, input) => execFileSync('git', args, {
  input, maxBuffer:64 * 1024 * 1024, env:{ ...process.env, GIT_NO_LAZY_FETCH:'1' },
});

/** The separate object directory is optional when a full local checkout exists. */
export function regionFiles(repository, objects, language, paths) {
  assert.ok(locales.includes(language));
  const prefix = language + '/gamedata/';
  const list = git(['-C', repository, 'ls-tree', '-r', '--format=%(objectname) %(path)', version, '--', prefix]);
  const tree = new Map(list.toString('utf8').trim().split('\n').map(row => [row.slice(41 + prefix.length), row.slice(0, 40)]));
  const input = objects && objects !== '-' ? ['--git-dir=' + objects] : ['-C', repository];
  const oid = name => {
    const id = tree.get(name);
    assert.ok(id && /^[a-f0-9]{40}$/.test(id), 'No pinned source for ' + prefix + name);
    return id;
  };
  const names = [...new Set([...paths, 'activities/act21side/task/text_leave', 'activities/act5d0/level_act5d0_ex01_end'])];
  const hashes = names.map(key => oid('story/' + key + '.txt'));
  const buffer = git([...input, 'cat-file', '--batch'], hashes.join('\n') + '\n');
  let cursor = 0;
  const scripts = new Map(names.map((name, i) => {
    const start = buffer.indexOf(10, cursor) + 1;
    const [id, type, size] = buffer.toString('ascii', cursor, start - 1).split(' ');
    assert.ok(id === hashes[i] && type === 'blob' && Number(size) > 0, 'Missing verified text ' + name);
    cursor = start + Number(size) + 1;
    return [name, buffer.toString('utf8', start, cursor - 1).replace(/^\uFEFF/, '').trim()];
  }));
  assert.equal(cursor, buffer.length);
  return {
    table: name => JSON.parse(git([...input, 'cat-file', 'blob', oid('excel/' + name + '_table.json')]).toString('utf8')),
    script: name => {
      assert.ok(scripts.has(name), 'Unexpected script ' + name);
      return scripts.get(name);
    },
  };
}

function context({ table, script }) {
  const activity = table('activity');
  const actors = Object.fromEntries(Object.entries(table('character')).map(([id, actor]) => [id, actor.name]));
  const equip = table('uniequip').equipDict;
  const interviews = new Map(Object.values(activity.activity.TYPE_ACT29SIDE.act29side.investDataMap)
    .map(row => [row.storyId.toLowerCase(), row.investNpcName]));
  const story = activity.siracusaData;
  const names = {};
  for (const card of Object.values(story.charCardMap)) {
    const head = card.avgChar.split('#')[0].replace(/^(?:avg|char)_(?:npc_)?/, 'npc_');
    names[head] = card.charCardName;
  }
  const item = Object.fromEntries(Object.entries(story.itemCardInfoMap).map(([id, row]) => [id, row.cardName]));
  // The popup headers use avatar IDs. The third named utterance of EX-1
  // is Rat King in each of the five source clients at this pin.
  const cast = [...script('activities/act5d0/level_act5d0_ex01_end').matchAll(/\[name="([^"]+)"\]/gi)];
  assert.equal(cast.length, 133);
  const avatars = { emperor:actors.trap_035_emperor, mousek:cast[2][1] };
  return { equip, actors, names, avatars, interviews, item, options:story.optionInfoMap, script };
}

/** Retain only copy, structural checks and text styling. Media, timing,
 * line IDs and navigation belong to the canonical English rows. */
export function textFields(row) {
  const { kind, text, speaker, card, caption, decision, branch, join, stageText } = row;
  return { kind, text, speaker, card, caption, decision, branch, join, stageText };
}

// The Korean client puts the entire badge certificate and quotation on
// one line. Its fixed salutation, award formula, and quote correspond to
// five separate English rows. Two certificates separate the issuing office.
function badge(text, source) {
  if (![5, 6].includes(source.length) || source.at(-3).text !== 'In witness whereof,') return;
  const result = /^(.+?(?:획득|개방),)\s*(.+?(?:승인한다|완료)\.)\s*(이에 따라)\s*(특별히 본 배지를 수여한다\.)\s*(.+)$/u.exec(text);
  if (!result) return;
  const [, opening, issue, witness, award, quote] = result;
  if (source.length === 5) return [opening, issue, witness, award, quote];
  const office = /^(외근부의 결정에 따라)\s*(.+)$/u.exec(issue);
  if (office) return [opening, office[1], office[2], witness, award, quote];
}

/** Plain module stories have a single text field, no choices, timed cues
 * or speaker identities. Retain every source paragraph. When there are
 * fewer, break only between sentences or known certificate clauses. */
export function proseParts(raw, source, language) {
  const parts = raw.replace(/\r\n?/g, '\n').trim().split(/\n(?=[^\n])/u).filter(value => value.trim());
  if (parts.length === source.length || !parts.length) return parts;
  assert.ok(source.length && source.every(row => row.kind === 'narration' && !row.speaker && !row.decision &&
    !row.branch && !row.frame && !row.cues && !row.endCues && !row.caption && !row.card &&
    row.stageText?.every(cue => cue.kind === 'speech') !== false), 'Only continuous prose can be reflowed');
  if (language === 'kr' && parts.length === 1) {
    const certificate = badge(parts[0], source);
    if (certificate) return certificate;
  }
  if (parts.length > source.length) {
    // Keep paragraph order, grouping only adjacent paragraphs. Weight
    // by English reading length to avoid tiny first or last pages.
    const length = source.reduce((sum, row) => sum + row.text.length, 0);
    const size = parts.reduce((sum, row) => sum + row.length, 0);
    let cursor = 0, used = 0, goal = 0;
    return source.map((row, i) => {
      goal += size * row.text.length / length;
      const start = cursor;
      used += parts[cursor++].length;
      const end = parts.length - (source.length - i - 1);
      while (cursor < end && (i === source.length - 1 || used + parts[cursor].length / 2 < goal)) {
        used += parts[cursor++].length;
      }
      return parts.slice(start, cursor).join('\n');
    });
  }
  while (parts.length < source.length) {
    let best;
    for (const [i, text] of parts.entries()) {
      const ends = text.matchAll(/(?:[。！？!?…]+|\.(?=\s))[”’」』）"']*(?=\s|[\p{L}「『“])/gu);
      for (const match of ends) {
        const at = match.index + match[0].length;
        const weight = Math.min(at, text.length - at);
        if (text.slice(at).trim() && weight > (best?.weight ?? 0)) best = { i, at, weight };
      }
    }
    if (!best) break;
    const { i, at } = best;
    parts.splice(i, 1, parts[i].slice(0, at), parts[i].slice(at));
  }
  return parts;
}

function translate(section, language, tables, app) {
  const key = section.path;
  const { script, interviews, actors, names, avatars, item, options } = tables;
  const line = (value, speaker) => {
    const text = app.cleanStoryText(value);
    const ink = app.speechText(value);
    return { kind:speaker ? 'dialogue' : 'narration', text, speaker, ...(ink && { stageText:[ink] }) };
  };
  const plain = raw => raw.split(/\r?\n/).map(value => line(value)).filter(row => row.text);
  if (key.startsWith('uniequip_')) {
    const mod = tables.equip[key];
    if (!mod?.uniEquipDesc?.trim()) return [];
    assert.equal(mod.uniEquipId, key);
    const output = proseParts(mod.uniEquipDesc, section.lines, language).map(value => line(value));
    const original = plain(mod.uniEquipDesc);
    assert.equal(output.map(row => row.text).join('').replace(/\s/gu, ''),
      original.map(row => row.text).join('').replace(/\s/gu, ''), 'Changed prose in ' + key);
    if (original.length !== output.length) output.reflowed = true;
    return output;
  }
  const raw = app.prepareRegionalDoctorText(script(key));
  if (key.startsWith('activities/act21side/task/')) return chatLines(raw, names, line, { item, options, script, key });
  if (key.startsWith('activities/act29side/chat_')) {
    assert.ok(interviews.has(key));
    return chatLines(raw, { answer:interviews.get(key) }, line);
  }
  if (key.startsWith('obt/rogue/month_chat_')) return chatLines(raw.replace(/^\/\/.*$/gm, ''), actors, line);
  if (key.startsWith('activities/act17d7/act17d7_01')) {
    return popupLines(raw, avatars, line);
  }
  return /^\[header\b/i.test(raw) ? app.parseNativeStory(raw) : plain(raw);
}

export function compileLanguage(source, language, files, app, archived) {
  const tables = context(files);
  const episodes = {};
  const issues = [];
  for (const entry of source.entries) {
    const mini = entry.id === 'act13mini';
    if (entry.archiveRevision) {
      assert.equal(entry.archiveRevision, mini ? miniRevision : archiveRevision);
    }
    for (const section of entry.sections) {
      const address = entry.id + '/' + section.index;
      let translated;
      if (entry.archiveRevision) {
        const raw = archived.get(section.path);
        assert.ok(raw && section.path.startsWith('activities/' + entry.id + '/'), 'No approved archive ' + address);
        translated = app.parseNativeStory(app.prepareRegionalDoctorText(raw));
      } else translated = translate(section, language, tables, app);
      const rows = translated.map(textFields);
      const displayed = app.displayRegionalDoctorLines(rows, language, '');
      const result = app.regionalLines(section.lines, displayed, language, section.path);
      if (!result || result.english.size || rows.some(row => !row.text?.trim())) {
        issues.push({ address, path:section.path, original:section.lines.length, local:rows.length });
        continue;
      }
      const localized = language === 'cn' ? archiveChina :
        language === 'tw' ? (mini ? archiveTaiwan : version) : entry.archiveRevision;
      episodes[address] = { path:section.path, archiveRevision:entry.archiveRevision && localized,
        ...(translated.reflowed && { reflowed:true }), rows };
    }
  }
  return { data:{ version:1, package:source.package, revision:version, english:primary, language, episodes }, issues };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , repository, objects, archive, mode] = process.argv;
  assert.ok(repository && archive && !archive.startsWith('--') && (!mode || mode === '--check' || mode === '--report'),
    'Expected GAME_REPOSITORY OBJECT_DIRECTORY_OR_DASH ARCHIVE_ROOT [--check|--report]');
  const load = name => import(pathToFileURL(path.resolve('lib/story', name + '.ts')));
  const app = { ...await load('nativeStory'), ...await load('storyText'), ...await load('storyDoctor'), ...await load('readerLanguage') };
  const bytes = fs.readFileSync(path.join(folder, 'story-catalogue-supplement.json'));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), primary);
  const source = JSON.parse(bytes.toString('utf8'));
  assert.equal(source.revision, version);
  const scripts = source.entries.filter(entry => !entry.archiveRevision && entry.category !== 'module')
    .flatMap(entry => entry.sections.map(row => row.path));
  const destination = path.join(folder, 'story-catalogue-languages');
  const pending = new Map();
  for (const language of locales) {
    const files = regionFiles(repository, objects, language, scripts);
    const archived = archiveFiles(archive, language);
    const { data, issues } = compileLanguage(source, language, files, app, archived);
    const body = JSON.stringify(data) + '\n';
    console.log(language, Object.keys(data.episodes).length, Buffer.byteLength(body), JSON.stringify(issues));
    if (mode === '--report') continue;
    assert.deepEqual(issues.map(row => row.path).sort(), language === 'tw' ? absentTW : []);
    assert.ok(issues.every(row => row.local === 0), 'Review regional alignment before writing ' + language);
    assert.equal(Object.keys(data.episodes).length + issues.length, 935 + archived.size);
    assert.ok(Buffer.byteLength(body) <= 5 * 1024 * 1024, 'Review regional file size');
    pending.set(path.join(destination, language + '.json'), body);
  }
  if (mode === '--check') {
    for (const [name, body] of pending) assert.ok(fs.readFileSync(name, 'utf8') === body, 'Stale regional story data ' + name);
  } else if (!mode) {
    fs.mkdirSync(destination, { recursive:true });
    for (const [name, body] of pending) fs.writeFileSync(name, body);
  }
}
