import assert from 'node:assert/strict';
import { test } from 'node:test';
import { READY_URL, batches, fetchSimulatorPins, simulatorPins, unpublished } from './simulator-pins.mjs';

const a = 'a'.repeat(40), b = 'b'.repeat(40);
const list = pins => ({ schemaVersion: 1, pins });

test('simulator art pins become unified publisher pins, once each', () => {
  assert.deepEqual(simulatorPins(list([
    { repository: 'arkpedia/arkpedia-sd-assets', commit: a },
    { repository: 'arkpedia/arkpedia-sd-assets', commit: a },
    { repository: 'arkpedia/arkpedia-image-assets', commit: b },
  ])), [{ repository: 'arkpedia-sd-assets', revision: a }, { repository: 'arkpedia-image-assets', revision: b }]);
});

test('only immutable revisions of approved art repositories are accepted', () => {
  for (const pin of [
    { repository: 'arkpedia/arkpedia-data', commit: a },
    { repository: 'someone/arkpedia-sd-assets', commit: a },
    { repository: 'arkpedia/arkpedia-voice-english', commit: a },
    { repository: 'arkpedia/arkpedia-sd-assets', commit: 'main' },
    { repository: 'arkpedia/arkpedia-sd-assets', commit: a.slice(1) },
  ]) assert.throws(() => simulatorPins(list([pin])), /Invalid simulator asset pin/);
  assert.throws(() => simulatorPins({ pins: [] }), /Invalid simulator asset pin list/);
});

test('pins are published in small batches', () => {
  assert.deepEqual(batches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(batches([], 10), []);
  assert.throws(() => batches([1], 0), /Invalid batch size/);
});

test('a simulator without a published list has nothing to copy; other failures are errors', async () => {
  assert.deepEqual(await fetchSimulatorPins(async () => new Response('', { status: 404 })), []);
  await assert.rejects(fetchSimulatorPins(async () => new Response('', { status: 500 })), /HTTP 500/);
  const body = JSON.stringify(list([{ repository: 'arkpedia/arkpedia-skin-assets', commit: a }]));
  assert.deepEqual(await fetchSimulatorPins(async () => new Response(body)), [{ repository: 'arkpedia-skin-assets', revision: a }]);
});

test('revisions R2 already holds are left out; anything but a 200 keeps the pin', async () => {
  const c = 'c'.repeat(40), d = 'd'.repeat(40);
  const pins = [a, b, c, d].map(revision => ({ repository: 'arkpedia-sd-assets', revision }));
  const status = { [a]: 200, [b]: 404, [c]: 503 };
  const asked = [];
  const left = await unpublished(pins, async (url, init) => {
    asked.push(init.method);
    const revision = url.split('/').pop();
    assert.equal(url, `${READY_URL}/arkpedia-sd-assets/${revision}`);
    if (revision === d) throw Error('offline');
    return new Response(null, { status: status[revision] });
  });
  assert.deepEqual(left.map(pin => pin.revision), [b, c, d]);
  assert.deepEqual(asked, ['HEAD', 'HEAD', 'HEAD', 'HEAD']);
});
