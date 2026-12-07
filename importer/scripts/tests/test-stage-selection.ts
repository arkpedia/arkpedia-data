import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// @ts-expect-error Node publication scripts are plain JavaScript.
import { beginRun, recordStageHolds, REPORT, runStage, stageSelection, SELECTION_ENV } from '../content/run-stage.mjs';

/* A run of chosen stages (ARKPEDIA_IMPORT_STAGES, import.yml's `stages` input): only those run,
   with staged-art and completeness; the rest leave no report entry and keep their holds; a bad
   list fails before any stage, and a blank one is the whole refresh. */

function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-selection-'));
  fs.mkdirSync(path.join(root, 'scripts/content'), { recursive: true });
  fs.mkdirSync(path.join(root, 'scripts/sync'), { recursive: true });
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  fs.writeFileSync(path.join(root, 'scripts/content/run-imports.sh'),
    'stage catalogue -- x\nstage story-map -- x\nstage staged-art -- x\nstage completeness --invariant -- x\n');
  fs.writeFileSync(path.join(root, 'scripts/sync/refresh-stage-data.sh'), 'stage stage-dataset -- x\n');
  return root;
}
const writes = (file: string) => [process.execPath, '-e', `require('fs').writeFileSync(${JSON.stringify(file)}, 'new')`];
const run = (root: string, name: string, extra: Record<string, unknown> = {}) => runStage(root, {
  name, needs: [], outputs: [], keep: [], invariant: false, timeoutMinutes: 1, command: writes(path.join(root, `data/${name}.json`)), ...extra,
});
async function withSelection<T>(value: string | undefined, body: () => Promise<T>): Promise<T> {
  const before = process.env[SELECTION_ENV];
  if (value === undefined) delete process.env[SELECTION_ENV]; else process.env[SELECTION_ENV] = value;
  try { return await body(); } finally {
    if (before === undefined) delete process.env[SELECTION_ENV]; else process.env[SELECTION_ENV] = before;
  }
}

test('a selection names declared stages only, and blank is the whole refresh', () => {
  const root = tree();
  try {
    assert.equal(stageSelection(root, undefined), null);
    assert.equal(stageSelection(root, ''), null);
    assert.equal(stageSelection(root, '  '), null);
    assert.deepEqual([...stageSelection(root, 'story-map')].sort(), ['completeness', 'staged-art', 'story-map']);
    assert.deepEqual([...stageSelection(root, ' story-map , stage-dataset ')].sort(), ['completeness', 'stage-dataset', 'staged-art', 'story-map']);
    for (const bad of ['story-map,', ',', 'Story-Map', 'story map', 'story-map;rm', 'banner-art']) {
      assert.throws(() => stageSelection(root, bad), new RegExp(SELECTION_ENV), bad);
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('a bad selection fails begin before any stage runs', async () => {
  const root = tree();
  try {
    await withSelection('nonexistent-stage', async () => {
      assert.throws(() => beginRun(root), /does not declare/);
      assert.equal(fs.existsSync(path.join(root, REPORT)), false);
    });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('only the chosen stages run; the rest leave no entry and keep their holds', async () => {
  const root = tree();
  try {
    fs.writeFileSync(path.join(root, 'data/quarantine.json'), JSON.stringify({ version: 1, entries: [
      { key: 'stage:catalogue', stage: 'refresh', reason: 'failed or timed out; the run\'s stage report says how', action: 'kept-previous', firstSeen: '2026-12-01' },
    ] }));
    await withSelection('story-map', async () => {
      beginRun(root);
      assert.deepEqual((await run(root, 'catalogue')).status, 'not-selected');
      // A need passed over is met by what was last published.
      assert.deepEqual((await run(root, 'story-map', { needs: ['catalogue'] })).status, 'ok');
      assert.deepEqual((await run(root, 'stage-dataset')).status, 'not-selected');
      assert.deepEqual((await run(root, 'completeness', { invariant: true })).status, 'ok');
    });
    assert.equal(fs.existsSync(path.join(root, 'data/catalogue.json')), false);
    assert.equal(fs.readFileSync(path.join(root, 'data/story-map.json'), 'utf8'), 'new');
    const report = JSON.parse(fs.readFileSync(path.join(root, REPORT), 'utf8'));
    assert.deepEqual(report.selected, ['completeness', 'staged-art', 'story-map']);
    assert.deepEqual(report.stages.map((entry: { stage: string; status: string }) => [entry.stage, entry.status]),
      [['story-map', 'ok'], ['completeness', 'ok']]);
    recordStageHolds(root, report.stages);
    const holds = JSON.parse(fs.readFileSync(path.join(root, 'data/quarantine.json'), 'utf8')).entries;
    assert.deepEqual(holds.map((entry: { key: string }) => entry.key), ['stage:catalogue'], 'the nightly hold of a stage this run passed over stays');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('without a selection every stage runs, as before', async () => {
  const root = tree();
  try {
    await withSelection(undefined, async () => {
      beginRun(root);
      assert.equal((await run(root, 'catalogue')).status, 'ok');
      assert.equal((await run(root, 'stage-dataset')).status, 'ok');
      assert.equal((await run(root, 'story-map', { needs: ['not-run-yet'] })).status, 'skipped');
    });
    const report = JSON.parse(fs.readFileSync(path.join(root, REPORT), 'utf8'));
    assert.equal(report.selected, undefined);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
