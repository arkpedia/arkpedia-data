/** Offline inventory only. Supply the EN checkout, unpacked story-reader
 * directory and GitHub tree JSON for akgcc/arkdata assets/avg/characters
 * at the reviewed commit. Never downloads sprites or infers another pose. */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { characterFile } from './story-illustrations.mjs';

const mirrorRevision = '95240d29b1afad3261c985719058836f5c676de5';
const directory = '2d3281012b771930b550e22eeffc3acfefc3834d';
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));

// In this EN art tree the numbered PNGs below are isolated 512px face
// layers. The mirror has assembled portraits with the same expression
// and pose. Leave the imported paths intact for existing and new scripts.
export function reviewedReplacements(revision, characters, mirror) {
  if (revision !== 'c3e445e67f358120b445f98e9f59cc3ca65d0a5d'
    || characters.tree !== '28435d62b3d96aae73e8da24e4f4d4d456140d26') {
    throw Error('Review portrait replacements against the new English art inventory');
  }
  const primary = new Set(characters.paths);
  const files = [];
  // Reviewed expression counts per pose. Unnumbered bases and future
  // expressions stay on the original source until separately checked.
  for (const [base, counts] of [['avg_4179_monstr_1', [13, 13, 14]], ['avg_npc_2052_1', [10]]]) {
    for (const [index, count] of counts.entries()) {
      for (let face = 1; face <= count; face++) {
        const name = base + '#' + face + '$' + (index + 1) + '.png';
        if (!primary.has(base + '/' + name) || !mirror.has(name)) throw Error('Missing exact portrait pair: ' + name);
        files.push(name);
      }
    }
  }
  return { revision, files:files.sort() };
}

function main() {
  const [en, reader, treeFile, option] = process.argv.slice(2);
  if (!treeFile || (option && option !== '--check')) throw Error('Expected EN checkout, reader directory, characters tree JSON, optionally --check');
  const listing = read(treeFile);
  if (listing.sha !== directory || listing.truncated !== false || !Array.isArray(listing.tree)) throw Error('Unexpected or incomplete portrait directory');
  const inventory = new Set(listing.tree.filter(entry => entry.type === 'blob' && entry.mode === '100644'
    && Number.isSafeInteger(entry.size) && entry.size > 0 && /^[a-f0-9]{40}$/.test(entry.sha)
    && /^[a-z0-9_-]+(?:#\d+)?(?:\$\d+)?\.png$/.test(entry.path)).map(entry => entry.path));
  const replacements = reviewedReplacements(read(new URL('./story-art-index.json', import.meta.url)).revision,
    read(new URL('./story-characters.json', import.meta.url)), inventory);
  const needed = new Set();
  const empty = new Set();
  let additions = 0, expressions = 0;
  for (const file of fs.readdirSync(reader).filter(f => f.endsWith('.json'))) {
    const chapters = read(path.join(reader, file)).sections;
    if (!Array.isArray(chapters)) continue;
    for (const section of chapters) {
      const script = fs.readFileSync(path.join(en, 'en/gamedata/story', section.path + '.txt'), 'utf8').replace(/^\uFEFF/, '');
      for (const line of script.split(/\r?\n/)) {
        if (!/^\s*\[(?:character|charslot|charactercutin|interlude)\b/i.test(line)) continue;
        for (const match of line.matchAll(/\bname2?\s*=\s*(?:"([^"]+)"|([^\s,)]+))/gi)) {
          const key = (match[1] ?? match[2]).trim().toLowerCase();
          const file = characterFile(key, undefined, inventory);
          if (!file?.startsWith('mirror/')) continue;
          needed.add(file.slice(7));
          if (characterFile(key, undefined, empty)) expressions++;
          else additions++;
        }
      }
    }
  }
  if (!needed.size) throw Error('No matching portraits');
  const output = JSON.stringify({ revision:mirrorRevision, directory, files:[...needed].sort(), replacements }, null, 2) + '\n';
  const destination = new URL('./story-portraits.json', import.meta.url);
  if (!option) fs.writeFileSync(destination, output);
  else if (fs.readFileSync(destination, 'utf8') !== output) throw Error('Regenerate story-portraits.json');
  console.log({ files:needed.size, additions, expressions, replacements:replacements.files.length });
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) main();
