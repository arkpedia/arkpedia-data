/** Only list the three AVG directories the reader uses. Never download the assets.
 * A single revision serves every scene, so a newer tree must still cover old paths. */
import fs from 'node:fs';
import path from 'node:path';
import { pinnedRef } from '../content/pin-upstream.mjs';
import { beginStage } from '../lib/quarantine.mjs';

const repository = 'ArknightsAssets/ArknightsAssets2';
const api = 'https://api.github.com/repos/' + repository;
const sha = /^[a-f0-9]{40}$/;
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const { revision, backgrounds } = read(new URL('./story-art-index.json', import.meta.url));
const bundled = { revision, backgrounds, characters: read(new URL('./story-characters.json', import.meta.url)).paths };

async function metadata(url) {
  const headers = { 'User-Agent': 'Arkpedia-content/1.0' };
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (token) headers.Authorization = 'Bearer ' + token;
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw Error('AVG inventory HTTP ' + response.status);
  return response.json();
}

async function inventory(revision, request) {
  const entries = await request(api + '/contents/assets/dyn/avg?ref=' + revision);
  async function files(folder) {
    const id = entries.find(entry => entry.type === 'dir' && entry.name === folder)?.sha;
    if (!sha.test(id)) throw Error('Missing AVG directory ' + folder);
    const tree = await request(api + '/git/trees/' + id + '?recursive=true');
    if (tree.sha !== id || tree.truncated !== false || !Array.isArray(tree.tree)) {
      throw Error('Incomplete AVG directory ' + folder);
    }
    const names = folder === 'characters' ? /^(?:[a-z0-9_#$-]+\/)?[a-z0-9_#$-]+\.png$/ : /^[a-z0-9_-]+\.png$/;
    return tree.tree.filter(file => file.type === 'blob' && file.mode === '100644' && names.test(file.path))
      .map(file => folder === 'characters' ? file.path : folder + '/' + file.path).sort();
  }
  const [backgrounds, images, characters] = await Promise.all(['backgrounds', 'images', 'characters'].map(files));
  return { revision, backgrounds: backgrounds.concat(images), characters };
}

function checkCoverage(next, previous) {
  if (!sha.test(next.revision)) throw Error('Invalid AVG revision');
  for (const kind of ['backgrounds', 'characters']) {
    const listed = new Set(next[kind]);
    if (listed.size !== next[kind].length || previous[kind].some(file => !listed.has(file))) {
      throw Error('AVG inventory lost or duplicated files in ' + kind);
    }
  }
}

export async function loadStoryArt({ root = process.cwd(), env = process.env, request = metadata } = {}) {
  const directory = path.join(root, 'data/story-reader');
  const file = path.join(directory, 'art.json');
  const index = path.join(directory, 'index.json');
  const previous = fs.existsSync(file) ? read(file) : bundled;
  if (previous !== bundled) checkCoverage(previous, bundled);
  const published = fs.existsSync(index) && read(index).artRevision;
  if (published && published !== previous.revision) {
    throw Error('Missing the previous reader art inventory');
  }
  const pin = pinnedRef(repository, env, 'en');
  if (!sha.test(pin)) return previous;
  const report = beginStage(root, 'story-art');
  let next = previous;
  if (pin !== previous.revision) {
    try {
      const candidate = await inventory(pin, request);
      checkCoverage(candidate, previous);
      next = candidate;
    } catch (error) {
      console.warn('Keeping the previous story art revision:', error.message);
      report.add({ key: 'story-art', action: 'kept-previous',
        sourceRef: 'https://github.com/' + repository + '/tree/' + pin + '/assets/dyn/avg',
        reason: 'The pinned English story art inventory could not be verified. New artwork will be checked again next run.' });
    }
  }
  if (next !== previous) {
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(next) + '\n');
  }
  report.commit();
  return next;
}
