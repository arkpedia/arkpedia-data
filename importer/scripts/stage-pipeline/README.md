# The stage dataset, built from public gamedata

`build.mjs` writes every stage file the site serves. It replaces a private
pipeline this repo used to depend on, and it is verified against that pipeline's
output rather than by inspection: `verify.mjs` compares field by field against the
committed `data/stages/`.

```bash
node scripts/stage-pipeline/verify.mjs           # every field, all 3,315 table-backed stages
node scripts/stage-pipeline/verify.mjs zone act  # narrow it to named fields
```

As of the port, every field matches. The geometry (2,804 maps, 1,233 conditional
files, the 77-key tile legend) reproduces with zero semantic differences.

The one field that used not to match was `drops[].measured`, the Penguin Statistics
per-run rate, which drifted on 16 stages because Penguin had recorded more runs since
the oracle was built. That field is gone: it was the only non-gamedata input and the
only one that changed without the game changing, so it made the daily refresh open a
pull request most days for numbers nobody read.

## What each module owns

| module | what it answers |
| --- | --- |
| `gamedata.mjs` | where the EN tables and level files are, the CN level fallback (`levelFile`), and the strict `levelKey` join |
| `text.mjs` | the record markup stripper, and `list()` for fields that are sometimes `{}` |
| `names.mjs` | `slug`, `stageSlug`, variant kinds, and the `SlugSet` that breaks code collisions |
| `records.mjs` | identity: code, name, variant, zone, order, costs |
| `story.mjs` | the Act above the Episode, and which event a zone belongs to |
| `contents.mjs` | the 165 content entries and which one each stage is filed under |
| `dates.mjs` | Global release date per content entry, one rule per kind |
| `drops.mjs` | declared rewards, whether they repeat, and the game's rarity wording |
| `level.mjs` | the fight: battle parameters, enemy tallies, the fragment clock |
| `geometry.mjs` | the map: grid, routes, waves, enemy configurations |
| `encode.mjs` | re-encoding geometry to the shape the pages read, losslessly |
| `keyorder.mjs` | published key order, so two runs produce the same bytes |
| `preview.mjs` | which committed render belongs to which stage |
| `synthetic.mjs` | the 815 stages that exist only as a level file |

## Level files from two mirrors

The EN mirror drops a level file once Global has no way to play the stage: 300 of
them in 2026-09, among them every stage of Trials for Navigator #1-#4, Children of
Ursus and Vigilo. The CN mirror still carries them, and the release already pins one
CN source (`scripts/content/cn-tables.mjs`, composed under
`.cache/upstream/cn-resource/gamedata`), so `levelFile()` falls back to it: EN wins
wherever both have the file, the lookup is case-insensitive, and a map read from CN is
written with `source: "cn"` (only then, so every EN map keeps its bytes). The stage page
says so under the map. A CN level names its stage-local enemies in Chinese; those names
are replaced with the EN handbook name of the enemy each one varies, or dropped.

Only a stage the EN tables already name reads a CN level. `levelIds()` lists the EN
folder alone, because a level file there becomes a stage record even without a
stage_table row (`synthetic.mjs`), and CN-only stages never arrive by design.

There are three declared exceptions, all in `levelfiles.mjs`. The first is `cnSeasonLevels()`: the operations
of a Contingency Contract Battleplan season the CN season table lists and the EN one does
not yet (CCB #5 in 2026-11). CN runs a season about half a year ahead on maps readers
prepare for, and its contracts are already published from CN snapshots. A level is
admitted only if it is in `obt/crisis/v2/`, its season number is a CN season row and not
an EN one, and the EN mirror has no such file. The season is filed as `Battleplan #5`
(its CN name is not shown) with no Global release date, its maps are written with
`source: "cn"`, and when Global runs the season the EN files and EN season row take over
with nothing to remove. `scripts/tests/test-cn-battleplan-levels.ts` holds the rule to
that width.

The second is `matrixLevels()`: the Holographic Combat Matrix (client name `recalRune`),
a mode that re-runs story stages under fixed rules. Its stages are the rows of
`recalRuneData` in `crisis_v2_table`, with no stage_table row on any server, so the family
is driven by that table and by nothing else: a batch is read from the EN table where EN
lists it and from the CN table otherwise, and each listed level is read from the EN
mirror where it has the file and the CN mirror otherwise. A file in `obt/recalrune/` that
no table lists is not admitted. The stage build requires all listed maps to be present.
The Global table comes from the pinned YoStar mirror because the EN map mirror can
omit `recalRuneData`. The same stage build writes `data/ccb-matrix.json` for the app,
including original CN names and indicator text, Global translations, and rune effects.
Batch and stage IDs join the two clients. Missing translations on a listed Global batch
or losing an existing Global batch fails the stage before it swaps outputs.

The records are filed under a content kind of their own, `holographic_combat_matrix`, one
entry per batch (`recalRune_season_1`, name `Holographic Combat Matrix`, label
`Batch #1`), so they mix neither with the Battleplan seasons that share the table nor
with the story stages they recreate. A record's slug is its stage id
(`level_recalrune_01-01`): the build refuses to write one named anything else, because
the mode's page finds it by that. Its `code` is the recreated stage's (`7-18`), its `name`
is the EN table's or null (no Chinese name is published), and `source_servers` says which
server's table listed it and which mirror its level file came from; a CN map also carries
`source: "cn"` like any other. The Global release date is the EN table's batch start, so
it is empty until EN lists the batch. `build-mode-exclusions.mjs` keeps the kind out of
the stage list (the records stay), which also means the index-driven steps (devices,
enemy appearances) skip it; every enemy in the eight records already has an enemy record.
There is no render: the CN art's `map/` has none for these levels, and
`import-stage-renders.mjs` plans renders for stage_table rows only, so no fallback is asked
for a mode level. `scripts/tests/test-matrix-levels.ts` holds the rule to that width.

The third is `cnTopicLevels()`: an Integrated Strategies theme the CN
`roguelike_topic_table` lists and the EN one does not (IS7, `rogue_6`, in 2026-12; the IS
planner already offers it from the CN tables). A level is admitted only because that theme's
CN stage rows name it (`levelId` and `levelReplaceIds`) and a mirror carries it, EN first;
a file merely sitting under `obt/roguelike/` is not, nor is a level another content already
registered. The theme is filed like any other (`IS7`, `contents.mjs`), under the CN client's
name and with no Global release date, and its stages are slugged as every IS stage is
(`isw-no_level_obt_roguelike_ro6_level_rogue6_1-1`). Unlike the other two families, its
records keep the CN client's text until Global ships the theme, as the planner does:
`tableLevelMetadata()` reads the theme's CN names and descriptions (and only those; the CN
table writes a line break as a backslash and an n, which becomes a newline), `forGlobal()`
keeps a stage-local enemy's Chinese name where Global has no English one, and the enemies
only CN has (`cnOnlyEnemies()`, `level.mjs`) are named in Chinese and slugged by id, on
this theme's stages and maps alone. `build-enemy-records.mjs` files those enemies under the
theme with id-named icons. When the EN table lists the theme, every EN table and level file
takes over on the next refresh: the records and their maps keep their slugs, the names turn
English, the enemy bundle is renamed with its theme, and an enemy whose slug changes takes
its appearance rows along. `scripts/tests/test-cn-is-topic-levels.ts` holds the rule to that
width. On the pins of 2026-12-21 (EN `fe3f9e8`, CN Kengxxiao `c9e0261`): 113 records and maps, 36 of them a variation of another, and
31 enemy records; no other stage record, map or enemy record changed.

Rehearsed on the 2026-09-25 pins: 186 more maps, 321 stage records gaining a map, and
mapless contents down from 15 to 1 (Operational Intelligence, which no mirror carries).
Once a release carries them, losing them is a 6% drop in `stageMaps`, which the
completeness gate refuses (`scripts/content/check-completeness.mjs`, 2% at most).

## Four traps, all of them load-bearing

**The markup stripper has to stay narrow.** 24 stage names really are
angle-bracketed — `<Collected Anecdotes>` — so a blanket `<[^>]*>` empties them.
There are four different strippers upstream and they are not interchangeable; each
module carries the one that belongs to its output.

**Gamedata's list-shaped fields are sometimes an empty dict.** 426 stage rows carry
`unlockCondition: {}`. That is falsy in the Python this replaces and truthy in JS,
so every such field goes through `list()`.

**Python sorts strings by code point.** `'Zealot'` precedes `'archer'`.
`localeCompare` would silently reorder every mixed-case tie in every enemy list.

**Row 0 is the bottom row.** Upstream stores the tile grid top row first and route
positions bottom row first. Getting the flip wrong mirrors every map vertically and
still looks like a map.

## What is deliberately not reproduced

Two content entries upstream carries — `event/act17d1` and `event/act42d0` — are
minted by its ENEMY collectors from mode tables that name enemies without any
stage or level file. No stage references either, so a stages pipeline has nothing
to file under them.

Python writes `0.0` where `JSON.stringify` writes `0`. Float-ness is a property of
the source literal and is lost at `JSON.parse`, so the committed files differ from
a fresh build in that spelling alone. The first refresh normalises them.

New renders for a new event still need the upstream image repos: this pipeline
decides which stage points at which render, and resolves it against
`public/stages-images/` in this repo, but it does not fetch new artwork.

## Coverage and publication guarantees

The build refuses to swap output if any Global stage-table ID is missing or any
ID/slug is duplicated. The `stage-coverage` invariant runs after index enrichment:
every retained record must be indexed, only declared content/type exclusions may
be absent, every geometry reference must exist, and the source checkout must match
the run pin. Its deterministic `data/stage-coverage.json` records the source commit,
table hash and counts. A failed or rolled-back dataset/index step fails this invariant
and the release, so yesterday's stages cannot count as a fresh import.

Episodes 9 onward take dates from their Global story-review rows without an episode
allowlist. Episodes 0–8 retain the documented corrections; missing dates remain null.
CN maps only restore Global-known stages; CN schedules are never Global release dates.

After publication and the existing cache wait, `check-served-stages.mjs` checks each
live deployment of the current channel: `/stages/browse` must name the compiled release,
its immutable stage index must match the manifest byte count/hash, and the newest dated
Global story/event content pages must serve that release and source date. Bounded
retries accommodate ISR. Stale pages, bundled fallback, 404s and corrupt indices fail
the workflow explicitly. This check does not redeploy or trigger another refresh.
