import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = name => JSON.parse(readFileSync(new URL(`../../data/endfield-${name}.json`, import.meta.url), 'utf8'));
const { versions, videos } = read('patches');
const calendar = read('events').versions;
const { patches, operators, maps, bosses, stories } = read('tier-list');
const { weapons } = read('reference');

test('patch pages cover launch through 1.7 and link to the calendar notice for each update', () => {
  const byVersion = new Map(versions.map(row => [row.version, row]));
  assert.equal(byVersion.size, versions.length);
  for (let i = 0; i <= 7; i++) assert.ok(byVersion.has(`1.${i}`));
  const launch = byVersion.get('1.0');
  assert.equal(launch.notice, 'https://endfield.gryphline.com/en-us/news/4499');
  assert.equal(launch.start, '2026-01-22T03:00:00Z');
  assert.equal(launch.end, '2026-03-11T22:00:00Z');
  for (const row of versions) {
    assert.ok(patches.some(patch => patch.version === row.version), row.version);
    if (row !== launch) {
      const update = calendar.find(entry => entry.version === row.version);
      assert.ok(update, row.version);
      assert.equal(row.notice, update.notice);
    }
    for (const story of row.stories) {
      if (story.imageId) assert.equal(stories.find(s => s.id === story.imageId)?.version, row.version, story.imageId);
    }
    for (const item of [...row.stories, ...row.highlights]) {
      assert.ok(item.title.trim() && item.description.trim(), row.version);
    }
  }
});

test('a debut resolves to a catalogue entry and appears only once across versions', () => {
  for (const [group, entries] of Object.entries({ operators, weapons, areas: maps, bosses })) {
    const ids = new Set(entries.map(entry => entry.id));
    const seen = new Set();
    for (const row of versions) {
      for (const id of row[group]) {
        assert.ok(ids.has(id), `Unknown ${group} entry in ${row.version}: ${id}`);
        assert.ok(!seen.has(id), `Repeat debut in ${row.version}: ${id}`);
        seen.add(id);
      }
    }
  }
});

test('1.7 includes the five-star debuts and excludes the RE-Factor reruns', () => {
  const row = versions.find(entry => entry.version === '1.7');
  const names = (entries, ids) => ids.map(id => entries.find(entry => entry.id === id).name).sort();
  assert.deepEqual(names(operators, row.operators), ['Kay', 'Mimino']);
  assert.deepEqual(names(weapons, row.weapons), ['Raid Comet', 'Star of Tomorrow', 'Sweet Deal']);
  assert.deepEqual(row.bosses.map(id => bosses.find(boss => boss.id === id).inGameName), ['Bolete Prince']);
});

test('reviewed guides and the announced 2.0 program have distinct videos', () => {
  const byVersion = new Map(videos.map(video => [video.version, video]));
  assert.equal(byVersion.size, videos.length);
  for (const row of versions) assert.ok(byVersion.has(row.version), row.version);
  assert.equal(new Set(videos.map(v => v.youtubeId)).size, videos.length);
  for (const video of videos) {
    assert.match(video.youtubeId, /^[A-Za-z0-9_-]{11}$/);
    assert.ok(['livestream', 'preview', 'trailer'].includes(video.kind));
    if (video.startsAt) assert.equal(new Date(video.startsAt).toISOString(), video.startsAt);
  }
  const anniversary = byVersion.get('2.0');
  assert.equal(anniversary.kind, 'livestream');
  assert.equal(anniversary.youtubeId, '-VuvS4nX5qs');
  assert.ok(anniversary.startsAt);
});

test('a preview links to a known broadcast without inventing debuts or a calendar window', () => {
  const { previews = [], skins = [] } = read('patches');
  assert.equal(new Set(previews.map(row => row.version)).size, previews.length);
  for (const preview of previews) {
    const { version, announced, stories, highlights } = preview;
    assert.ok(patches.some(patch => patch.version === version), version);
    assert.ok(!versions.some(row => row.version === version), version);
    const video = videos.find(row => row.version === version);
    assert.ok(video, version);
    if (preview.trailerId) {
      assert.match(preview.trailerId, /^[A-Za-z0-9_-]{11}$/);
      assert.notEqual(preview.trailerId, video.youtubeId);
    }
    if (preview.launchDate) assert.equal(new Date(preview.launchDate).toISOString().slice(0, 10), preview.launchDate);
    for (const key of ['operators', 'weapons', 'areas', 'bosses']) assert.deepEqual(preview[key] ?? [], []);
    assert.equal(preview.start, undefined);
    assert.equal(preview.end, undefined);
    const entries = [...Object.values(announced ?? {}).flat(), ...stories, ...highlights,
      ...preview.rewards ?? [], ...preview.program ?? [], ...preview.paidOffers ?? []];
    assert.ok(entries.length);
    for (const entry of entries) {
      const { title, description, image, source } = entry;
      assert.ok(title.trim() && description.trim(), version);
      if (image?.startsWith('/endfield/skins/')) {
        assert.ok(preview.rewards?.includes(entry), title);
        assert.ok(skins.some(skin => skin.version === version && skin.image === image && skin.offer?.type === 'login'), image);
      } else if (image) {
        assert.match(image, /^\/endfield\/patches\/\d+\.\d+\/[a-z\d-]+\.webp$/);
        assert.ok(image.startsWith(`/endfield/patches/${version}/`), image);
      }
      const link = new URL(source);
      if (link.origin === 'https://endfield.gryphline.com') continue;
      if (/^https:\/\/x\.com\/AKEndfield\/status\/\d+$/.test(source)) continue;
      assert.equal(link.origin, 'https://www.youtube.com');
      assert.equal(link.searchParams.get('v'), video.youtubeId);
      assert.match(link.searchParams.get('t'), /^\d+s$/);
    }
  }
});

test('2.0 lists each anniversary benefit once and keeps the overview separate from the login reward', () => {
  const { previews, skins } = read('patches');
  const { rewards, stories, highlights, program } = previews.find(row => row.version === '2.0');
  const gifts = rewards.filter(row => !row.notesOnly && !row.code);
  const overview = rewards.find(row => row.notesOnly);
  assert.equal(overview.image, '/endfield/patches/2.0/benefits-overview.webp');
  assert.ok(!gifts.some(row => row.image === overview.image));
  assert.deepEqual(gifts[0].items.map(item => [item.label, item.amount]), [['Oroberyl', '2,000']]);
  assert.equal(gifts[0].when, 'After update');
  assert.deepEqual(gifts.filter(row => row.selector).map(row => [row.title, row.when]), [
    ['6★ operator of choice', 'Jan 22 · 12:00'], ['6★ weapon of choice', 'Jan 22 · 12:00'],
  ]);
  const perlica = skins.find(skin => skin.id === 'perlica-2-0');
  const outfit = gifts.find(row => row.image === perlica.image);
  assert.equal(outfit.when, 'Throughout 2.0');
  assert.deepEqual(outfit.items.map(item => item.label), [perlica.name.replace("'", '’'), perlica.portrait + ' portrait']);
  const activities = [...stories, ...highlights, ...program].flatMap(row =>
    row.rewardRows ?? ((row.rewardTitle || row.compactTitle) && row.items ? [row] : []));
  const items = [...gifts, ...activities].flatMap(row => row.items);
  for (const [label, amount] of [
    ['Designation Selection Permit', '1'], ['Vetted Weapon Supply', '1'], ['Endministrator’s Token', '1'],
    ['Farsight', '1'], ['Bunny Quintet I', '1'], ['OrbiPom-Pom', '1'],
    ['Blood Unbound Headhunting Permit', '5'], ['Sprout the Goldtassels Headhunting Permit', '5'],
  ]) assert.deepEqual(items.filter(item => item.label === label).map(item => item.amount), [amount], label);
  assert.deepEqual(items.filter(item => item.label === 'Basic Headhunting Permit').map(item => item.amount), ['5', '2']);
  const amounts = rows => rows.flatMap(row => row.items.filter(item => item.label === 'Oroberyl')
    .map(item => [row.rewardTitle || row.compactTitle || row.title, item.amount]));
  assert.equal(gifts[0].amount, '16,500+ Oroberyl');
  assert.deepEqual(amounts(gifts), [
    ['Anniversary gifts', '2,000'], ['Monthly Pass', '6,000'], ['Festive Gifts', '3,000'],
    ['Fortune', '5,000+'], ['Footprints', '500'],
  ]);
  assert.deepEqual(amounts(activities), [
    ['Main Mission Early Unlock', 'Unknown'], ['Cretaceous Ark', '1,500'], ['Shattered Protocol', '2,000'],
    ['Carly’s Trek', '1,500'], ['Starlit Campsite', '120'], ['Echoes of War', '300'],
    ['Umbral Monument', '≈1,200'], ['Invitation to Return', 'Unknown'], ['Pallid Anomaly', '500'],
    ['Warfarin’s Workday', 'Up to 120'],
  ]);
});

test('2.0 keeps concert purchases and crossover packs out of free event rewards', () => {
  const { paidOffers, rewards, stories, highlights, program } = read('patches').previews.find(row => row.version === '2.0');
  const concert = paidOffers.filter(row => row.source === 'https://x.com/AKEndfield/status/2137901448679534904');
  assert.deepEqual(concert.map(row => row.title), [
    'Darkshade’s Linger', 'Cosmic Echoes Collection Pack', 'Echoes of Protocol Collection Pack',
  ]);
  for (const offer of concert) {
    assert.equal(offer.when, 'Jan 10 · 19:30 UTC+8');
    assert.match(offer.description, /next version maintenance/);
    assert.match(offer.description, /once|limit one/i);
  }
  assert.equal(concert[0].amount, '18 Origeometry');
  assert.match(concert[0].description, /24 Origeometry/);
  assert.deepEqual(concert[1].items.map(item => [item.label, item.amount]), [
    ['Metal Scar Disco', '1'], ['Choir of All Universe profile', '1'], ['Oroberyl', '1,500'],
  ]);
  assert.equal(concert[2].items.filter(item => item.label.endsWith('sticker')).length, 3);
  assert.ok(paidOffers.some(row => row.title.includes('Wandering Call') && row.description.includes('weapon shells')));
  const free = [...rewards, ...stories, ...highlights, ...program];
  assert.ok(free.every(row => !paidOffers.some(offer => offer.title === row.title)));
  assert.doesNotMatch(JSON.stringify(free), /Metal Scar Disco|Echoing Loop|Darkshade’s Linger/);
});

test('2.0 keeps pre-update sign-ins, conditional invites and the main mission token distinct', () => {
  const { rewards, highlights } = read('patches').previews.find(row => row.version === '2.0');
  // The previous reader assigns activity fragments by position. Keep its list stable until app activation.
  const extra = highlights.filter(row => row.rewardTitle);
  assert.deepEqual(extra.map(row => row.rewardTitle), ['Invitation to Return', 'Endministrator’s Token', 'Pallid Anomaly']);
  assert.ok(extra.every(row => !row.compactTitle && !row.rewardRows));
  const early = highlights.filter(row => row.preUpdate);
  assert.equal(early.length, 1);
  assert.equal(early[0].title, 'Pallid Anomaly');
  assert.match(early[0].description, /Break the Siege.*three days.*December 31, 2026 at 12:00 server time.*maintenance/);
  assert.equal(early[0].endsAt, undefined);
  assert.deepEqual(early[0].items.map(item => [item.label, item.amount]), [['Oroberyl', '500'], ['Basic Headhunting Permit', '2']]);
  const details = new Map([...rewards, ...highlights].map(row => [row.title, row.description]));
  assert.match(details.get('Invitation to Return'), /returning player links your code/);
  assert.match(details.get('Endministrator’s Token'), /main missions/);
  assert.match(details.get('Anniversary Monthly Pass'), /December 29.*February 1 at 04:00 server time/);
  assert.match(details.get('Festive Gifts'), /January 28 at 11:59 server time/);
  assert.match(details.get('Headhunting permits'), /January 28 at 11:59 server time.*12:00.*maintenance/);
  assert.match(details.get('Purrchena and Dessert Moment'), /Chartered and RE-Factor Headhunting.*Arsenal and RE-Factor Issues/);
  assert.match(details.get('Weapon shells'), /six copies.*Protocolized Weapon Patterns.*mail/);
});

test('2.0 separates the web claim deadline, launch date and anniversary code', () => {
  const { previews } = read('patches');
  const guide = previews.find(row => row.version === '2.0');
  assert.equal(guide.launchDate, '2027-01-07');
  assert.equal(guide.registration.source, 'https://endfield.gryphline.com/en-us/news/8984');
  assert.equal(guide.registration.url, 'https://endfield.gryphline.com/version_briefing/latest?source_from=official');
  assert.equal(new Date(guide.registration.endsAt).toISOString(), '2027-01-06T20:00:00.000Z');
  assert.match(guide.registration.description, /Pre-Register.*Claim Rewards/);
  const code = guide.rewards.find(item => item.code === 'ENDFIELDV2');
  assert.match(code.description, /maintenance.*107,000 T-Creds/);
  assert.equal(code.endsAt, undefined);
  assert.deepEqual(guide.announced.operators.map(item => item.title), ['Warfarin', 'Namtch']);
});

test('2.0 groups confirmed changes separately from program announcements and links shared skin details', () => {
  const { previews, skins } = read('patches');
  const { highlights, stories, rewards, program, notice } = previews.find(row => row.version === '2.0');
  assert.equal(read('news').posts.find(post => post.id === '8984').url, notice);
  assert.deepEqual(new Set(highlights.map(row => row.group)),
    new Set(['headhunting', 'pass', 'events', 'gameplay', 'equipment', 'quality']));
  const changes = new Map([...highlights, ...stories, ...rewards].map(row => [row.title, row.description]));
  assert.equal(changes.size, highlights.length + stories.length + rewards.length);
  for (const { title } of program) assert.ok(!changes.has(title), title);
  assert.ok(program.some(row => row.title.includes('Wandering Earth')));
  assert.ok(program.some(row => row.description.includes('shopkeeping')));
  for (const [title, amount] of [
    ['Cretaceous Ark', '1,500'], ["Carly's Faraway Frontiers Trek", '1,500'],
    ['Shattered Protocol: Template Framework', '2,000'], ['Footprints of Our Journey', '500'],
    ['Fortune Connect-and-Win', '5,000'],
  ]) assert.ok(changes.get(title).includes(amount + ' Oroberyl'), title);
  assert.match(changes.get('Fortune Connect-and-Win'), /February 3 at 12:00 server time.*maintenance/);
  assert.match(changes.get('Main Mission Early Unlock: Gypsosia'), /Break the Siege.*Events/);
  for (const row of skins.filter(skin => skin.version === '2.0')) {
    for (const title of [row.accessoryTitle, row.weaponShellGuideTitle].filter(Boolean)) {
      assert.ok(highlights.some(h => h.title === title && h.group === 'equipment'), title);
    }
  }
});

test('announced skins have unique artwork paths and link to their operators and source', () => {
  const { skins } = read('patches');
  assert.equal(new Set(skins.map(row => row.id)).size, skins.length);
  for (const skin of skins) {
    assert.match(skin.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(operators.some(op => op.id === skin.operatorId), skin.operatorId);
    assert.ok(patches.some(patch => patch.version === skin.version) ||
      videos.some(video => video.version === skin.version), skin.version);
    if (skin.image) assert.equal(skin.image, `/endfield/skins/${skin.id}.webp`);
    if (skin.artwork) assert.equal(skin.artwork, `/endfield/skins/${skin.id}-artwork.webp`);
    if (skin.source) assert.equal(new URL(skin.source).protocol, 'https:');
  }
  const reveal = videos.find(video => video.version === '2.0');
  for (const [operatorId, name, portrait, weaponShell] of [
    ['chr_0004_pelica', "Sunshine's Regression", 'Wreath of Warmth'],
    ['chr_0030_zhuangfy', 'Court of Shedding Plum', 'Fragrance of Winter', 'Bloom in Aqueous Amber'],
  ]) {
    const skin = skins.find(row => row.operatorId === operatorId && row.name === name);
    assert.ok(skin?.image, name);
    assert.equal(skin.version, reveal.version);
    assert.equal(skin.portrait, portrait);
    assert.equal(skin.weaponShell, weaponShell);
    const source = new URL(skin.source);
    assert.equal(source.hostname, 'www.youtube.com');
    assert.equal(source.searchParams.get('v'), reveal.youtubeId);
    assert.match(source.searchParams.get('t'), /^\d+s$/);
  }
});

test('2.0 keeps the free login gift distinct from the discounted Adornments Mall bundle', () => {
  const { skins } = read('patches');
  const perlica = skins.find(row => row.id === 'perlica-2-0');
  const fangyi = skins.find(row => row.id === 'zhuang-fangyi-2-0');
  const stream = 'https://www.youtube.com/watch?v=-VuvS4nX5qs&t=';
  assert.match(perlica.obtain, /log in.*free/i);
  assert.equal(perlica.price, undefined);
  assert.deepEqual(perlica.offer, {
    type: 'login',
    source: stream + '2982s',
    priceSource: stream + '2952s',
    discount: { origeometry: 68, usd: 16.99 },
    regular: { origeometry: 84, usd: 21.99 },
  });
  assert.match(fangyi.obtain, /Adornments Mall/);
  assert.deepEqual(fangyi.offer, {
    type: 'bundle',
    source: stream + '2920s',
    discount: { origeometry: 98, usd: 23.99 },
    regular: { origeometry: 128, usd: 29.99 },
  });
});

test('operator stories resolve to reviewed narrative events and their own covers', () => {
  const { operatorStories } = read('patches');
  const events = new Map(calendar.flatMap(v => v.entries.map(e => [e.id, e])));
  const byOperator = new Map(operatorStories.map(row => [row.operatorId, row]));
  assert.equal(byOperator.size, operatorStories.length);
  assert.equal(new Set(operatorStories.map(row => row.eventId)).size, operatorStories.length);
  // English achievement names keyed by the suffix in achv_quest_<suffix>, through 1.7.
  const reviewed = {
    wolfgd: 'Lone Wolf', laevat: 'Let Fire Consume the Ashen Past',
    yvonne: 'Love, Scream & The Prototype', aglina: 'Letter From a Messenger',
    wulfa: 'The Red Knight', mifu: 'A Fistful of Reflections', camille: 'Danse Macabre',
    liino: 'Like a Star Streaking Through the Boundaries', typhoea: 'A Winter Dream Fogged Deep in the Woods',
    minghe: 'Back to the Rustics', sweetpie: 'I Dream of Honey Waffles',
  };
  const names = {};
  for (const { operatorId, eventId, name, cover } of operatorStories) {
    assert.ok(operators.some(op => op.id === operatorId), operatorId);
    const suffix = operatorId.split('_').at(-1);
    if (eventId.startsWith('1-0-')) {
      assert.equal(cover, '/endfield/events/' + eventId.slice(4) + '.webp');
      names[suffix] = name;
    } else {
      const event = events.get(eventId);
      assert.equal(event?.kind, 'Narrative Event', eventId);
      assert.ok(event.cover, eventId);
      assert.equal(name, undefined);
      assert.equal(cover, undefined);
      names[suffix] = event.name;
    }
  }
  for (const [suffix, expected] of Object.entries(reviewed)) assert.equal(names[suffix], expected);
});
