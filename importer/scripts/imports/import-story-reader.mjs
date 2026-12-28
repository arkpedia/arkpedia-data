/** Pinned EN text, scene boundaries, stills and allowlisted playback metadata.
 * The application joins these records to the reader's published section indices, never storySort.
 * Art inventory from assets/dyn/avg in ArknightsAssets/ArknightsAssets2 at the recorded tree SHA.
 */
import { importIS7 } from '../lib/native-rogue.mjs';
import { npcSource } from './story-npcs.mjs';
import { stills } from './story-illustrations.mjs';
import { storyCues, storyClock } from './story-cues.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { timoEntries, chapterSections } from '../lib/timo-chapters.mjs';

const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const en = process.env.ARKPEDIA_EN || '.cache/upstream/en-gamedata';
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: en, encoding: 'utf8' }).trim();
const game = path.join(en, 'en/gamedata');
const readCue = storyCues(json(path.join(game, 'story/story_variables.json')));
const review = json(path.join(game, 'excel/story_review_table.json'));
const reviewMeta = json(path.join(game, 'excel/story_review_meta_table.json'));
const library = json('data/story-library.json');
const chapterFile = json('data/story-chapters.json');
const { entries } = library;
const art = json(new URL('./story-art-index.json', import.meta.url));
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
  const layout = stills(pictures, { is7Prologue });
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

const rogue = importIS7({ entries, chapters: chapterFile.chapters }, json(path.join(game, 'excel/roguelike_topic_table.json')), readEpisode);
const output = new Map();
for (const { id, category } of entries) {
  if (rogue.has(id)) { output.set(id, rogue.get(id)); continue; }
  if (!['main','side','mini','record'].includes(category) || !/^[a-z0-9_-]+$/i.test(id)) continue;
  const first = review[id]?.infoUnlockDatas?.[0]?.storyTxt;
  if (!first) continue;
  const intro = first.replace(/[^/]+$/, id.startsWith('main_') ? id + '_zone_enter' : 'level_' + id + '_entry');
  const rows = timoEntries({ review, reviewMeta, storyKeys: script(intro) ? [intro] : [] }, id);
  const sections = rows.map(readEpisode).filter(Boolean);
  if (sections.length) output.set(id, { sections });
}
if (!output.has('main_0') || output.size < 400) throw Error('EN story files incomplete. Retaining the last reader snapshot.');
const npcs = npcSource({ game, revision, artRevision: art.revision });
const dest = 'data/story-reader';
fs.mkdirSync(dest, {recursive:true});
for (const [id, chapter] of output) fs.writeFileSync(path.join(dest, id + '.json'), JSON.stringify(chapter) + '\n');
fs.writeFileSync(path.join(dest, 'index.json'), JSON.stringify({ revision, artRevision: art.revision, ids: [...output.keys()] }) + '\n');
fs.writeFileSync('data/story-library.json', JSON.stringify(library) + '\n');
fs.writeFileSync('data/story-chapters.json', JSON.stringify(chapterFile) + '\n');
fs.writeFileSync('data/story-npcs.json', JSON.stringify(npcs) + '\n');
console.log('Imported', output.size, 'chapters and', [...output.values()].reduce((n, chapter) => n + chapter.sections.length, 0), 'English story scripts.');
