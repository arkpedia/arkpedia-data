import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { syncEstimatedBannerDates } from '../sync/estimated-banner-dates.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYNC = path.join(REPO, 'scripts/sync/sync-event-windows.mjs');

test('shifts unconfirmed event-linked banners to linked event Global start, preserving duration and CN offset', () => {
  const events = [
    {
      name: '[Story Collection] Bolívar Diagnosed',
      cn: { dateRange: '2026/07/10–2026/07/17' },
      global: { dateRange: '2026/12/24–2026/12/31', note: 'ESTIMATED Global date, not officially confirmed' },
    },
    {
      name: '[Side Story] Offset Event',
      cn: { dateRange: '2026/08/01–2026/08/22' },
      global: { dateRange: '2027/01/17–2027/02/06', note: 'estimated Global date, not officially confirmed' },
    },
    {
      name: '[Event] Anchored Event',
      cn: { dateRange: '2026/09/01–2026/09/15' },
      global: { dateRange: '2027/02/10–2027/02/24', note: 'Predicted Global window' },
    },
  ];
  const banners = [
    {
      name: 'Deterministic Chaos',
      cn_date: '2026/07/10–2026/07/24',
      global_date: '2026/12/13–2026/12/27',
      linked_event: '[Story Collection] Bolívar Diagnosed',
    },
    {
      name: 'Part Two Banner',
      cn_date: '2026/08/08–2026/08/22',
      global_date: '2027/01/04–2027/01/18',
      linked_event: '[Side Story] Offset Event',
    },
    {
      name: 'Schedule Anchor Banner',
      cn_date: '2026/09/01–2026/09/11',
      global_date: '2027/01/20–2027/01/30',
      linked_event: null,
      schedule_anchor: '[Event] Anchored Event',
    },
  ];

  const log = syncEstimatedBannerDates({ banners, events });
  assert.equal(log.length, 3);
  assert.equal(banners[0].global_date, '2026/12/24–2027/01/07');
  assert.equal(banners[0].global_date_estimated, true);
  // CN started +7 days after event CN start; 14-day banner duration preserved.
  assert.equal(banners[1].global_date, '2027/01/24–2027/02/07');
  assert.equal(banners[1].global_date_estimated, true);
  // Matched via schedule_anchor; 10-day banner duration preserved.
  assert.equal(banners[2].global_date, '2027/02/10–2027/02/20');
  assert.equal(banners[2].global_date_estimated, true);

  // Idempotent on second run.
  const before = JSON.stringify(banners);
  const second = syncEstimatedBannerDates({ banners, events });
  assert.deepEqual(second, []);
  assert.equal(JSON.stringify(banners), before);
});

test('never modifies confirmed banners', () => {
  const events = [
    {
      name: '[Side Story] Confirmed Event',
      cn: { dateRange: '2026/07/10–2026/07/24' },
      global: { dateRange: '2026/12/24–2027/01/07', note: 'ESTIMATED Global date' },
    },
  ];
  const banners = [
    {
      name: 'Has Pool ID',
      cn_date: '2026/07/10–2026/07/24',
      global_date: '2026/12/10–2026/12/24',
      globalPoolId: 'SINGLE_EN_100',
      linked_event: '[Side Story] Confirmed Event',
    },
    {
      name: 'Datamined',
      cn_date: '2026/07/10–2026/07/24',
      global_date: '2026/12/11–2026/12/25',
      globalScheduleStatus: 'datamined',
      linked_event: '[Side Story] Confirmed Event',
    },
    {
      name: 'Announced',
      cn_date: '2026/07/10–2026/07/24',
      global_date: '2026/12/12–2026/12/26',
      globalScheduleStatus: 'announced',
      linked_event: '[Side Story] Confirmed Event',
    },
    {
      name: 'Has Timing Source',
      cn_date: '2026/07/10–2026/07/24',
      global_date: '2026/12/13–2026/12/27',
      global_window: {
        startAt: '2026-12-13T17:00:00.000Z',
        endAt: '2026-12-27T11:00:00.000Z',
        timingSource: 'https://www.arknights.global/news/5100',
      },
      linked_event: '[Side Story] Confirmed Event',
    },
  ];

  const before = JSON.stringify(banners);
  const log = syncEstimatedBannerDates({ banners, events });
  assert.deepEqual(log, []);
  assert.equal(JSON.stringify(banners), before);
});

test('preserves global_date: null on CN-only banners per repo convention', () => {
  const events = [
    {
      name: '[Side Story ‐ Crossover] Sur le lac lune vivante',
      cn: { dateRange: '2026/09/04–2026/09/18' },
      global: { dateRange: '2027/02/19–2027/03/04', note: 'ESTIMATED Global date, not officially confirmed' },
    },
  ];
  const banners = [
    {
      name: '[Crossover · Persona 3 Reload] Some Evening of White and Mystic Blue',
      cn_date: '2026/09/04–2026/09/18',
      global_date: null,
      linked_event: '[Side Story ‐ Crossover] Sur le lac lune vivante',
    },
  ];

  const before = JSON.stringify(banners);
  const log = syncEstimatedBannerDates({ banners, events });
  assert.deepEqual(log, []);
  assert.equal(banners[0].global_date, null);
  assert.equal(JSON.stringify(banners), before);
});

test('sync-event-windows runs estimated alignment and lets freshly confirmed client pools win', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'arkpedia-est-banner-test-'));
  try {
    fs.mkdirSync(path.join(tmp, 'data/events'), { recursive: true });
    const year = new Date().getUTCFullYear() + 1;
    const eventFile = path.join(tmp, `data/events/events_${year}.json`);
    const bannerFile = path.join(tmp, 'data/headhunting_banners.json');

    const clientOpen = Date.UTC(year, 1, 5, 17) / 1000;
    const clientClose = Date.UTC(year, 1, 19, 11) / 1000;

    fs.writeFileSync(eventFile, JSON.stringify([
      {
        name: '[Story Collection] Unconfirmed Event',
        cn: { dateRange: `${year - 1}/07/10–${year - 1}/07/17` },
        global: { dateRange: `${year}/03/10–${year}/03/17`, note: 'ESTIMATED Global date, not officially confirmed' },
      },
      {
        name: '[Side Story] Just Confirmed Event',
        cn: { dateRange: `${year - 1}/08/01–${year - 1}/08/15` },
        global: { dateRange: `${year}/02/10–${year}/02/24`, note: 'ESTIMATED Global date, not officially confirmed' },
      },
    ]));

    fs.writeFileSync(bannerFile, JSON.stringify([
      {
        name: 'Drifted Estimate Banner',
        cn_date: `${year - 1}/07/10–${year - 1}/07/24`,
        global_date: `${year}/03/01–${year}/03/15`,
        linked_event: '[Story Collection] Unconfirmed Event',
      },
      {
        name: 'CN Only Banner',
        cn_date: `${year - 1}/07/10–${year - 1}/07/24`,
        global_date: null,
        linked_event: '[Story Collection] Unconfirmed Event',
      },
      {
        name: 'Freshly Confirmed Banner',
        cn_date: `${year - 1}/08/01–${year - 1}/08/15`,
        global_date: `${year}/02/10–${year}/02/24`,
        global_date_estimated: true,
        linked_event: '[Side Story] Just Confirmed Event',
      },
    ]));

    for (const region of ['en', 'cn']) {
      const dir = path.join(tmp, region, 'gamedata/excel');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'activity_table.json'), JSON.stringify({ basicInfo: {} }));
      fs.writeFileSync(path.join(dir, 'gacha_table.json'), JSON.stringify({
        gachaPoolClient: region === 'en'
          ? [{ gachaPoolName: 'Freshly Confirmed Banner', openTime: clientOpen, endTime: clientClose }]
          : [],
      }));
    }

    const run = () => execFileSync(process.execPath, [SYNC], {
      cwd: tmp,
      env: { ...process.env, ARKPEDIA_EN: 'en', ARKPEDIA_CN: 'cn' },
      encoding: 'utf8',
    });

    run();
    const [drifted, cnOnly, confirmed] = JSON.parse(fs.readFileSync(bannerFile, 'utf8'));
    assert.equal(drifted.global_date, `${year}/03/10–${year}/03/24`);
    assert.equal(drifted.global_date_estimated, true);
    assert.equal(cnOnly.global_date, null);
    assert.equal(confirmed.global_date, `${year}/02/05–${year}/02/19`);
    assert.equal(confirmed.global_date_estimated, false);
    assert.match(confirmed.global_window.timingSource, /gacha_table\.json$/);

    const saved = fs.readFileSync(bannerFile, 'utf8');
    run();
    assert.equal(fs.readFileSync(bannerFile, 'utf8'), saved);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
