import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const workflow = fs.readFileSync('../.github/workflows/import.yml', 'utf8');
const [producer, watcher] = workflow.split('\n  wake-watcher:\n');
function runBlock(block) {
  return block.match(/^        run: \|\n((?:          .*\n)+)/m)[1].replace(/^          /gm, '');
}
function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-watcher-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('only successful main imports with a published snapshot get an isolated watcher job', () => {
  assert.match(producer, /id: publish\n(?: +#.*\n)* +if: success\(\) && steps.import.outcome == 'success' && github.ref == 'refs\/heads\/main'/);
  assert.ok(producer.includes('published: ${{ steps.publish.outputs.published }}'));
  assert.ok(producer.includes("(inputs.reason == 'patch' || inputs.stages != '') && 'patch' || 'ready'"));
  assert.doesNotMatch(producer, /ARKPEDIA_WATCHER_TOKEN/);
  const guard = watcher.match(/needs: import\n    if: >-\n((?:      .*\n)+)/)[1];
  assert.equal(guard.trim().replace(/\s+/g, ' '), "github.repository == 'arkpedia/arkpedia-data' && github.ref == 'refs/heads/main' && needs.import.result == 'success' && needs.import.outputs.published == 'true'");
  assert.ok(watcher.includes('permissions: {}'));
  assert.ok(watcher.includes('GH_TOKEN: ${{ secrets.ARKPEDIA_WATCHER_TOKEN }}'));
  assert.doesNotMatch(watcher, /uses:|inputs\.|github\.event\.|prepare-content\.yml/);
});

test('one fixed application dispatch, with a scheduled fallback on missing credentials or API failure', t => {
  const cwd = scratch(t);
  const calls = path.join(cwd, 'calls');
  fs.writeFileSync(path.join(cwd, 'timeout'), '#!/bin/sh\nshift\nexec "$@"\n', { mode: 0o755 });
  fs.writeFileSync(path.join(cwd, 'gh'), '#!/bin/sh\necho "$*" >> calls\nexit "$STATUS"\n', { mode: 0o755 });
  function wake(GH_TOKEN, STATUS) {
    fs.writeFileSync(calls, '');
    const log = execFileSync('/bin/bash', ['-c', runBlock(watcher)], {
      cwd, env: { PATH: cwd, GH_TOKEN, STATUS }, encoding: 'utf8',
    });
    assert.doesNotMatch(log, /dummy-credential/);
    assert.equal(fs.readFileSync(calls, 'utf8'), GH_TOKEN
      ? 'api --silent --method POST repos/arkpedia/arkpedia/actions/workflows/editorial-content.yml/dispatches -f ref=main\n' : '');
    return log;
  }
  assert.match(wake('', '0'), /::warning::.*unset/);
  assert.match(wake('dummy-credential', '1'), /::warning::.*Scheduled/);
  assert.match(wake('dummy-credential', '0'), /Requested/);
});

test('the publish step signals only a new successful push and leaves pending records intact', t => {
  const cwd = scratch(t);
  const output = path.join(cwd, 'output');
  const env = { PATH: cwd + path.delimiter + process.env.PATH, HOME: cwd, GITHUB_OUTPUT: output,
    GIT_AUTHOR_DATE: '2026-12-31T12:00:00Z', GIT_COMMITTER_DATE: '2026-12-31T12:00:00Z',
    GITHUB_RUN_ID: '42', GITHUB_RUN_ATTEMPT: '1', GIT_ALLOW_PROTOCOL: 'file' };
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('init', '-q', '--bare', 'remote.git');
  git('remote', 'add', 'origin', path.join(cwd, 'remote.git'));
  fs.mkdirSync(path.join(cwd, 'source'));
  fs.mkdirSync(path.join(cwd, 'importer/scripts/content'), { recursive: true });
  const record = path.join(cwd, 'source/event');
  fs.writeFileSync(record, 'old');
  git('add', 'source');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'base');
  fs.copyFileSync('scripts/content/publish-imports.sh', path.join(cwd, 'importer/scripts/content/publish-imports.sh'));
  fs.writeFileSync(path.join(cwd, 'importer/scripts/content/banner-integrity.mjs'), 'if (process.env.INVALID) process.exit(1);');
  fs.writeFileSync(path.join(cwd, 'sleep'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  fs.writeFileSync(path.join(cwd, 'date'), '#!/bin/sh\necho 2026-12-31\n', { mode: 0o755 });
  const script = runBlock(producer.slice(producer.indexOf('id: publish')));
  function publish(value, extra = {}, success = true) {
    git('switch', '-q', 'main');
    fs.writeFileSync(record, value);
    fs.writeFileSync(output, '');
    const result = spawnSync('/bin/bash', ['-c', script], {
      cwd, env: { ...env, REASON: 'ready', STAGES: '', ...extra }, encoding: 'utf8',
    });
    assert.equal(result.status === 0, success, result.stderr);
    return fs.readFileSync(output, 'utf8');
  }
  const remote = format => git('--git-dir=remote.git', 'log', '-1', '--format=' + format, 'imports');
  assert.equal(publish('first'), 'published=true\n');
  assert.match(remote('%s'), /^Import game records \(\d{4}-\d{2}-\d{2}, ready\)$/);
  const waiting = remote('%H');
  assert.equal(publish('old'), ''); // No change against main.
  assert.equal(publish('first'), ''); // Identical commit, even down to the second.
  assert.equal(git('rev-parse', 'HEAD'), waiting);
  assert.equal(publish('first', { GIT_COMMITTER_DATE: '2026-12-31T12:00:01Z' }), '');
  assert.notEqual(git('rev-parse', 'HEAD'), waiting); // Same base and records, distinct SHA.
  assert.equal(remote('%H'), waiting);
  assert.equal(publish('invalid', { INVALID: '1' }, false), '');
  assert.equal(remote('%H'), waiting);
  assert.equal(publish('second', { REASON: 'patch', STAGES: 'story-map' }), 'published=true\n');
  assert.match(remote('%B'), /, patch\)\n\nStages: story-map$/);
  const patch = remote('%H');
  fs.writeFileSync(path.join(cwd, 'remote.git/hooks/pre-receive'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  assert.equal(publish('rejected', {}, false), '');
  assert.equal(remote('%H'), patch);
});
