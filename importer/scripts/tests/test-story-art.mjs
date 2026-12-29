import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadStoryArt } from '../imports/story-art.mjs';
import { stills } from '../imports/story-illustrations.mjs';

const pin = revision => ({ ARKPEDIA_PIN_ARKNIGHTSASSETS_ARKNIGHTSASSETS2: revision });
const folders = ['backgrounds', 'images', 'characters'].map((name, i) => ({ name, type: 'dir', sha: String(i).repeat(40) }));
const blob = path => ({ path, type: 'blob', mode: '100644' });
const api = 'https://api.github.com/repos/ArknightsAssets/ArknightsAssets2';

test('a pinned AVG update adds illustrations and expressions, with a durable fallback on partial updates', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'story-art-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const previous = await loadStoryArt({ root, env: {} });
  const revision = 'a'.repeat(40);
  const added = ['bg_new.png', 'pic_new.png', 'avg_npc_new/avg_npc_new#2$1.png'];
  const urls = [];
  const request = async url => {
    urls.push(url);
    if (url === api + '/contents/assets/dyn/avg?ref=' + revision) return folders;
    const i = folders.findIndex(dir => url === api + '/git/trees/' + dir.sha + '?recursive=true');
    const { name, sha } = folders[i];
    const files = name === 'characters' ? previous.characters :
      previous.backgrounds.filter(file => file.startsWith(name + '/')).map(file => file.slice(name.length + 1));
    return { sha, truncated: false, tree: [...files, added[i], '../outside.png'].map(blob) };
  };
  const art = await loadStoryArt({ root, env: pin(revision), request });
  assert.equal(art.revision, revision);
  assert.equal(urls.length, 4);
  assert.equal(art.characters.length, previous.characters.length + 1);
  assert.equal(art.backgrounds.length, previous.backgrounds.length + 2);
  const stage = stills(new Set(art.backgrounds), { characters: art.characters });
  stage.change('[Background(image="bg_new")]');
  stage.change('[Character(name="avg_npc_new#2$1")]');
  stage.capture(0);
  assert.equal(stage.frames[0].bg, 'backgrounds/bg_new.png');
  assert.equal(stage.frames[0].m, added[2]);
  stage.change('[Image(image="pic_new")]');
  stage.capture(1);
  assert.equal(stage.frames[1].bg, 'images/pic_new.png');

  fs.writeFileSync(path.join(root, 'data/story-reader/index.json'), JSON.stringify({ artRevision: revision }));
  assert.deepEqual(await loadStoryArt({ root, env: pin(revision), request }), art);
  assert.equal(urls.length, 4, 'unchanged pin uses the saved inventory');
  const next = 'b'.repeat(40);
  const report = () => JSON.parse(fs.readFileSync(path.join(root, 'data/quarantine.json'))).entries;
  for (const failure of ['offline', 'truncated', 'missing', 'wrong tree']) {
    const broken = async url => {
      if (failure === 'offline') throw Error(failure);
      const response = await request(url.replace(next, revision));
      if (response.sha === folders[2].sha) {
        if (failure === 'truncated') response.truncated = true;
        if (failure === 'missing') response.tree = response.tree.filter(file => file.path !== added[2]);
        if (failure === 'wrong tree') response.sha = 'c'.repeat(40);
      }
      return response;
    };
    assert.deepEqual(await loadStoryArt({ root, env: pin(next), request: broken }), art, failure);
    assert.equal(report()[0].action, 'kept-previous');
  }
  assert.deepEqual(await loadStoryArt({ root, env: pin(revision), request }), art);
  assert.deepEqual(report(), []);
});
