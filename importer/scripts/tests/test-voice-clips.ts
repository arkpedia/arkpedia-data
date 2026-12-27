import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('Team Rainbow speaks English even when the collaboration clips are in the Japanese directory', t => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'voice-packs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const fixture = (name: string, data: unknown) => {
    const file = join(dir, name + '.json');
    fs.writeFileSync(file, JSON.stringify(data));
    return file;
  };
  const first = ['char_456_ash', 'char_457_blitz', 'char_458_rfrost', 'char_459_tachak'];
  const second = ['char_4123_ela', 'char_4124_iana', 'char_4125_rdoc', 'char_4126_fuze'];
  const japanese = 'char_4142_laios';
  const mandarin = 'char_4019_ncdeer';
  const ids = [...first, ...second, japanese, mandarin];
  const empty = fixture('empty', {});
  const output = join(dir, 'voices.json');
  execFileSync(process.execPath, ['scripts/build/build-operator-voices.mjs'], { env: {
    ...process.env, ARKPEDIA_TLVR_DIR: dir, ARKPEDIA_VOICE_OUTPUT: output,
    ARKPEDIA_EN_CHARWORDS: fixture('words', {
      charWords: ids.map(charId => ({ charId, wordKey: charId, voiceId: 'CN_001' })),
      voiceLangDict: Object.fromEntries(ids.map(id => [id, { dict: { LINKAGE: { cvName: ['Actor'] } } }])),
    }),
    ARKPEDIA_EN_SUPPLEMENTAL_CHARWORDS: empty, ARKPEDIA_CN_CHARWORDS: empty,
    ARKPEDIA_EN_SKINS: empty, ARKPEDIA_CN_SKINS: empty, ARKPEDIA_VOICE_INDEX: empty,
    ARKPEDIA_VOICE_ASSET_INDEX: fixture('folders', {
      voice: [...first, japanese], voice_en: second, voice_cn: [mandarin],
    }),
  } });
  const { operators } = JSON.parse(fs.readFileSync(output, 'utf8'));
  const source = JSON.parse(fs.readFileSync('data/operator-voice-lines.json', 'utf8')).operators;
  for (const id of ids) {
    const label = id === japanese ? 'Japanese' : id === mandarin ? 'Mandarin' : 'English';
    const pack = operators[id].packs[0];
    assert.equal(pack.label, label, id);
    assert.equal(pack.id, 'linkage');
    assert.equal(source[id].packs[0].label, label, id);
    const repo = first.includes(id) ? 'japanese' : label.toLowerCase();
    assert.ok(pack.audioTemplate.includes(`/arkpedia-voice-${repo}/main/current/${id}/`), id);
  }
});

/* The import's asset-revisions stage adopts the day's pins and checks the files at them
   (update-asset-revisions.mjs runs check-published-assets.mjs). The voice lines are rebuilt
   against those pins by the voices stage, later in the same run, so a check of the lines
   inside the asset stage judged yesterday's lines: in a rehearsal of the first run after the
   builder learnt to narrow legacy packs, it failed on the 18 clips the voices stage was about
   to leave out, and the day's asset pins were thrown away with it. What the site then offers
   from the lines, and the release's own clip check, are held by arkpedia-app's
   scripts/tests/test-voice-clips.ts. */
test('the voice lines are rebuilt after the pins they are checked against, never inside the asset stage', () => {
  const imports = fs.readFileSync('scripts/content/run-imports.sh', 'utf8');
  const at = (pattern: RegExp) => {
    const match = imports.match(pattern);
    assert.ok(match, `${pattern} is not in run-imports.sh`);
    return match.index!;
  };
  assert.ok(at(/stage asset-revisions -- npm run assets:update\n/) < at(/stage voices /));
  // Everything the asset stage runs, through the scripts it starts.
  const reached = new Set<string>();
  const queue = ['scripts/sync/update-asset-revisions.mjs'];
  for (let file = queue.pop(); file; file = queue.pop()) {
    if (reached.has(file)) continue;
    reached.add(file);
    for (const [, script] of fs.readFileSync(file, 'utf8').matchAll(/['"](scripts\/[\w/.-]+\.(?:mjs|cjs|js))['"]/g)) queue.push(script);
  }
  assert.ok(reached.has('scripts/audits/check-published-assets.mjs'), 'not vacuous: the asset stage checks the files at its pins');
  for (const file of reached) {
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /operator-voice-lines\.json|voiceRecording\.mjs|check-voice-clips/, `${file} runs in the asset-revisions stage, before the voices stage rebuilds the lines`);
  }
});
