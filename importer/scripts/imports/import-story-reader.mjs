/** Pinned EN text, scene boundaries, stills and allowlisted playback metadata.
 * The application joins these records to the reader's published section indices, never storySort.
 * Art inventory from assets/dyn/avg in ArknightsAssets/ArknightsAssets2 at the recorded tree SHA.
 */
import { importReview, nativeCatalogue } from '../lib/story-reader-catalogue.mjs';
import { beginStage, defaultNow } from '../lib/quarantine.mjs';
import { loadStoryArt } from './story-art.mjs';
import { importNativeRogue } from '../lib/native-rogue.mjs';
import { npcSource } from './story-npcs.mjs';
import { stills } from './story-illustrations.mjs';
import { storyCues, storyClock } from './story-cues.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chapterSections } from '../lib/timo-chapters.mjs';

const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const en = process.env.ARKPEDIA_EN || '.cache/upstream/en-gamedata';
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: en, encoding: 'utf8' }).trim();
const game = path.join(en, 'en/gamedata');
const readCue = storyCues(json(path.join(game, 'story/story_variables.json')));
const review = json(path.join(game, 'excel/story_review_table.json'));
const reviewMeta = json(path.join(game, 'excel/story_review_meta_table.json'));
const library = json('data/story-library.json');
const chapterFile = json('data/story-chapters.json');
const art = await loadStoryArt();
const pictures = new Set(art.backgrounds);
const script = key => {
  if (!key || !/^(?:activities|obt|info)\/[a-z0-9_/-]+$/i.test(key)) return;
  const file = path.join(game, 'story', key.replace(/^info\//, '[uc]info/') + '.txt');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim();
};

function readEpisode(row) {
  const raw = script(row.storyTxt);
  if (!raw) return;
  const scene = new Set();
  const is7Prologue = row.storyTxt === 'obt/roguelike/ro6/level_rogue6_entry';
  const layout = stills(pictures, { is7Prologue, characters: art.characters });
  const lines = [];
  const cues = {};
  const time = storyClock();
  for (const original of raw.split(/\r?\n/)) {
    const line = original.trim();
    if (!line || line.startsWith('//')) continue;
    // Same source row numbering as frames. Cues after the last row belong
    // to the outro. Neither cues nor skipped directives insert text rows.
    const cue = readCue(line);
    const stamp = time(line, cue ?? (is7Prologue ? {} : undefined));
    if (cue) (cues[lines.length] ??= []).push(cue);
    const tableau = layout.change(line, stamp?.at);
    if (tableau) {
      const rowCues = cues[lines.length] ??= [];
      rowCues.push(tableau);
      rowCues.sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
    }
    const change = /^\[(background|image|largebg|verticalbg)\(.*?\bimage\s*=\s*"([^"]+)"/i.exec(line);
    if (change) {
      const folder = change[1].toLowerCase() === 'image' ? 'images' : 'backgrounds';
      const file = folder + '/' + change[2].toLowerCase() + '.png';
      if (pictures.has(file) && !/(?:black|white|transparent|blank|logo|mask)\d*\.png$/.test(file)) scene.add(file);
      lines.push('[Scene]');
    } else if (!line.startsWith('[') || /^\[(?:name\s*=|multiline\b|subtitle\b|sticker\b|animtext\b|spellsticker\b|decision\b|predicate\b)/i.test(line)) {
      layout.capture(lines.length);
      lines.push(line);
    }
  }
  if (!lines.some(line => line !== '[Scene]')) return;
  const [, code, title, tag] = chapterSections([{ ...row, index: 0 }])[0];
  const picture = [...scene].find(file => file.startsWith('backgrounds/')) ?? [...scene][0];
  return { code, title, tag, path: row.storyTxt, summary: script(row.storyInfo), picture, frames:layout.frames, text: lines.join('\n'), cues };
}

const dest = 'data/story-reader';
const previousIds = new Set(fs.existsSync(dest + '/index.json') ? json(dest + '/index.json').ids : []);
const previous = id => previousIds.has(id) ? json(path.join(dest, id + '.json')).sections : undefined;
const operators = new Map();
for (const name of fs.readdirSync('data').filter(name => /^operators-\dstar$/.test(name))) {
  for (const file of fs.readdirSync('data/' + name).filter(file => file.endsWith('.json'))) {
    const record = json(path.join('data', name, file));
    if (record?.internalName) operators.set(record.internalName, record);
  }
}
const report = beginStage(process.cwd(), 'story-reader');
const nativeLibrary = 'data/story-reader-library.json';
const nativeChapters = 'data/story-reader-chapters.json';
const local = nativeCatalogue(
  { entries: library.entries, chapters: chapterFile.chapters },
  previousIds.size ? { entries: json(nativeLibrary).entries, chapters: json(nativeChapters).chapters } : null,
  previousIds,
);
const now = defaultNow().getTime();
const output = importReview({
  library: local, review, reviewMeta, characters: json(path.join(game, 'excel/character_table.json')),
  operators, now, script, readEpisode, previous,
  hold: id => report.add({ key: 'story-reader:' + id, action: 'omitted-new',
    reason: 'English story scripts are incomplete. Retry the chapter on the next import.' }),
});
const rogue = importNativeRogue(local, json(path.join(game, 'excel/roguelike_topic_table.json')), readEpisode, now, previous);
for (const [id, chapter] of rogue) output.set(id, chapter);
for (const id of previousIds) if (!output.has(id)) throw Error('Missing published English chapter: ' + id);
if (!output.has('main_0') || output.size < 400) throw Error('EN story files incomplete. Retaining the last reader snapshot.');
const npcs = npcSource({ game, revision, artRevision: art.revision });
fs.mkdirSync(dest, {recursive:true});
for (const [id, chapter] of output) fs.writeFileSync(path.join(dest, id + '.json'), JSON.stringify(chapter) + '\n');
fs.writeFileSync(path.join(dest, 'index.json'), JSON.stringify({ revision, artRevision: art.revision, ids: local.entries.map(entry => entry.id).filter(id => output.has(id)) }) + '\n');
fs.writeFileSync(nativeLibrary, JSON.stringify({ ...library, entries: local.entries }) + '\n');
const chapters = Object.fromEntries(local.entries.filter(e => local.chapters[e.id]).map(e => [e.id, local.chapters[e.id]]));
fs.writeFileSync(nativeChapters, JSON.stringify({ ...chapterFile,
  about: 'Native section bookmarks and external chapter rows. Generated by scripts/imports/import-story-reader.mjs.', chapters }) + '\n');
fs.writeFileSync('data/story-npcs.json', JSON.stringify(npcs) + '\n');
report.commit();
console.log('Imported', output.size, 'chapters and', [...output.values()].reduce((n, chapter) => n + chapter.sections.length, 0), 'English story scripts.');
