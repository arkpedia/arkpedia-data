# The importer

`importer/` refreshes the game records in `source/` from the game's tables and public mirrors.
It is every refresh step of the Arkpedia application's nightly **Prepare content release** that
reads no site code, moved here so that data and the code that makes it live together, and run on
GitHub's runners (this repository is public, so they cost nothing).

## How it runs

`.github/workflows/import.yml` (**Import game records**):

1. checks out `main` and installs `importer/`'s dependencies (`package.json`, the two
   `requirements.txt`, flatc);
2. runs `importer/scripts/content/run-imports.sh` from `importer/`, whose `data/` and `public/`
   are links to `../source/data` and `../source/public`, so every step reads and writes the records
   in place, with the same paths it has in the application;
3. after a successful import on `main`, commits changed `source/` records to **`imports`** and
   asks the application's **Editorial content** watcher to check for waiting work.

It never pushes to `main`: `scripts/validate-release.mjs` refuses `source/` changed without its
compiled `release/`. The application compiles the release from `imports` (its `data_ref`) and
publishes source and release to `main` together, as it does for `editorial`.

**Immediate publication checks.** A new full import has a subject such as
`Import game records (2026-12-31, ready)`. Patch and selected-stage runs retain `, patch`.
Failed invariants, cancellation before publication, unchanged records and duplicate snapshots
on the same base leave the waiting branch alone. Nonfatal stages still roll back independently.
Only a successful job with a new push starts the isolated watcher request. The application
checks the current branch and any busy preparation, then uses its normal compiler and release gates.

Enable the matching watcher in `arkpedia/arkpedia` first. In `arkpedia/arkpedia-data`, set the
Actions secret `ARKPEDIA_WATCHER_TOKEN` to a dedicated fine-grained token restricted to
`arkpedia/arkpedia` with **Actions: Read and write**. The job checks out no code and sends only
`ref=main` to the `editorial-content.yml` workflow dispatch endpoint. Missing credentials or
a rejected request produce a warning. The scheduled watcher and nightly compile remain enabled.

**The nightly order** is the asset repositories' syncs, then the import, then the application's
compile. GitHub starts each scheduled run hours late, by different
amounts (the syncs' 16:07-16:31 UTC crons started at 20:35-21:15 on 2026-10-27..29). A scheduled
import waits up to 45 minutes for each sync's run of the day before it pins the asset repositories
(`importer/scripts/content/asset-syncs.mjs`), and the compile waits for the day's import the same
way.

**After a game patch** the import does not wait for the night:
`tools/dispatch-timer` starts `.github/workflows/client-version-dispatch.yml` every ten minutes
with an hourly scheduled fallback. It checks whether a region's client
is past the published tables and its mirror already carries the new version, and if so starts
`import.yml` with `reason: patch`. That import's commit on `imports` says "patch", and the
application's content watcher compiles it as soon as it sees it.

**Some stages, by hand.** `import.yml` with `stages: story-map` (comma-separated; the admin's
story map refresh starts it this way) includes `story-board` and `story-manga`, with `staged-art`, which publishes
the art they staged, and `completeness`, the release's gate. Every other record stays as last
published, the stages it passed over keep their quarantine holds, and the run is named
"Import stages: story-map" so the admin can find it. Its commit says "patch", with the stages in
the body, so it is compiled at once. When `imports` holds an import the application has not
compiled yet, the run starts from those records (with main's importer) instead of dropping them.
It neither opens nor closes the "Import failing" and "Guide suggestions" issues, and art it leaves
out is held under `staged-art-selected`, which the next whole import clears. A name the refresh
does not declare fails the run before any stage; blank runs every stage.

The same check discovers recent event announcements on the official EN news site by
comparing their IDs with the published news cache. A new announcement can trigger an
import before the client patch, without waiting for new mirror tables. Running imports
are not replaced; dispatches for news are limited to one per hour, and an unchanged
failed batch is not retried for 24 hours. An unreadable news list or missing baseline
does not count as new content. GitHub scheduling and the import/publication runtime
still add latency; this is not an instant social-media listener.

The `announced-windows` stage reconciles uniquely named EN events and banners from
cached official notices, as well as Joint Operation announcements (dates and 6★/5★
lineups), and `recurring-banners` reconciles shipped EN Joint Operation client pools
(`NORM_EN_*` named `Joint Operation`) via `global-client-banners.mjs`. Stage-phase
durations, banner durations and shop closes stay separate. Collaboration prefixes in
section headings are accepted. Ambiguous event identities and unreadable stage durations
retain the previous record and enter quarantine. Confirmed records include the official
source URL and populate EN's regional schedule even before the client's activity/pool
exists; JP/KR require their own confirmation. The official notice fixture 5092 guards
Thunder in the Azure Dream's November 16 opening, November 30 stage/banner close and
December 7 shop close.

A Story Collection can print the stage interval directly after `EVENT STAGES DURATION:`.
In [notice 5338](https://www.arknights.global/news/5338), stages close December 24,
the Holographic Restorer closes December 27, and Deterministic Chaos and the outfit
shop close December 31. The EN announcement supplies the store name and currency
while the fallback stock and quantities retain CN attribution. A named featured
banner's EN lineup supersedes the forecast only when the six-star headliner
matches and both five-star operators resolve unambiguously. Later catalogue imports
preserve that announced lineup.

Each step runs through the stage runner (`scripts/content/run-stage.mjs`): a step that fails has
its changes put back and costs only its own records. `run-imports.sh` and
`scripts/sync/refresh-stage-data.sh` list the steps.

## Kernel additions

Nightly and patch imports run `kernel-pool` after the EN client, official news and
recurring banners. Selecting `catalogue`, `official-news`, `announced-windows`,
`recurring-banners`, `kernel-pool`, `official-bulletins` or `regional-schedules` also
runs those inputs, both regional schedules and the Kernel check.
From `importer/`, use `node scripts/sync/sync-client-kernel.mjs --dry-run` with
the EN, JP and KR tables at the same pin in `.cache/upstream/en-gamedata`.

### Global

The first successful run records the EN Kernel token IDs and latest rotation in
`source/data/kernel-pool.json`. Later runs compare character IDs and rarities with
the token items at the same pin. A token alone has no start date. A dated roster
change in a cached EN event announcement or a yearly wiki update must match a
client pool and its Global banner. The first consecutive Kernel rotation can also
confirm entry when it features a 5★ or 6★ gaining a token in that same batch.
The importer skips this inference across multiple unseen patches.

4★ additions keep Standard eligibility. A 5★ or 6★ transfer also needs a dated
Standard departure. The simulator reads the separate `Standard Removal Date`
and `Kernel Addition Date` instants in `howToObtain`. For transfers, the older
`characterInfo` field keeps the Standard departure day so a permit offered
between rotations, such as [notice 4814](https://www.arknights.global/news/4814),
can still be checked against its complete 6★ list. Regional overrides stay intact.

Check `source/data/quarantine.json` for `kernel-pending` when evidence is incomplete.
The next import retries automatically. A standalone 4★ token can remain pending
until a dated announcement confirms it. Conflicting evidence or an unresolved
5★ or 6★ transfer at a known effective opening raises a `kernel-pool` hold.
Before updating `imports`, `banner-integrity.mjs --import` blocks these holds
and checks the saved batch against the pinned client and final operator records.

### Japan and Korea

The same stage checks the last 120 days of official notices. It reads the full
Japanese news posts, including event announcements with no scouting headline.
For Korea it checks the official Naver café’s announcements and events for
Kernel, Standard Headhunting and roster adjustment titles. It reads the linked
articles from that café and verifies their IDs and board. The reader accepts
explicit roster changes at 04:00 local time. Rate-ups, selector choices and
undated promises do not supply a transfer date.

[JP notice 4165](https://www.arknights.jp/news/4165) announced both boundaries.
Korea published the [Standard departure](https://cafe.naver.com/f-e/cafes/29703924/articles/1247954)
and [Kernel entry](https://cafe.naver.com/f-e/cafes/29703924/articles/1248889)
separately. The first run also reads [JP notice 765](https://www.arknights.jp/news/765)
and [KR notice 1184143](https://cafe.naver.com/f-e/cafes/29703924/articles/1184143).
Each server needs its own operator IDs, roster, date and matching client opening.
Kernel entry also needs the local token. The stage saves each boundary and its
source URL under `regions` in `source/data/kernel-pool.json`. It writes regional
eligibility dates with the `+09:00` offset and preserves Standard access for 4★
operators.

Pending notices are checked again even outside the discovery window. A feed
outage leaves that region’s announcements for a later import. Conflicting
evidence or a previously listed operator missing from a re-read adjustment
requires review. An image-only announcement or an unfamiliar headline can
leave a new token pending until a readable, dated roster is available.

## Global story reader

From `importer/`, run `node scripts/imports/import-story-reader.mjs` with the
English [game data](https://github.com/ArknightsAssets/ArknightsGamedata/tree/e8da5de2b4534c13faa4f69a8785fc62ad2dfda9/en/gamedata)
in `.cache/upstream/en-gamedata` or set `ARKPEDIA_EN` to its checkout.

Every nightly or patch import runs `story-reader` against the pinned English
tables and scripts. Selecting just `story-reader` also selects `pin-upstream` and
`upstream-en`. The stage reads `story_review_table.json` and its archive metadata
independently of the map and Timo's catalogue. It adds released main chapters,
side stories, vignettes and obtainable operators' records. Main chapters using
`startTime: -1` open at `startShowTime`. Events use `startTime`. Records require
a Global operator release. The reader also imports Relaunch Anchor from the
permanent Reclamation Algorithm archive. The app still handles module entries
and other external catalogue content.

A new group with English dialogue gets its scripts, library link and section
numbers in one import. Missing scripts hold new groups in quarantine and a
missing previously published script fails the stage, retaining the previous
snapshot. Video-only rows have no transcript. When existing chapters gain
sections, script paths preserve the old indices, including gaps and repeated
titles. New sections get unused numbers.

The optional `importer/story-catalogue-supplement.json` adds 946 English
parts for Story package `cd758bf6`. The first 935 use the unmodified [English
archive at 40b8daff](https://github.com/ArknightsAssets/ArknightsGamedata/tree/40b8daff438a09f3b560b807a8b1c69f16545fda/en/gamedata).
It includes 490 module descriptions, 224 earlier Integrated Strategies
bookmarks and 221 other parts. Five more scripts come from the [archived
English client at 0d714c54](https://github.com/PuppiizSunniiz/ArknightsGameData_YoStar/tree/0d714c5426d7f3d947607122eab688fa72d5f4eb/en_US/gamedata/story/activities).
The importer checks the exact Git blob for each of the four `act1sandbox`
scripts and the `act17d1` opening. Another six `act13mini` stories use the
[reader's English archive at e51a17c6](https://github.com/akgcc/akgcc.github.io/tree/e51a17c62db332f19f1b031095c3cd6d2472d5c4/gamedata/en_US/story/activities/act13mini).
Both the archived blob IDs and the script paths and names from the current
`story_review_table` must match. The nightly job leaves this file alone. It
has no audio and adds no profiles to People. The app verifies a pinned
revision and digest before splitting the file into individual episodes.

To reproduce this snapshot, use a matching app checkout with dependencies
installed and the Story parser from `7a4c9dc0`. Run from the app root with
`DATA` and `EN` set to the absolute paths of the data and English checkouts.
Point `ARCHIVE` at a directory containing those two archived checkouts,
each named with its full Git revision. Only the eleven text files are needed.

~~~sh
node --import tsx "$DATA/importer/scripts/imports/story-catalogue-supplement.mjs" "$EN" "$ARCHIVE"
node --test "$DATA/importer/scripts/tests/test-story-catalogue-supplement.mjs"
~~~

The archived catalogue preserves labels and sparse positions. Chapter notes
and interviews follow numeric file order. Il Siracusano uses the ten named
task sequences and the destination in each option record. These are mappings
from the English files. The old catalogue omitted their paths. Confirm the
assignment against a newer public index before updating the pin. Keep both
bookmarks where a legacy entry repeats, including IS2's named endings.
Leave film-only rows and missing scripts external.
Contingency Contract uses the short `crisis_sys` title sequence for Intro
and the distinct event-loaded training script for System. The mapping is
inferred from game triggers and titles. No current Timo CC page was available.

### Optional in-battle transcripts

The five `importer/story-battle/*.json` files contain text and response
options for 180 distinct stages in 71 existing chapters in each language.
All five editions have 506 parts and 1,898 rows each, including 1,673
named turns and 13 decisions offering 18 responses. Each stage keeps
its own stage ID, game level, source paths and exact regional blob IDs.
Its anchor is a placement hint in the archived catalogue. Never treat it
as a numbered episode, marked part or progress address.

From the app root, point `EN` to the pinned `40b8daff` checkout. For a
complete checkout use `-` for both optional paths. A sparse checkout can
use a second levels checkout and a Git object pack containing the missing
blobs. The importer verifies every primary object against the same tree
and disables lazy fetching. Set `ARCHIVE` as for the catalogue below.
BW-S-1 also requires the [archived level and Chinese text](https://github.com/Kengxxiao/ArknightsGameData/tree/c9e02612fd2129653135c27b6e4409440caf14cf/zh_CN/gamedata)
at `c9e02612…/zh_CN/gamedata` and the [Taiwan client](https://github.com/aelurum/ArknightsGameData/tree/4fca9d4bb1fe0e7594e3004b9bb7326a19939ffc/zh_TW/gamedata)
at `4fca9d4b…/zh_TW/gamedata`. Use both copies of
`levels/activities/act13mini/level_act13mini_sub-1-1.json`.
Under the corresponding English, Japanese, Korean and Chinese roots,
include `story/activities/act13mini/level/act13mini_sub1-1_{a,b}.txt`.
Every archived object has its own Git blob ID. Both levels must call
the two scripts in wave zero, fragments 2 and 5. The menu keeps Chill
Out as its final numbered episode.

~~~sh
node "$DATA/importer/scripts/imports/story-battle.mjs" "$EN" "$LEVELS" "$OBJECTS" "$ARCHIVE" --check
node --test "$DATA/importer/scripts/tests/test-story-battle.mjs"
~~~

Level story and dialogue actions follow wave order. Explicit before and
after keys surround them. The TR-6 closing sequence was checked against
[the indexed English transcript](https://arknights.timo.beer/main/chapter-0/tr-6-battle)
on January 1, 2027. GT-4 and 16-17 have exact identifiers in the story
table and corresponding stage gates. A gate alone is insufficient. The
AMa-10 terminal names 17-17 as a prerequisite but belongs to the 17-18
level. Only choices followed by a common predicate are accepted. None
of the stage data changes the live library, game actions, People or media.

The [14-11 operation transcript](https://arknights.wiki.gg/wiki/14-11)
and [PRTS](https://prts.wiki/w/14-11) corroborate one opening line by
Logos and three by Nezzsalem when he is
the remaining enemy. The output uses only the pinned regional game files
`obt/tutorial/level/main_14-10_a` and `main_14-10_b`. A dedicated guard
checks the chapter, before-episode anchor 20, level, predefined operator,
enemies, English blob IDs and line counts. This exception establishes
reading order for that pair alone. The level has no ordinary dialogue
call, and game trigger timing remains unverified.

Two more level-specific exceptions use the same strict checks. The
[BB-9 transcript](https://arknights.wiki.gg/wiki/BB-9) corroborates
17 lines in order. [PRTS](https://prts.wiki/w/BB-9) also identifies
the three lines in `act33side_09_s`, placed after `e` and before `f`.
The [TA-11 transcript](https://arknights.timo.beer/side/first-of-a-thousand-autumns/ta-11-battle)
corroborates all 25 lines of `act49side_11_a`. These references establish
which existing scripts belong together. The importer reads text only
from the pinned regional game files.

### Optional Integrated Strategies and Reclamation Algorithm reading

`importer/story-lore/*.json` contains text and table relationships, independent
of numbered episodes. Each language is a separate artifact. Read only the
selected theme in the browser. The ten English themes contain 11,235 entries.
Japanese has 11,233, Korean 11,234, Simplified Chinese 11,301 and Traditional
Chinese 10,209 in nine themes. Count identical scripts with aliases once.
Differences reflect both repeated scripts and the regional IS7 releases.
Each edition has the 422 Fungimist records and 418 Fire Within the Sand
table records plus the latter's 89 scripts after the generic NPC exclusion.

Use the same `40b8daff` checkout, level checkout and local object directory as
the battle importer. Put the twelve historical and regional JSONs under
`$HISTORY/<revision>/{en_US,ja_JP,ko_KR,zh_CN,zh_TW}/gamedata/excel/`. The importer
checks their SHA-256 values before projecting each table.

- `roguelike_table.json` uses [Fungimist's 2021 client](https://github.com/Kengxxiao/ArknightsGameData/blob/1be695b5f0b768dc2db6702fa6d0c9d8438ed601/en_US/gamedata/excel/roguelike_table.json),
  also used by `scripts/build-is1-archive.mjs`, for English, Japanese and Korean.
  Use the [June 2021 Taiwan table](https://github.com/aelurum/ArknightsGameData/blob/d410def93ce625273635667a5509073be3dc6b33/zh_TW/gamedata/excel/roguelike_table.json)
  for Traditional Chinese. The later Taiwan table at `cbe21b11` contains Simplified Chinese.
- `sandbox_table.json` uses the Fire Within the Sand client for
  [YoStar regions](https://github.com/PuppiizSunniiz/ArknightsGameData_YoStar/blob/0d714c5426d7f3d947607122eab688fa72d5f4eb/en_US/gamedata/excel/sandbox_table.json),
  [Simplified Chinese](https://github.com/Kengxxiao/ArknightsGameData/tree/c9e02612fd2129653135c27b6e4409440caf14cf/zh_CN/gamedata)
  or [Traditional Chinese](https://github.com/aelurum/ArknightsGameData/tree/3c14731ed552fe5e86c9684185423734e4e981c8/zh_TW/gamedata).
  Include the same revision's `gamedata/story/activities/act1sandbox/`
  directories `battleavg`, `guide` and `training` beside each edition's Excel
  directory. Each locale has 90 scripts with an aggregate digest over their
  relative paths and original bytes. Omit the generic NPC fallback.
- `sandbox_perm_table.json` uses the [stage importer's YoStar revision](https://github.com/PuppiizSunniiz/ArknightsGameData_YoStar/blob/57c5d4b7459e0ea015fe3a106a3a89fdbda7d98b/en_US/gamedata/excel/sandbox_perm_table.json)
  for the missing V3 hierarchy only. V3 dialogue and items, the V2 tables,
  the Chinese V3 hierarchies and the 13 IS4 challenge books use `40b8daff`.
- The present game archive repeats its Simplified Chinese IS1 and RA1
  tables for every language. Use only the IS1 table for Simplified Chinese.
  Traditional Chinese lacks IS7 at the current pin. The reader discloses
  the English fallback for this theme.

~~~sh
node "$DATA/importer/scripts/imports/story-lore.mjs" "$EN" "$OBJECTS" "$HISTORY" "$LEVELS" --check
node --test "$DATA/importer/scripts/tests/test-story-lore.mjs"
~~~

The four IS2 boss operations use their exact level references. Resolve each
speaker from the matching portrait followed immediately by its explicit name
in the regional endings. The IS5 guide uses the DUEL node title and Nymph's
avatar. Both are transcript additions with no gameplay actions.

IS results come only from `nextSceneId`. When an ending report names an
event and choice IDs, show those as related choices. Do not reconstruct
possible outcomes from neighboring names or numbers. RA events list their
own choice IDs and lack explicit next scenes. Reclamation dialogue decisions
instead carry numbered values and explicit predicates. Keep nested alternatives
separate, including conditional responses. For Tales Within the Sand use the
source NPC dialogue order. The retired Fire Within the Sand game has no such
table. Group its scripts by their source identifiers without assuming an unlock
path. The chapter menu links to existing entries and never adds numbered slots.

### Optional activity tutorials

The activity stage table and its level actions identify two BF-1 scripts,
one BF-3 and five UO-TR-1 scripts. The five language files in
`importer/story-tutorials` preserve 32 spoken turns and 21 instructions
each. Resolve the four portrait aliases from the localized game variables,
operator table and named lines in the BF-3 ending. This text has no
numbered story slots or simulated player actions.

~~~sh
node "$DATA/importer/scripts/imports/story-tutorials.mjs" "$EN" "$LEVELS" "$OBJECTS" --check
node --test "$DATA/importer/scripts/tests/test-story-tutorials.mjs"
~~~

### Optional regional companion text

The four `importer/story-catalogue-languages/*.json` files contain only text
and reply structure for the immutable English companion. Run from the same
app root with the pinned `40b8daff` game tree in `EN`. Provide a local Git
object directory holding the regional blobs as `OBJECTS`, or `-` for a
complete checkout. No network or media access is needed. The compiler reads
the 433 distinct script paths, the `text_leave` reply, the Rat King name in
`level_act5d0_ex01_end`, and the activity, character and module tables in
each region. The app parser must include `storyDoctor.ts` and `readerLanguage.ts`.
Use the same `ARCHIVE` as the English companion. Its `0d714c54…` directory
must also contain `{ja_JP,ko_KR}/gamedata/story/activities/` with the four
`act1sandbox` scripts and the `act17d1` opening. The corresponding
Chinese texts use `c9e02612…/zh_CN/gamedata/story/activities` and
`40b8daff…/tw/gamedata/story/activities`. The six `act13mini`
files `level_act13mini_st01.txt` through `level_act13mini_st06.txt`
use `e51a17c6…/gamedata/{ja_JP,ko_KR}/story/activities/act13mini`,
`c9e02612…/zh_CN/gamedata/story/activities/act13mini` and the
[Traditional Chinese game archive](https://github.com/aelurum/ArknightsGameData/tree/4fca9d4bb1fe0e7594e3004b9bb7326a19939ffc/zh_TW/gamedata/story/activities/act13mini)
at `4fca9d4b…/zh_TW/gamedata/story/activities/act13mini`. Include its
`gamedata/excel/story_review_table.json` to verify all six paths and
their order. Each file is checked against its own SHA-256 before parsing.

~~~sh
node --import tsx "$DATA/importer/scripts/imports/story-catalogue-languages.mjs" "$EN" "$OBJECTS" "$ARCHIVE" --check
node --test "$DATA/importer/scripts/tests/test-story-catalogue-languages.mjs"
~~~

Omit `--check` to regenerate. Recalculate each file digest in the app's
catalogue pin after review. Only complete scripts pass structural validation.
All four languages preserve each choice and section index. Module prose may
use different paragraph breaks. Only continuous narration can be regrouped,
with original paragraphs kept in order and divisions at natural sentences
or the Korean award formula. Such positions are marked approximate.
Japanese, Korean and Simplified Chinese each supply 946 positions
including 2,180 lines in eleven archived scripts. Traditional Chinese
supplies 942, missing only `uniequip_002_aphris`, `uniequip_002_mcnist`,
`uniequip_003_blaze2` and `uniequip_003_reed2`. The eleven archived
Traditional Chinese texts differ from their Simplified Chinese
counterparts and match the full English row structure independently.

For a local, unpublished review, commit verified data in its own worktree
before setting `revision` in the corresponding app pins under `config/`
(`story-catalogue-supplement.json`, `story-battle.json` and `story-lore.json`).
Keep `package` and `source` tied to the existing reader and game archives.
Update the per-language digests, including the emitted text shard hashes.
For historical lore, set `archived[theme][language]` to the actual table
source. In the app worktree, run the following with the local data checkout.
It reads only pinned Git objects. A missing object should fail the check.

~~~sh
node scripts/content/seed-story-offline.mjs "$DATA"
STORY_LOCAL_DATA_ROOT="$DATA" node --test scripts/content/seed-story-offline.test.mjs
~~~

**Regional Story titles.** `importer/story-language-titles.json` contains
only chapter, section and in-battle labels for the English reader addresses in
`cd758bf6`. The importer checks the original Git blob ID of each regional
table against the [game tree](https://github.com/ArknightsAssets/ArknightsGamedata/tree/40b8daff438a09f3b560b807a8b1c69f16545fda).
Review titles require the same chapter ID, story ID and script path. The
English code, name and before/after tag determine the original sparse
address. All equivalent pairs must agree. Other labels come from archive
IDs and paths, activity and sandbox topics, operator and equipment IDs,
Integrated Strategies ending and monthly records, and the confirmed mode
name in the Stationary Security Service dialogue. The first Integrated
Strategies season uses historical client titles from `importer/story-lore`,
including the Traditional Chinese endings, to avoid a duplicated source.

For the 180 battles in 71 chapters, stage IDs, codes and exact level paths
must match the English transcript. A rerun zone may name the same event.
Derive each label from its own stage record, including the two different
`TR-1` operations. The separate `DH-TR-1` debrief retains its code and
matching level title. The chapter 9 recap uses the linked recap path.
The 23 named notes in chapters 11–13 match the zone, record, bound stage
and reward text path. Twelve code-only notes have no localized node title.
The twelve Reclamation Algorithm episodes match their quest IDs and
script paths. For the third season the importer reuses the checked lore
metadata at `57c5d4b7` for EN, JP and KR, plus the seven script addresses
in `importer/story-supplement/sandbox_2.json`.

Run the following from the data worktree with an existing game checkout
`$EN` containing the pinned tree. The optional bare object store
`$OBJECTS` supplies regional blobs. Use `-` for a complete checkout.
`$TABLES` may contain exact local blobs named
`<region>-<table>_table.json`, including `tw-story_review_table.json`,
`tw-stage_table.json` and `tw-zone_table.json`. Supply the same
`$HISTORY` root as for the historical lore tables above.
The importer disables Git lazy fetching. Omit `--check` only to regenerate.

~~~sh
node importer/scripts/imports/story-language-titles.mjs "$EN" "$OBJECTS" "$TABLES" "$HISTORY" --check
node --test importer/scripts/tests/test-story-language-titles.mjs
~~~

After a verified local data commit, record the commit, source and package
in the app's `config/story-language-titles.json`. Use the SHA-256 of the
exact source file and each compact `JSON.stringify(editions[region])`
plus one newline as the four output digests. Run the offline seed and cold
and warm test above. A title alone gives no assurance of a playable script.
English navigation labels with no verified name remain in English.

**Chapter synopses.** `importer/story-language-synopses.json` is a
separate, optional projection of the same five game editions at
`40b8daff`. It verifies 1,962 existing English summaries against the
original reader, review table, script path and exact `[uc]info` text.
It adds 14 distinct English summaries for hidden episodes and endings.
Those follow `story_review_meta` or `roguelike_topic` archive IDs and
matching script paths. IS2 alternate addresses use their existing
canonical episode. The separate archive `rawBrief` is never substituted.
JP, KR and CN each have 1,976 matches. TW has 1,962. These counts exclude
the four IS2 alternate addresses.

Use the unmodified English reader directory for package `cd758bf6`.
The optional `$STORY_SYNOPSIS_OBJECTS` Git store contains the regional
`[uc]info` blobs. The final argument supplies the regional archive tables.
With a complete local game checkout, omit all three optional arguments.
The importer verifies every blob against the pinned tree without fetching.

~~~sh
node importer/scripts/imports/story-language-synopses.mjs "$EN" "$STORY_READER_FIXTURE_DIR" "$STORY_SYNOPSIS_OBJECTS" "$TABLES" "$OBJECTS" --check
ARKPEDIA_EN="$EN" STORY_READER_FIXTURE_DIR="$STORY_READER_FIXTURE_DIR" STORY_SYNOPSIS_OBJECTS="$STORY_SYNOPSIS_OBJECTS" STORY_REVIEW_TABLES="$TABLES" STORY_TEXT_OBJECTS="$OBJECTS" node --test importer/scripts/tests/test-story-language-synopses.mjs
~~~

The live app refreshes `story-library.json` and `story-chapters.json` for the
external reader. Leave those files untouched. The native importer starts with
that catalogue and restores its own published section numbers for each ID in
`story-reader/index.json` before reconciling new scripts. A native compiler
must use `story-reader-library.json` and `story-reader-chapters.json` together,
preserving new external entries added by the app's later table refresh.
To check discovery and bookmark preservation, run
`node --test scripts/tests/test-native-story.mjs`.

The reviewed chronology keeps the scene evidence in `source` and any
additional dating citation in `sourceRef`.

The same reader import groups story IDs by first Global release day in
`story-release-dates.json`. Main episodes use the English `stages-content`
episode labels, including the later event zones. Side stories and vignettes
use review `startTime`. Records use handbook `storyGetTime` and modules use
`uniEquipGetTime`. The English tables retain six early CN module batches and
two mistimed record batches. `story-release-dates.mjs` matches those to their
Global event or episode using the 2022 dual-region schedule and unlock medals.
IS uses topic and monthly squad openings, including launch for the first
squad. Ceobe's Fungimist uses activity `act12d6`. RA and side content use
their own topic, activity or stage opening. Unknown days stay absent.

The separate manga refresh writes `story-manga-dates.json` after verifying
the English viewer's complete chapter list. Use chapter 1's UTC publication
day only if it is earliest and agrees with that chapter's update day. The
publisher's July 2025 migration replaced older publication timestamps, so
these series remain undated unless a reliable original date is available.

The reader uses the pinned English AVG directory listings for illustrations.
A verified update to the bundled inventory is stored in
`data/story-reader/art.json`. An unavailable or shortened listing keeps the
last good art revision. A story may arrive before its artwork. The curated
chronology and NPC roster stay separate from automatic chapter discovery.

The importer’s `scripts/imports/story-portraits.json` lists secondary images
from the pinned `akgcc/arkdata` character directory. Its `files` list supplies
missing expressions. Its separate `replacements` list identifies exact
expression and pose pairs where English artwork revision `c3e445e6` has
only the face layer. This affects Mon3tr and `avg_npc_2052_1`. The app uses
the complete matching portrait when displaying those files. The original
paths remain in both old and newly imported episodes. Inspect the English
portraits again before moving these replacements to a different revision.

From `importer/`, check the inventory offline with
`node scripts/imports/sync-story-portraits.mjs <EN-checkout> <unpacked-story-reader> <characters-tree.json> --check`.
Use the complete Git tree for `assets/avg/characters` at the mirror revision
in the manifest. Remove `--check` to regenerate the inventory. The app’s
`scripts/build/build-story-effects.ts` copies that manifest into the reader.

The script importer keeps authored waits on the next numbered row. Pending
actions flushed at a predicate belong to the branch that ran before that
test. Keep explicit cast changes across a branch boundary even when the last
alternative ended on the same pose. For a focus or partial slot change,
`inheritPortraits` lists the slots the app should retain from the chosen
path. Test the importer with `node --test scripts/tests/test-story-stage.mjs`.
The app's `scripts/audits/story-choice-paths.ts` also compares packaged
reader paths to the raw English commands filtered before import.

### Reviewed story commands

`story-command.mjs` handles unambiguous spellings. `story-repairs.mjs`
holds scene-specific inferences reviewed against English revision
`40b8daff`. The CN, JP, KR and TW scripts at this revision carry the
same malformed commands. Match the precise script, command and nearby
evidence so upstream corrections take precedence even when choice
filtering changes line numbers. `storySource` reports the original
line, effective command and repair name to the offline audit. The
reader receives only the ordinary text, frames and cues.

For example, the missing waits in `level_act16d5_05_end` and
`level_act17side_10_end` repeat entrances or exits with known timing.
Breeze's detached fade belongs to the preceding cast replacement and
must run exactly once. The estimated 0.7 rain gain and 0.5 soup gain
come from the same loops fading from silence over two seconds in
`level_act38side_05_beg` (447–448) and `level_act40side_06_end`
(393–394).

Keep the original fields and the applied decision visible in the
audit. These are reader policies for malformed input. Native timing
and author intent remain uncertain.

- Seven further bare waits and three negative waits have no usable
  interval. Their reviewed boundaries use `[delay(time=0)]`, keeping
  both the existing elapsed time and the next text address. Never
  negate a duration, subtract a prior wait or bypass a blocking action.
  `[duration]` in `level_st_14-03` and `[]` in Cement's record have
  no target or value. The observer records `ignored:true` for both.
- In `level_act15d0_08_beg` (355–358), the blank-duration shake has
  no strength. Ignore it so the preceding half-second shield impact
  remains visible. A zero-duration shake would stop the impact. Keep
  the jump, sound and wait. Six other empty fields retain usable
  actions. The transparent reset in `level_act16d5_04_beg` (208)
  remains immediate. The cast swap in `level_act17side_01_end` (578)
  closes to black before the explicit reveal. A horizontal move keeps
  its height, the blade and illustration use their centered axes, and
  the fight sound shares the shake's onset.
- For the 36 conflicting commands in this review, the final declaration
  supplies the effective field. This includes zero gain, zero-duration
  cuts, the second subtitle coordinate pair and the center focus in
  `level_act49side_03_beg` (416–418). The two `key` fields in
  `level_act35side_09_end` (183) select the loop. There is no explicit
  `intro` field. Earlier scene-specific corrections still take precedence.
- `level_act14side_06_beg` (727–728) pans the current `24_i07`
  illustration from (490, −270) to (490, −400) over 20 seconds. The
  reviewed tween omits the stray `image="lungmen"` argument. A
  corrected source or a newly matching inventory bypasses that repair.

Two reference implementations informed this review. The [scroll parser
credited by Timo](https://github.com/akgcc/akgcc.github.io/blob/master/js/story.js#L1694-L1709)
(file blob `381fac1e`) keeps the last repeated key. At revision
`f4a9a572`, [Myrtle's parser](https://github.com/Eltik/myrtle/blob/f4a9a572f370fef265f4b65886be0ac03998fabc/backend/crates/engine-story/src/parser.rs#L198-L221)
does the same for identical spellings and [drops commands with an empty
value](https://github.com/Eltik/myrtle/blob/f4a9a572f370fef265f4b65886be0ac03998fabc/backend/crates/engine-story/src/parser.rs#L128-L136).
Arkpedia retains the six usable actions described above. Myrtle's
[delay handler](https://github.com/Eltik/myrtle/blob/f4a9a572f370fef265f4b65886be0ac03998fabc/frontend/src/lib/story/engine.ts#L1391-L1394)
ends a command batch even for a zero wait. Its
[image tween](https://github.com/Eltik/myrtle/blob/f4a9a572f370fef265f4b65886be0ac03998fabc/frontend/src/lib/story/engine.ts#L1539-L1558)
acts on the current image. Treat these as source comparisons only.

For omitted durations, `story-cues.mjs` uses the
[Blocker](https://github.com/Eltik/myrtle/blob/f4a9a572f370fef265f4b65886be0ac03998fabc/frontend/src/lib/story/engine.ts#L1347-L1351)
and [Curtain](https://github.com/Eltik/myrtle/blob/f4a9a572f370fef265f4b65886be0ac03998fabc/frontend/src/lib/story/engine.ts#L1704-L1721)
default of 0.4 seconds. Both wait only on an explicit blocking request.
A curtain clear without a direction always runs alongside the next
command. The reader format implicitly waits on fades, so the importer
emits `block:false` for concurrent ones. This lets the 40-second dim in
`level_main_15-01_end` run with its zoom and dialogue. Keep explicit
zeroes, including the reviewed reveal in `level_act16d5_04_beg`.
[FocusOut](https://github.com/Eltik/myrtle/blob/f4a9a572f370fef265f4b65886be0ac03998fabc/frontend/src/lib/story/engine.ts#L1756-L1758)
and [picture tweens](https://github.com/Eltik/myrtle/blob/f4a9a572f370fef265f4b65886be0ac03998fabc/frontend/src/lib/story/engine.ts#L1526-L1567)
without a duration take effect immediately. Camera effects keep the
reader's existing visual smoothing.

### Legacy movement and explicit waits

The [Character](https://github.com/Eltik/myrtle/blob/f4a9a572f370fef265f4b65886be0ac03998fabc/frontend/src/lib/story/engine.ts#L1027-L1035)
and [CharacterAction](https://github.com/Eltik/myrtle/blob/f4a9a572f370fef265f4b65886be0ac03998fabc/frontend/src/lib/story/engine.ts#L1575-L1591)
handlers in that Myrtle revision read `isblock`. Its
[Dialog](https://github.com/Eltik/myrtle/blob/f4a9a572f370fef265f4b65886be0ac03998fabc/frontend/src/lib/story/engine.ts#L826-L839)
handler clears the text box immediately. Some English scenes rely on the
order of successive actions. Removing every legacy `block=true` wait
would erase the exit in `level_act20side_04_end` and the closing dialogue
fade in `level_main_06-08_beg`.

`story-overlap.mjs` keeps each visual duration. When an explicit delay
covers a legacy cast change, named action or dialogue fade, the two run
together. A single immediate sound may accompany the action if the turn
has no previous audio. A cast clear may share a longer opaque fade. A
named portrait may continue fading in through the next speaker's line.
Keep the hold before a shorter wait that leads to another action, or
when a new portrait inherits a longer move. For a named
[CharSlot sequence](https://github.com/Eltik/myrtle/blob/f4a9a572f370fef265f4b65886be0ac03998fabc/frontend/src/lib/story/engine.ts#L1120-L1126),
`isblock=true,end=false` lets the partner move on the same beat.

The observer keeps the source command and records the reason, duration
and wait under `overlap`. Only the redundant `block` flag is omitted
from the serialized cue. Run
`node --test scripts/tests/test-story-repairs.mjs scripts/tests/test-story-cues.mjs scripts/tests/test-story-overlap.mjs`
from `importer/`.
For a complete check, rebuild the reader and compare its section
paths, row addresses, text, branches and speakers to the previous
snapshot. A wait can shift the timing of an existing sound, so check
the app's pinned sound corrections as well as the visual timeline.

### Relaunch Anchor

The Global opening for `sandbox_2` comes from
`sandbox_perm_table.json` under `basicInfo.sandbox_2.topicStartTime`.
The seven direct entries in `excel/story_table.json` under
`Obt/SandboxPerm/sandbox_2/` match the existing
[Relaunch Anchor](https://arknights.timo.beer/reclamation/relaunch-anchor)
bookmarks. Keep the prologue, endings 1–4 and parts 1–2 at indices 0–6
with their existing labels and external links. At English revision
`40b8daff`, the archive puts `sandbox_2_xb2smy` first (83 words) and
`sandbox_2_xb2amy` second (177 words). Alphabetizing these keys swaps
the two parts. Nested guides, training and battle scripts stay separate.

Check the archive order, script IDs, release, chapter and all seven
bookmarks before importing. A changed mapping or incomplete first import
leaves the external reader available and holds the group for review.
A missing or reassigned published script stops the import before writing.
Run `node --test scripts/tests/test-native-sandbox.mjs` from `importer/`.

The immutable Story package at `cd758bf6` has the external slots but lacks
the native chapter. The app can use the eight compact reader records under
`importer/story-supplement/` while that package remains pinned. The same
directory includes the two date tables for snapshots that lack them. Any
newer native date table takes precedence over that copy. The English
source at `e8da5de2` and the package's English revision `40b8daff` produce
identical `story-reader/sandbox_2.json` records. The manifest records both
revisions, hashes of the reader records and the original visit counts used
to place the new chapter in 30 existing profiles.

To reproduce the supplement, import the native chapter and date tables at
`e8da5de2`, build the full app reader from the reviewed `40b8daff` import and run
`node scripts/imports/story-supplement.mjs "$COMPILED_READER"` from
`importer/`. Point `COMPILED_READER` at that build's `public/story-reader`
directory. The nightly import leaves the supplement alone. It includes
no media files, source bundles or executable assets.

### Integrated Strategies

The stage reads `excel/roguelike_topic_table.json` for IS7 (`rogue_6`) and later
Global seasons, including newly opened monthly records. For IS7,
the opening and each ending come from `story/obt/roguelike/ro6`. The archive
pairs each ending with its endbook parts and each monthly squad with its floor
records from `story/obt/rogue/rogue_6`. These native groups own their section
indices in `story-reader-chapters.json`. Their `story-reader-library.json` entries link to
the local reader and carry `from: "tables"`, so a catalogue refresh can
preserve them. Run `node --test scripts/tests/test-native-rogue.mjs`.

The opening also uses the [PRTS character index](https://torappu.prts.wiki/assets/avg/character.json)
and [Data Link revision 456811](https://prts.wiki/index.php?oldid=456811).
The three `avg_npc_` keys numbered 2046, 1271 and 1272 each have one image,
so their `_1#1$1` selection maps to `_1$1.png`. The agent appears on dialogue
frames. Two silent appearances between lines use `tableau` cues at the script's
explicit delays, ending at the corresponding slot clear. These cues leave
transcript lines, speaker counts and audio times unchanged.

## NPC archive

The `story-reader` stage writes `source/data/story-npcs.json` alongside its
English scripts. From `importer/`, run `node scripts/imports/import-story-reader.mjs`
with the pinned EN checkout at `ARKPEDIA_EN` or `.cache/upstream/en-gamedata`.
Run `node --test scripts/tests/test-story-npcs.mjs` to check the sources.

- `scripts/imports/story-npc-cast.json` is the reviewed roster. Each key identifies an
  NPC icon in the asset index, with explicit paths for additional handbook characters.
  `roles` maps an exact English speaker label to its confirmed chapters. For example,
  the two speakers called Mio have separate chapter lists. `focus` additionally
  requires a particular visible speaker portrait when a name is shared within a
  chapter. Leave uncertain or silent roles unlinked.
- Check a portrait against the named speaker's focused `Character` or `CharSlot`
  in the pinned EN script, then against the character's icon. Use the exact filename
  in `story-characters.json`, retaining its expression and pose. For reviewed
  illustrations published by Arkpedia, use `/content-art/story-npcs/<npc_id>.webp`
  in the roster's `art` array. The optional suffixes `_A` and `_B` distinguish poses.
  Keep provenance in `arkpedia-image-assets/sources/story-npcs.json` and check
  the indexed path at the pinned image revision. For external game art
  outside the AVG inventory, record the verified source and image dimensions in
  `story-npc-art.json`. `sha256` describes the inspected file at the pinned
  game resource revision. Leave the artwork list empty when an NPC only has
  an icon. Wiki links may only be used as citations.
- Text comes from the English NPC handbook entry, an explicitly matched visible
  enemy handbook ID, or a Siracusa character card. Enemy descriptions refer to
  that encounter. Omit profiles without a verified source. An operator sharing a
  name does not establish a match.

The app joins the roster to the final readable sections after parsing. Counts and
links refer to confirmed English dialogue in this reader. A character can have
art and no reader dialogue. Keep the chapter-scoped roles separate from the
People graph and link back only for an unambiguous graph label.

## English manga

The nightly and patch imports run `story-manga` independently of the community
board. From `importer/`, run `python3 scripts/imports/import_story_map.py --manga-only`
to refresh the [Global comics catalogue](https://www.arknights.global/api/resource/comic/list?index=1&size=999)
and request one `comic/details` response per series. The shelf in
`source/data/story-map.json` and reader in `source/data/story-manga.json`
advance together after verifying all chapters and ordered page URLs. Incomplete
or shortened series keep their previous chapters and are reported in quarantine.
A new series can appear without a map section or a cover. Editorial links and
placement remain intact, including Rhine Lab's existing `onBoard` picture.

Selecting `story-map` runs both the `story-board` and `story-manga` stages.
Selecting `story-manga` alone skips the board. In either case `story-map`
collects cover art under the shared publisher's existing `.cache/story-map/`
directory. Its `--stage-art` step includes board images only if this run's
`story-board` succeeded. The publisher sets `ARKPEDIA_ART_ADOPTION=1` to attach
verified images without fetching either catalogue again.

Use the [official viewer](https://www.arknights.global/comic-detail?name=Rhodes%20Island%27s%20Records%20Of%20Originium%20-%20Rhine%20Lab&chapter=1)
chapter number for links. A title such as Episode 0 can mean chapter 1, and
the feed can list newer chapters first. Within each chapter, `pages` preserves
the exact order of `detailsContent`. The viewer's `read` value `right` means
right-to-left and `left` means left-to-right. Page art and chapter thumbnails
stay on the publisher's CDN.

## Community web events

From `importer/`, run `node scripts/sync/sync-community-web-events.mjs` to refresh
`source/data/community-web-events.json`. The `community-web-events` stage scans
official Global, JP and KR feeds and the [Korean café](https://cafe.naver.com/arknightskor/).
Club 29703924, menu 2 (announcements) and menu 3 (events) each supply up to
30 recent posts and 30 pinned notices. The importer checks links regardless of
title, filters other boards and reads each article once per discovery pass. A link on one server suggests matching subdomains on the others.
Each site must supply its own canonical URL and event period.
The importer reads approved scripts as text, including numbered lottery rules
in `rogue_6.*.js` and period-labelled `item_01` entries in `main.*.js`. Reward and
shipping deadlines do not set the event window.

The `social-discovery` stage also supplies verified regional X links. It retains
campaign and notice references for 31 days, separately from the previously
seen launch IDs, so a web event once held as an unsupported launch can be
rediscovered. Only regional campaign home pages, fixed official news APIs
and articles from the two official café menus are eligible. Direct website
and café announcements win over X. If a site moves or its rules disagree
internally, keep the last verified row for review. A dated website campaign
rule takes precedence over a social reminder.

The `official-art` stage follows the regional board sync and also runs on a
targeted refresh of `community-web-events`, `event-rewards` or `global-social-news`.
It keeps the campaign and announcement links, adopts indexed board crops and
guide panels, and stages other illustrations under `content-art/`. The URL
hash includes crop parameters. Until publication, pending fields preserve
source URLs for retry while reader fields contain only available pictures.
After publication the adoption pass restores the original gallery order.
Manual edits to social launch guides still override generated versions.

For [Wishes in Pages](https://happy-birthday-2026-amiya.arknights.global/),
the Global, [JP](https://happy-birthday-amiya-2026.arknights.jp/) and
[KR](https://happy-birthday-2026-amiya.arknights.kr/) campaigns independently
state the same window, from 2026-12-23 12:00 UTC until 2027-01-22 20:00 UTC
exclusive. The KR post and [café reminder](https://cafe.naver.com/arknightskor/1251816)
say 03:59 KST. The campaign rules give 04:59 KST, the last included minute.

A local warning or GitHub Actions annotation flags zero candidates before active
records are rechecked. Check the official announcements and the discovery filters
even if the stage passed. The log separates candidates, successful verifications
and total stored records. The total includes closed events and reviewed social
posts. Missing or ambiguous campaign rules still go to quarantine.

## Official pack artwork

The `pack-art` import reads pictures only from official pack sections in the cached
Global announcements. It matches the titles printed in each horizontal promotional
image using the vendored English OCR model. A unique, immediately adjacent bracketed
pack heading can identify ornate lettering that OCR cannot read; uncertain matches
retain the prior art. Multi-pack banners remain whole and are shown once with their
offers, rather than being misleadingly cropped or repeated on each card.

New originals are staged under `.cache/pack-art/` and published by the existing image
publisher. The adoption pass writes source-specific keys to `event-pack-art.json`
only after the files appear in the published asset index. The normal asset-readiness
gate requires the pinned images in R2 before the matching content becomes live.
An available Global promotional image takes priority over the existing pack-art
fallback, without applying another announcement's dates or prices to an offer.

`pack-art-state.json` caches public image hashes, dimensions and OCR text. Unchanged
published pictures avoid repeated downloads and OCR. Each refresh processes at most
24 new pictures, newest announcements first; failures preserve previous mappings and
uncertain or deferred pictures are reported in quarantine. No credentials are stored
in these records.

## Schedule authority

A refresh pins each client mirror once (`upstream.lock.json`). Regional activity, gacha,
shop, reward, weekly supply, Annihilation and SSS windows are compiled into
`source/data/regional-schedules.json` from those pins. Official regional notices correct
maintenance openings and supply shop deadlines that the client does not enumerate.
Global stage/content and event-farming compatibility tables project the same corrected
EN snapshot instead of keeping a separate preload opening.

### Japanese and Korean headhunting

Each server carries `bannerVersion: 1` and its own `banners[canonical name]`.
`sync-regional-schedules.mjs` reads that server's pinned gacha and character
tables. A canonical name identifies the page. The regional pool ID, rule,
opening and exclusive close belong to the local client. The launch pool uses
an approximate noon service opening on January 16, 2020, from [Japan's launch
notice](https://www.arknights.jp/news/1100) and [Korea's launch
notice](https://cafe.naver.com/f-e/cafes/29703924/articles/6299). The client
preload began January 1. `regional-banners.mjs` also maps original Earthborn
Metals and the three differently numbered March 2023 pools. Unknown regional
pools and unmatched announcements go to quarantine. RETURN is account-specific.

The window's `lineup` has the four catalogue arrays, a `lineupSource` and a
regional `source` URL. A separate `supportingSource` may attest to the returning
limited rate-ups. The parser resolves local names to character IDs, then uses
those IDs for display names and checks both rarities. Kernel, selectable,
Celebration and restricted six-star rosters come from the client when it lists
the entire pool. A guarantee identifies only a headliner. Limited daily pulls
and permits come from that client's `freeGacha` and `limitTenGachaItem`.

`regional-banner-notices.mjs` reads first-party JP posts and KR Cafe notices
from both the events and announcement boards. Reviewed history is keyed by
regional pool ID and both local days in `config/regional-banner-notices.json`.
For image-only and incomplete notices, `regional-banner-archive.mjs` reads
[Japanese](https://arknights.wikiru.jp/?%E3%82%AC%E3%83%81%E3%83%A3) and
[Korean](https://namu.moe/w/%EB%AA%85%EC%9D%BC%EB%B0%A9%EC%A3%BC/%ED%97%A4%EB%93%9C%ED%97%8C%ED%8C%85)
transcriptions for recent and upcoming runs. It requires both local days and
the mechanic, plus the local title for named banners. For Korean limited
and collaboration rows, only the Yostar interval is eligible. Archive rows
never set the clock or confer announced status. The next import retries a
missing roster. An unavailable feed can retain a confirmed roster only for
the same run. An incomplete or conflicting list leaves `lineup: null`.
The pre-publication check repeats the client joins, validates sources and
compares reviewed operator IDs, including returning and four-star slots.

A post can also describe admission to future Standard pools. A dated local
statement tied to the same debut populates `standardAdditions` and
`standardAdditionSources` by operator name. Japan's [notice
5335](https://www.arknights.jp/news/5335) admits Aphrissa and Pedro on
December 24, 2026 at 04:00 JST. Korea's [notice 1436, section
03](https://ark-kr-static-online-1300509597.yo-star.com/announce/Android/announcement/1436.html)
does not specify when, so this import leaves their KR entry dates unknown.

### Regional event windows

A rerun is dated weeks before its own activity reaches the client, from its original's
medals in `medal_table` (`rerunMedalWindow`): a TEMP expire window ends the second before
the rerun opens, a PERM window starts when its shop closes, and the stages close 96 hours
before the shop. The window is joined by the event's `activityId` (`act<n>sre` ← medals
`*_<n>side_*`) in every server, marked `status: "datamined"` and `signal: "medal-expiry"`,
and fills only an event with no window of its own. On Global it also dates the calendar
record (`dataminedGlobal`), replacing a hand estimate, which it keeps as `priorEstimate`
and restores if the medals drop the window. The rerun's activity row, a notice or an
announcement replaces it. Checked against every rerun the EN, JP and KR clients list
(28 of 29 openings exact, the 29th within the minute; every shop close; 96 hours in all 37).

The next side story, vignette or main-theme event is dated the same way from the newest
modules in `uniequip_table` (`moduleShowcaseWindow`), marked `signal: "module-showcase"`. A
batch of modules is shown as new until that event opens (`uniEquipShowEnd`). The event's name
comes from China: the same module ids' showcase there ended the second the event opened in
China's `activity_table`, which gives its `activityId`. The client does not hold the close, so
it is China's: the same number of days on the server's own calendar, at the same clock time,
and the store as long after it. Nothing is dated when the modules disagree, China lacks one, no
single event opened at that second, or China ran an earlier event (within a year) that this
server has not: in 2025-08 a batch ended here as See You Soon opened, where China had shown it
on to the event after, When Elegies Are Ashes. The reverse, China's showcase ending an event
sooner than this server's, is not caught; it has not happened in the copies replayed. A run that cannot read China's tables
keeps the date it had, and a showcase already over keeps its date until the client lists the
event, since the mirror can lag the opening by hours. Replayed on every copy of
the module table from 2025-08 to 2026-12, with the event list each held: eight events in each of
EN, JP and KR, 18 to 37 days ahead, every opening, close and store close exact and none wrong.
Three times the mirror had the new modules 2 to 25 hours before the new event list, and the date
came with the list.
An activity row, a notice or an announcement replaces the date.

JP's and KR's clients list an event only with the patch that opens it, days after the notice.
Until then `regional-announcements.mjs` reads the notice itself, marking the window
`signal: "notice"`. JP's news post prints the stages', store's and banner's intervals. KR's
cafe post prints the opening and the banner's interval; the event's close is only in the
in-game notice picture, which OCR is asked to confirm, not to supply. A notice joins a
Global record when both open on the same day, close at the same wall-clock time on their
own servers and are the same kind of event, and only one to one. A notice about an
event already listed (by the client or a reviewed row) joins nothing. Global's window picks
the record; it never dates the region. A client row or a reviewed row
(`importer/config/regional-event-notices.json`) replaces a notice's window.

The same step finds regional art: KR's event card is cut from the notice picture by its
host and kept on the board item as `noticeArt`, and banners whose board item has no pool,
or the wrong one, are joined by name or rotation day. An officially dated Global event or
banner within seven days of opening that has no JP or KR window (`jp:undated:…`), or an
announced regional one with no art of its own (`jp:art:…`), is reported in
`source/data/quarantine.json`: add a reviewed row for it.

The `event-stage-drops` stage adds `stageDrops` to current and upcoming calendar
events and updates the original run's Tier 3 entries in `event_materials.json`.
It uses the pinned CN `stage_table`, `activity_table` and `item_table`, with English
material names by item ID from the EN pin. A rerun can keep its first run's stage
IDs. The zone's activity ID and matching stage and activity windows identify the
run. Only repeatable, normal material drops on replayable stages open for the full
event are included. The calendar still supplies the reader's regional timing.
The schedule export carries all stages, including lower tiers and repeat drops.

All English notice dates use `parseDuration` / `parseNoticeWindow` in
`importer/scripts/build/official-news.mjs`: skins, banners, Kernel lists, packs and
reward sections. Omitted years come from the post's publication timestamp, including
December/January rollover, never the machine's current year. EN uses fixed UTC-7,
not viewer time or DST. Interval producers use exclusive closes (the minute after a
printed 03:59); the raw parser retains that printed minute for editorial readers.

Each section keeps its own window: notice 5045 opens Masses' Travels stages on
November 5 through November 15, 2026, but sells Caelum Aeternum through November 19.
Singular `NEW ARRIVAL` and plural `NEW ARRIVALS` are supported. Unreadable recent
shop sections or unresolved inventories are quarantined by notice and section,
instead of silently publishing a partial batch. Historical confirmed windows survive
a temporary notice-feed outage. Original runs and reruns retain separate activity IDs.

The `cn-outfit-shops` stage runs after the catalogue and the pinned CN tables.
PRTS outfit gallery entries supply missing Originite Prime prices and a link
to the specific outfit. The official CN activity notices supply
direct-purchase windows and lineups for `skin-shop-rotations.json` after the reviewed
Persona 3 archive. They are matched by the client outfit IDs and schedule event,
then exported with the existing planner keys. Prices and rotations are packaged
in the `cnReview` candidate in the rotation file. The public skin records and
curated rotations retain their existing values. Admin may hold or publish the
checked candidate, which is otherwise scheduled for noon in Europe/Zurich.
Unresolved batches are retried on subsequent imports. Fashion Review lottery draws are outside this feed. A CN
rotation is a planning estimate when a Global event window exists, and a priced
outfit with no upcoming Global shop window belongs under **Shop date unknown**.

The application reads raw windows from one immutable content release and computes
availability/countdowns at request time with its shared server clock. Data corrections
reach home, schedule, skins, stage lists and planners through the normal pointer,
without rebuilding the app.

## Pull Planner banner rules

After the catalogue, `cn-pull-odds` (`scripts/sync/sync-pull-odds.mjs`) automatically
updates `source/data/pull-odds-rules.json` for supported CN Limited and Crossover
banners. It matches official cached announcement sections by banner name and CN
window, resolves the entire rate-up/exchange roster to stable character IDs, and
checks the guarantee against the pinned CN client. Once the Global pool exists,
its mechanics must agree with the forecast too. Multiple official notices must
agree. Imported entries retain the official URL and an announcement digest.

Supported Limited rules have two featured 6★ at 70%, one featured 5★ at 50%,
a one-time 300-pull gift, and complete 300/200/75 exchange tiers. Crossover rules
require the client's repeating 120-pull `LINKAGE_LOOP6_NEW5` mechanic and the
published 50-pull 5★ guarantee. With two featured 5★ operators, the other-operator
guarantee must also be published. Single-featured Standard banners already use common rules
without a per-banner entry. Joint Operation and Orienteering remain region-specific:
CN rosters are never imported as Global forecasts by this stage.

Incomplete evidence, unresolved operators, contradictory notices or changed mechanics
hold only that banner in quarantine and withdraw its stale imported odds. Known
formats need no manual entry; new mechanics still need an explicit model update.
The application compiles these records into its normal content release, so subsequent
supported banners need no application deployment. Global lineup/name/timing
reconciliation still takes priority through the existing catalogue importer.

## Guide videos

The `guide-videos` refresh stage (`scripts/sync/sync-guide-videos.mjs`, rules in `scripts/sync/guide-videos.mjs`) adds trusted creators' YouTube guides to the operator records' `guides`. It reads two files in `arkpedia-data`:

- `source/data/guide-creators.json`, kept by hand on the `editorial` branch: who is trusted.
- `source/data/guide-videos-state.json`, written only by the stage: for each channel, the day its whole history was read (`backfilledAt`) and the newest upload handled (`newest`); the `pending` suggestions; and `decided`, every video the stage has added or suggested, or seen in an operator's `guides`. The stage never adds or suggests a video it has decided on again.

The state file is what stops a channel being read from its first upload again. With a registry but no state file, the stage reads no channel and holds every creator in the daily `Content quarantined` issue. Restore the file from the repository's history. Only when no creator has ever been read does `npx tsx scripts/sync/sync-guide-videos.mjs --first-backfill` start from nothing.

A video is added only when its title names exactly one operator and reads as a guide. Names come from records, former names (`aliases`) and Chinese names. The longest name wins, so "Blaze the Igniting Spark" is the alter, not Blaze. "Texas alter" is the record its `alternate` names. A title also needs a guide word ("Operator Hindsight", "guide", "review", "how to use", "should you get/build...") or one of the creator's own patterns, and none of the words of another kind of video (stage codes, clears, tier lists, modules, outfits, events, pulls, "operators", a subscriber special, "part 2", other games, and the Chinese words for the game modes). The video is appended after the record's own guides. An operator gets at most one guide per creator: of several, the one in the creator's series format wins, otherwise the newest. Every other video that names an operator goes to the `Guide suggestions` issue with its candidate operators. Shorts and streams are ignored.

Event, Integrated Strategies and other mode names the release holds (`data/stages-content.json`, `event-rewards.json`, `event-stores.json`) are taken out of a title before it is matched, so "Maria Nearl", "Mizuki & Caerula Arbor" or "Dorothy's Vision" never names Nearl, Mizuki or Dorothy. Written short or misspelt ("Mizuki IS", "Mizuki Arbor", "Crimson Solitare", "Grani Rerun", "Gavial Returns"), they still read as another kind of video: IS on its own, roguelike, rerun, a capitalised "Returns", and the themes' own words (Arbor, Caerula, Solitaire, Fungimist). A title that still names an operator next to one ("Gavial The Great Chief Returns") goes to the issue. An operator name that is an ordinary word (May, April, Ray, 医生 for Doc) counts only when capitalised, and such a title always goes to the issue.

To add a trusted creator:

1. Pull the `editorial` branch of `arkpedia-data`.
2. Find the channel id. Ask `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=<one of their videos>&format=json` for the channel's handle (`author_url`). That channel page's `<link rel="canonical">` is `https://www.youtube.com/channel/UC…`. Check it: `yt-dlp --flat-playlist --dump-single-json https://www.youtube.com/channel/<id>/videos` should list their known videos.
3. Add them to `creators` in `source/data/guide-creators.json`:

   ```json
   { "name": "DragonGJY", "channelId": "UC4kAu36j1X8qGXys4ZEc77Q", "handle": "@DragonGJY",
     "titlePatterns": ["^Operator Hindsight: § Analysis$"] }
   ```

   `name` is written into `guides[].creator` as given, so spell it as the existing guides do. `aliases` is optional: other spellings the existing guides credit the same channel by (`"aliases": ["whaleyyy337"]` for Whaleyyy), so a record with one of those already has a guide by the creator. `titlePatterns` is optional: case-insensitive regular expressions for the creator's own guide format, tested with the operator's name replaced by `§`. A title matching one counts as a guide, and wins over the creator's other videos of the same operator.
4. Push. The file is checked when the stage reads it (`checkGuideCreators`). An unknown field, a bad channel id, a name or alias used twice or a broken pattern fails the stage and changes nothing.

The first nightly run after that reads the creator's whole upload history once, with yt-dlp's flat listing of the channel's Videos tab (no API key, no Shorts or streams). It records `backfilledAt` and never reads the history again; at most three new creators get this per run. After that only the latest uploads are read: the Atom feed (`feeds/videos.xml?channel_id=…`, about 15 videos), or the first 30 of the flat listing when the feed fails, as the feeds did for hours from the NAS on 2026-10-15. If those no longer reach back to `newest` (the nightly was down for days), the stage reads the listing back to it, up to 300 uploads, never the whole channel. If `newest` is not among those either (deleted or made private), they are read as a whole history is: only guide-like titles are suggested. The feed also lists the channel's past streams, as ordinary videos with no live flag, and the Videos tab does not. So on a night the feed was read, the stage reads the listing's head (30) whenever a feed upload would be added: only an upload the head has too is added, and one only the feed lists goes to the issue as likely a stream. If the head cannot be read, no feed upload is added that night, and they are read again the next. `newest` is always an upload of the Videos tab too: when the marker has to move on a feed night, it moves to the listing's head. A listing with no usable upload (a yt-dlp that no longer understands YouTube's page) counts as a failed read: the channel is held and its state left as it was. A channel that cannot be read changes nothing and is held in `data/quarantine.json` (the daily `Content quarantined` issue) until a run reads it. A whole history, and every upload at or below `newest`, suggests only titles that read as a guide, not every old stage clear or outfit video that names an operator.

The stage has 10 minutes for YouTube, inside the 15 run-stage gives it, and each feed request and yt-dlp call gets at most the time left, so the stage always stops on its own. A channel the time does not reach is held and read the next night; each night starts from another creator. Only the main channel's run reads YouTube (`ARKPEDIA_DATA_BRANCH` main): dev's compiles data main's records, which already have main's guides.

To act on a suggestion, first merge data main into the editorial branch (`git fetch origin && git merge origin/main`): the nightly adds to the same `guides` lists on main, and an editorial branch behind it conflicts, which stops the editorial compile. Then add its video to the operator's `guides`, or, to turn it down, add its video id to `dismissed` in `guide-creators.json`. Either clears it from the issue on the next refresh. A suggestion nobody acts on drops off after 45 days and is not suggested again. To take back a guide the stage added wrongly, remove it from the record (on editorial, merged with main as above): it is decided, so the stage never adds it again. Run the stage locally with `npx tsx scripts/sync/sync-guide-videos.mjs` from `importer/` (it needs `yt-dlp` on `PATH`, or `ARKPEDIA_YT_DLP`). `--listings <dir>` reads recorded listings (`<dir>/<channelId>.json`) instead of YouTube.

yt-dlp is pinned in `scripts/content/requirements.txt`, with UnityPy and lz4, and Dependabot proposes a bump weekly. When YouTube changes its pages, an old yt-dlp lists nothing: the stage logs the version it ran with (`yt-dlp 2026.08.19`) and holds every channel whose feed failed too. Take the bump, or raise the pin by hand to the latest release on PyPI.

## What each stage-data script owns

Paths below are under `importer/scripts/` unless they say otherwise.

| script | writes | reads |
| --- | --- | --- |
| `scripts/stage-pipeline/build.mjs` | `data/stages/`, `data/stages-content.json`, `data/stage-geometry/`, `data/stage-conditional/`, `data/stage-tile-legend.json`, `public/stages-index.json` | EN gamedata; a CN level file where Global has dropped a stage's own (see `scripts/stage-pipeline/README.md`) |
| `build-supply-stages.mjs` | `data/supply-stages.json` (the planner's supply table) | the supply content's stage records and their guaranteed drops |
| `build-mode-exclusions.mjs` | `data/excluded-contents.json`; holds in `data/quarantine.json` | `activity_table` types, content kinds, `data/game-modes.json` |
| `import-stage-renders.mjs` | `preview` on stage records whose render is published; new renders staged in `.cache/stage-renders/` | EN `stage_table`, CN `map/` renders, the asset index |
| `import_is_nodes.py` | `data/is-nodes.json`; new IS renders staged in `.cache/is-nodes/` | `roguelike_topic_table`, fexli renders |
| `import_cc_stages.py` | `data/cc-stages.json`, CCB labels in `stages-content.json`; new CCB renders staged in `.cache/cc-stages/` | `medal_table`, `map/` renders |
| `import_stage_devices.py` | `data/stage-devices.json` | level files' `predefines`, `character_table` |
| `build-story-groups.mjs` | `data/story-groups.json` | `stage_table.storylines` |
| `build-content-windows.mjs` | `.cache/prepared-inputs/global-timing/content-windows.json` | `activity_table`, `crisis_v2_table` |
| `sync-event-farming.mjs` | `.cache/prepared-inputs/global-timing/event-farming.json` | Global stage and item tables |
| `project-global-timing.mjs` | `data/content-windows.json`, `data/event-farming.json` | Prepared timing inputs and a fresh reconciled Global regional schedule |
| `import-item-icons.mjs` | `data/item-icons.json`; new token icons staged in `.cache/item-icons/` | stage drops, CN `item/` icons, the asset index |
| `enrich-stage-index.mjs` | `public/stages-index.json` (in place) | everything above |
| `build-enemy-records.mjs` | `data/enemies/`, `data/enemy_appearances.json` | `enemy_handbook_table`, `enemy_database`, stage records, the enriched index |
| `build-enemy-stage-appearances.mjs` | `data/enemy-stage-appearances.json` | stage records, the enriched index |
| `build-enemies-index.mjs` | `public/enemies-index.json` | `data/enemies/`, `data/enemy_appearances.json` |
| `build-stronghold-enemies.mjs` | `data/stronghold_enemies.json` | stage records, `data/enemies/`, `public/enemies-index.json` |

`enrich-stage-index.mjs` **runs last of the steps that write the index**: it applies
the exclusions and folds in the variant links, the names the source leaves blank, CCB
codes and names, and the content labels. Running it before the others leaves the index
missing all of that. The enemy steps run after it, because they take the enriched
index as the list of stages that get a page. `check-completeness.mjs` fails a release
in which a listed stage fields an enemy with no record or no `enemies-index.json` row.


## Contingency Contract Battleplan

Full and patch imports run three independent writes. `ccb-titles` reads the pinned CN
and YoStar EN, JP and KR crisis tables by season ID. `ccb-boards` follows those IDs
into the pinned OpenBachelorS CN server snapshots. Missing boards, nodes or maps
fail the board stage and leave the last good archive in place. A title can still
advance while a new board is unavailable. Never infer a board from a title.

`ccb-map-labels` reads the secondary English HellaAPI archive. It joins on season,
map and stage IDs and records the English labels and their digest. A missing season
keeps its previous labels. The labels are separate from the CN board, its original
names and editorial fallbacks. Effects and criteria are from the CN snapshot, not
a claim of official Global contract text or parity.

## Stronghold Protocol seasons

`scripts/build/build-stronghold-season.mjs` builds the Stronghold Protocol records (alliances,
operators, items, strategies, decisions, enemy groups, bosses, tier prices, modes and
`season.json`) from a client's `activity_table`. It reads both shapes the game has used, through
`scripts/lib/stronghold-season.mjs`: the seasonal `activity.AUTOCHESS_SEASON.<act>` block of
Global up to "Alliance", and the versioned `activity.AUTOCHESS.<act>.<version>` blocks CN moved
to with "Regulation" (`act3autochess`, V3_1 then the V3_1_1 expansion), dated by
`autoChessData.versionInfoDict`.

- **CN, nightly** (stage `stronghold-next`): `--client cn` writes CN's newest season to
  `data/gamemodes/stronghold-next/`, beside Global's, so the site is ready before Global gets it.
  Readers do not see it. Names come by game id from the EN tables (operators by charId, then
  `game-account-map.json` for CN-only ones; alliances by bond id; enemies by handbook id). CN
  lines become English through `importer/config/stronghold-provisional-en.json`: its `official`
  map is Global's own wording for the same CN line in a season both clients played (regenerate it
  with `scripts/build/stronghold-official-lines.mjs`, never edit it), and its `names` and `lines`
  are provisional translations. A row built from those says `provisional: true`; a CN line the
  table lacks stays CN, marks the row `untranslated: true` and is reported, so a CN update shows
  up as new lines to translate.
- **Global, nightly** (stage `stronghold-global`) rebuilds the latest season that has
  started on Global before `official-stronghold-text` joins localized names and effects.
  Stable game IDs select published badges and keep item descriptions attached across
  renames. The app falls back to its earlier name-based badges for older releases.

`official-stronghold-text` reads the same two shapes and, when the records carry `season.json`,
the season they name.

The hand-written `stronghold-opening.json` and `stronghold-playbook.json` may name the season they
were written for (`"season"`); without one the app takes them to be the Alliance season's
(`act2autochess`). It checks and shows a guide only with records of that season: records of another
season get no guide, and none of the companion's own advice, rather than a failed export, until a
guide for that season is written.

**Release day (until the Global stage is nightly):** when Global opens a new season, run
`node scripts/build/build-stronghold-season.mjs` from `importer/` against the refreshed EN tables
and push the result through `editorial`.

## Temporary operators

The `temporary-operators` stage reads the pinned Global checkout after `upstream-en`.
Run `node scripts/sync/sync-temporary-operators.mjs [path-to-en-excel]` from `importer/`.
Its only output is `source/data/temporary-operators.json`, keyed by character ID within
an array. Never merge it into `operators-*star/` or ownership and recruitment pools.

The initial Global pin is `ArknightsAssets/ArknightsGamedata@40b8daff438a09f3b560b807a8b1c69f16545fda`.
Under `en/gamedata/excel/`, the stage joins non-obtainable `character_table` rows to
`roguelike_topic_table` character items and single-class ticket extras, or to
`activity_table` Stronghold Protocol shop backups. The ticket classes are search
aliases for a reserve, which retains its actual profession. Other appearances include
Icebreaker Games temporary lists and Positional Football Championship NPCs.
Records only in the predefined list do not establish recruitment. Review changed
membership against `operator-import-report.json` exclusions and check portrait and
skill coverage before admitting a new form.

Each phase carries its base attribute keyframes at level 1 and the level cap,
before buffs, and its deployment range ID. Branches come from `uniequip_table`.
Every rank from `skill_table` and visible talent stage without potential is available
for the detail page. The summary uses the final rank, where zero duration means
the table has no positive timer. Event rules may use other levels or skills.
The regular skill range builder resolves `range_table` grids and forward extensions
per rank. Keep these in each temporary record, since the normal range catalogue
is keyed by operator name and the two Touch kits differ.
Read dossier fields from `handbook_info_table.handbookDict` only for matching IDs.
The original five named Integrated Strategies recruits have a profile and files.
A duplicate name in another mode does not establish that it shares an archive.

## Simplified Chinese operator text

The record and story stages pair Global operators against the English tables. They count
those joins separately when checking minimum coverage. An operator whose source region is
`CN` can receive a `zh-CN` entry when the reviewed ID is obtainable in CN and absent from
both English character tables, including patch forms. The story stage also checks for
existing English handbook and voice records. This path never emits Japanese or Korean.

The reviewed IDs and slot order in `importer/config/native-cn-operators.json` were checked
against the CN client at `9aeb1e8b025ba6719a299dd915161b92a989af3e`. The site has some
hand-translated rows. A skill receipt binds the source ranks to their CN skill ID, raw
text, SP, duration and blackboard. The `unkeyed` receipt covers the trait, potentials,
talents and any menu mastery rows that lack individual IDs. A changed receipt leaves
the affected text out until reviewed. The English overlays and credits stay in place.

When reviewing a new pair, compare the source and pinned client by character ID. Check
every skill slot and rank, talent promotion and potential, module owner and stage, archive
section and unlock, and current voice set. Use `skillReceipt` and `unkeyedReceipt` in
`scripts/sync/native-cn-operators.mjs` under `importer/` for the reviewed values. Run
`scripts/sync/sync-official-record-text.mjs` and `scripts/sync/sync-official-operator-story.mjs`
twice from that directory against the same four clients. Verify the second run is unchanged
and inspect the compiled files under `record-text/zh-CN/` and `operator-story/zh-CN/`.

## Endfield news

The nightly `endfield-news` stage reads the [official English bulletin index](https://web-news.gryphline.com/api/bulletin?lang=en-us&code=arknights_endfield_official&page=1&pageSize=20)
in pages of 20. From `importer/`, run `npm run endfield-news:refresh -- --dry-run`
to check the feed or omit `--dry-run` to refresh `source/data/endfield-news.json`.

The file contains listing metadata and links to the official articles. Preserve
`cid` as a string, including leading zeroes. Sort by `displayTime` in descending
order before converting Unix seconds to UTC dates. A sticky post keeps its flag
and follows the same chronological order. Some articles have no cover. Nonempty
cover URLs must point to the official image directory on `web-static.hg-cdn.com`.

Every page must agree on the total. The importer verifies page sizes, rejects
duplicate IDs, and checks that every previously listed ID remains present. It
replaces the file atomically after all pages pass. On failure, the stage reports
the error and leaves the last complete index in place. If a missing ID persists,
check the official listing for an intentional withdrawal before reviewing a
removal from the source file.

A new post does not wait for the night. The ten-minute dispatcher
(`importer/scripts/content/client-version-dispatch.mjs`) compares the first page of the
feed with the published index and starts an import of `endfield-news`,
`endfield-events` and `endfield-stories` when a post is missing, at most once an hour.

Endfield bulletin, banner, issue and briefing pictures share the staged-art pipeline.
The news and events importers stage missing WebPs under `content-art/endfield-<sha256 of source URL>`
with a separate `-thumb` preview. The official `cover` remains for provenance and older clients.
The new reader uses `coverPath` only after both files appear in the pinned asset index.
A failed download leaves the cover pending in quarantine for retry. To adopt an already
published pair without refetching the feed, run `npm run endfield-news:refresh -- --adopt-covers`
from `importer/`. This reconciles the news and calendar records together.

## Endfield version broadcasts

The same dispatcher checks [official broadcasts](https://www.arkpedia.net/api/home/broadcasts)
and requests the `endfield-broadcasts` stage for a new or rescheduled version program.
It shares the Endfield hourly limit. Full imports also run this stage. From `importer/`,
use `npm run endfield-broadcasts:refresh -- --dry-run` to inspect changes.

Only Global Endfield YouTube broadcasts with an explicit version or full catalogue title
qualify. A numbered stream can arrive before the catalogue. The stage writes only
`videos` in `source/data/endfield-patches.json` and never creates a guide. A replay
stays when the feed rotates. A reviewed replacement ID takes precedence and omitting
`startsAt` freezes an archive entry. A matching scheduled ID can update its airtime.
Conflicting matches are skipped. If other sources are degraded, valid Global rows still
count. An unavailable feed leaves the archive intact.

## Endfield events

The `endfield-events` stage reads the dates of every banner, weapon issue and event from
the official "Version Update Notes" that the bulletin index lists, and writes
`source/data/endfield-events.json`. From `importer/`, run
`npm run endfield-events:refresh -- --dry-run` to check it.

- "(server time)" is the same clock time on both servers, so each bound is stored as two
  instants: `asia` (UTC+8) and `americas` (UTC-5). A bound that follows maintenance is one
  moment for everyone.
- "Before version update and maintenance" takes the next version's maintenance time. Until
  that is announced, the version's end is the hour the Sanity Supply event is cut short on
  the Americas / Europe server, marked `endExpected`.
- "Ends after 3 [Chartered Headhunting] banners" counts Chartered banners from the one it
  names. While one of them is unannounced, `end` is null and `bannersLeft` says how many.
- A Chartered banner's rate-up operator stays in the next two Chartered banners. `earlier`
  holds those still in a banner: the names its notes list after its own rate-up (`operators`)
  and before the permanent operators (a name in more than three banners). Other than two is
  a misread list: that banner gets no `earlier`, and the run warns.
- An event with no stated end keeps `end: null`. Nothing is guessed.
- A line whose time cannot be read is left out with a workflow warning. The stage fails, and
  the last good file stays, when a version has no banner, when more than one time in five
  cannot be read, or when a version that was published is gone. Teach `readWindow` the new
  wording and add its line to `test-endfield-events.mjs`.
- Version 1.0 had no update notes and is not listed.

Calendar artwork follows the dated event, including each rerun.

- A combined headhunting and weapon notice uses its operator as the bulletin cover.
  For the weapon, the importer reads the strip immediately under that issue's named
  details heading. For example, [notice 0733](https://endfield.gryphline.com/en-us/news/0733)
  contains both Precious Scarlet and Scarlet Claws Issue. An unrecognized section
  produces a warning and leaves the weapon art blank.
- For entries without an individual cover, review the exact version and entry ID
  in `importer/config/endfield-event-covers.json`. Use the image's actual width and
  height. The 1.7 gameplay artwork comes from the English
  [version guide](https://endfield.gryphline.com/version_briefing/latest?source_from=official)
  announced in [notice 9569](https://endfield.gryphline.com/en-us/news/9569).
  The guide changes each release, so keep the versioned CDN paths in the mapping.
- Local paths point to the image repository's `endfield/events/` and
  `endfield/gamemodes/` folders. A sign-in without its own banner can use its named
  permit. Combat Drills use the trial operator already identified in the record.
  Publish new local artwork before the corresponding data release.

## Endfield operator stories

After the calendar refresh and the last image pin update, `endfield-stories` joins
each roster ID to its side mission achievement and English title as described in
[the catalogue](catalogue.md#operator-stories). Only one matching narrative event and
one matching operator qualify. A roster entry, banner date or portrait is insufficient.

The image repository syncs the English narrative event uploads separately. The importer
requires the event's slug in `asset-manifest.json` and its matching narrative upload title
in `sources/endfield-assets.json`, both at the same pinned image commit. A successful
match fills the event's art and dimensions and adds an operator link to `endfield-patches.json`.
Calendar rebuilds preserve those event images. Existing mappings take precedence.

The regular news dispatch and nightly import run this stage. The latter also picks up
new roster entries, late artwork and full-size replacements for strips. Missing evidence
leaves the new story pending. To inspect matches from `importer/`, run
`npm run endfield-stories:refresh -- --dry-run` using the published pins.

## Endfield gear and operator builds

Run `npm run endfield-builds:refresh -- --dry-run` from `importer/` after updating the
roster and reference. The nightly `endfield-builds` stage reads the same pinned
[EndfieldData tables](https://github.com/rmxlinux/EndfieldData/tree/54b0ea00fc2f4b005b2017b95047385deb9a9755/TableCfg)
and replaces `source/data/endfield-builds.json` only after validating the joins.

* Gear comes from EquipFormulaTable outcomes. Each line retains its display index
  (1 primary, 2 secondary, 3 bonus), even for a kit with just a bonus. Values
  start at the base amount, followed by each Artificing step where supported.
  Percentages are display points. Main and Sub can be flat or percentage bonuses.
  Set descriptions use the skill rank in EquipSuitTable and its numerical parameters.
* CharacterTable supplies the unmodified level curves through the playable cap.
  At a promotion boundary, the level uses the row before promotion. The next level
  incurs the associated cost. CharBreakStageTable determines those levels, including
  level 80 for the historically named charBreak70 node. Outfitting I–III are
  [required before the next promotions](https://endfield.wiki.gg/wiki/Operator)
  and charged then, assuming none prepaid. Costs exclude optional talent nodes.
  `costs[0]` takes level 1 to 2. The two EXP item keys hold raw EXP by type, with
  a 10,000 EXP card as the illustration. Item and currency counts use actual units.
* Operator skill ranks reuse the archive's CharGrowthTable and SkillPatchTable
  reader. Each skill group has one ordered list of metric names and one row of
  values per rank. A changed metric order within a skill fails the import.
* In `upgrades`, CharGrowthTable supplies separate skillLevelUp costs for each
  skill group (including Mastery) and talentNodeMap costs for the four attribute
  nodes, ordered by promotion. CharBreakStageTable supplies the skill rank caps.
  Skill recipes exclude promotions to keep independent ranges additive.
  Optional combat talents use passiveSkillNodeInfo by index and rank, including
  the shared Endministrator kit. The first rank can be free. The talents record
  keeps all display ranks and gates, but recipes start at the first paid rank.
  Dijiang Base Skills are opt-in. Match factorySkillNodeInfo in talentNodeMap
  to SpaceshipCharSkillTable and SpaceshipSkillTable by operator, index and
  level. Keep each rank’s promotion gate, exact Greek suffix and cost. Both
  Endministrators lack these tracks. Skills with the same icon share one sprite.
  WeaponUpgradeTemplateTable gives the shared EXP and credit curve, validated
  across all weapons. WeaponBreakThroughTemplateTable supplies each weapon’s
  tuning costs. WeaponExpItemTable determines EXP item and refund values.
  [Excess EXP at tuning caps](https://endfield.wiki.gg/wiki/Weapon) is refunded
  in units of 200 EXP. The calculator assumes those units are reused.
  Recipe indices refer only to the current snapshot.
* Weapon rank descriptions and numerical parameters come from SkillPatchTable.
  Match an essence by its tag. Three-star weapons have no secondary line, so
  their second skill matches slot 2. Attribute modifiers on potentials only
  include unconditional entries. Conditional effects remain in the descriptions.
* Gear and material paths are keyed by item ID. Asset sync resolves each item's
  ItemTable iconId separately because several variants share one texture.

Check the resulting records with `node --test scripts/tests/test-endfield-builds.mjs`.

## Endfield gacha pools

The `endfield-gacha` stage reads what each Chartered and RE-Factor banner and each weapon issue can
give from the same EndfieldData commit as the roster, and writes `source/data/endfield-gacha.json`
for the app's Endfield gacha simulator. Check it with `npm run endfield-gacha:refresh -- --dry-run`.

- `headhunting` and `issue` hold the rates, guarantees and rewards of each kind of banner, under
  the names the official notices use. `pools` has one entry per banner, its `up` the rate-up.
- The tables weigh weapons (`upShare`, 25%) but not operators. The rate-up operator's half of the
  6★ is in the app, with its source.
- A banner is matched to its dates in `endfield-events.json` by kind, rate-up and `version`: an
  Arsenal Issue can raise the same weapon in two versions with different others beside it.
  RE-Factor pools have no `version`, one pool serves every run.
- The stage fails, and the last good file stays, when rates do not add up to 100%, an ID is not
  in the roster or the weapon catalogue, its rarity differs, or a pool is incomplete.
- The beginner, Basic and one-time Special banners have other rules and are left out.

## Endfield operator previews

The `endfield-tier-list` stage refreshes `operators[].details` in
`source/data/endfield-tier-list.json` using the same
[`rmxlinux/EndfieldData`](https://github.com/rmxlinux/EndfieldData) commit as the
roster, recorded in `source/data/upstream.lock.json`. The first complete set used
[`3ac2c39c`](https://github.com/rmxlinux/EndfieldData/tree/3ac2c39c0b9ceafd6d8d656b34b0ba62b988195b/TableCfg).

- Resolve `CharacterTable` by character ID. Pick the row at `CharacterConst.maxBreak`
  and `maxLevel`, since the file also contains levels beyond the playable cap.
  `AttributeShowConfigTable` identifies level (0), base HP and ATK (1–2), then
  Strength, Agility, Intellect and Will (39–42). Retain fractional base values.
  No gear, potentials, attribute bonuses or party effects enter these stats.
- Resolve profession, element and skill text through `CharProfessionTable`,
  `CharTypeTable`, `CharGrowthTable.skillGroupMap` and `I18nTextTable_EN`.
  Preserve signed text keys exactly. Rank 1 parameters come from the group's
  ordered `SkillPatchTable` rows. Preserve both branches of conditional skills
  without substituting a reader's party stats.
- An incomplete kit leaves the previous preview intact and creates an
  `operator-details:<id>` quarantine entry. A table outage retains all previous
  previews while independent roster, map and patch updates continue.

## Endfield reference

The same `endfield-tier-list` stage builds `source/data/endfield-reference.json`
from the roster and the same pinned tables. The initial
[`3ac2c39c` snapshot](https://github.com/rmxlinux/EndfieldData/tree/3ac2c39c0b9ceafd6d8d656b34b0ba62b988195b/TableCfg)
contains 36 operators, 109 potential snapshots and 86 weapons with 253 rank 1 skill descriptions.

- Match the roster by `CharacterTable.charId`. Read the first BASIC INFO record,
  CV credits, weapon type, main and secondary attributes, and battle tags from
  `CharBattleTagTable`. The English text table uses signed 64-bit keys.
- Read each operator's `CharacterPotentialTable.potentialUnlockBundle`. Keep every
  `unlockCharPictureItemList` ID in unlock order, sorting by level and preserving
  ties. Resolve `PictureItemTable` to `PictureTable` and verify the reverse item
  link. The English text table supplies the picture title and any artist credit.
  At this pin all operators unlock snapshots at P1, P3 and P5. Perlica also
  unlocks `item_pic_1_ex01_chr_0004_pelica` at P1. The two Endministrators have
  distinct images. The shared placeholder `chr_9000_endmin` is outside the roster.
- Skip story weapons in `WeaponBasicTable`. Join `weaponId` to `ItemTable` for the
  name and short description and use `/endfield/weapons/<weaponId>.webp` for art.
  Look up `baseAtk` by `weaponLv` at 1 and `maxLv` in `WeaponUpgradeTemplateTable`.
  Resolve skills in list order from each rank 1 `SkillPatchTable` row, including
  effects whose cap multiplies a bonus by its maximum stack count.
- A malformed row retains its last complete record or omits a new record and
  enters quarantine under `operator-reference:<id>` or `weapon:<id>`. An outage
  of a reference table keeps the previous reference while the tier list refresh
  continues. A successful retry clears the holds.

To reproduce the game-table joins from `importer/`, set
`ARKPEDIA_PIN_RMXLINUX_ENDFIELDDATA` to the full commit in
`data/upstream.lock.json` and run `npm run endfield-tier-list:refresh -- --dry-run`.
Omit `--dry-run` to write both files. The stage also checks the wiki for new
patches and banners independently of the game data pin.

## Endfield operator files and dialogue

The nightly `endfield-operators` stage runs after `endfield-tier-list`. Each
`source/data/endfield-operators/<charId>.json` contains one operator's full
profile. The app can load only the selected operator while the roster keeps
its compact previews. To replay from `importer/`, run

```sh
ARKPEDIA_PIN_RMXLINUX_ENDFIELDDATA=3ac2c39c0b9ceafd6d8d656b34b0ba62b988195b npm run endfield-operators:refresh -- --dry-run
```

Omit `--dry-run` to update the operator files. Use the run’s current
`data/upstream.lock.json` pin for a newer release. The
[initial game tables](https://github.com/rmxlinux/EndfieldData/tree/3ac2c39c0b9ceafd6d8d656b34b0ba62b988195b/TableCfg)
supply 210 files and 2,860 profile voice lines for 36 playable IDs.

- Join `CharacterTable.profileRecord` and `profileVoice` by character. Keep
  record and voice index order. `voId` identifies the clip. Resolve the signed
  English text IDs for files and English, Japanese, Korean and Chinese text IDs
  for dialogue. The English cast credits already live in the reference file.
  Dialogue groups follow the voice ID family. Unlock type 0 is immediate, 2 is
  promotion and 4 uses the matching `SpaceshipCharRelationLevelTable` trust tier.
- Join each `CharGrowthTable` skill group to its ordered `SkillPatchTable`
  entries for all 12 ranks. Use the game's display strings in `subDescDataList`
  and label condition-specific stats. Resolve potential and passive node
  descriptions through `PotentialTalentEffectTable` parameters, including
  attributes, skill costs and cooldowns. Both Endministrators share the
  `chr_9000_endmin` potential and talent kit. Their portrait-specific talent
  rows contain obsolete placeholder expressions. Potential 5 is still shown as
  `???` in the pinned English data. Their files, voice IDs and art are separate.
- The [Endfield Talos Wiki dialogue pages](https://endfield.wiki.gg/wiki/Ardelia/Dialogue)
  are the changing source of public audio links. Each file preserves its own
  attribution in `audioCredit.source`. Resolve only observed `<source>` filenames with
  the `https://endfield.wiki.gg/images/` prefix. Match the operator, dialogue
  title and transcript, preserving the revision query. File numbers do not
  correspond to voice indices. The two Endministrators use one page and
  distinct M/F sources. The female defeat line has a transcription difference
  on that page. All four recorded durations were checked against the matching
  `AudioDialog` entry. No client files or wiki HTML are published here.
- A new operator's dialogue page can exist without recordings. Their record then goes out
  with every game field and written line but no audio and no `audioCredit`, listed in the
  quarantine as `operator-audio:<charId>`. Each run asks again. Once an operator has
  recordings, a page without them keeps the previous record.
- At initial import the wiki supplied 11,433 links. Pogranichnik's Combo
  Casting 3 has no listed clips. Snowshine's Operation Prep 2 and Purrchena's
  Finisher 2 lack Japanese, and Fluorite's Greeting 1 lacks Korean. All seven
  slots keep their official text. No missing audio path is inferred.
- A failed table fetch stops the stage before writes. Malformed or incomplete
  operator records and unavailable dialogue pages keep the previous operator
  file, or omit a new file, with `operator-files:<charId>` in quarantine.
  A successful retry clears the hold.

## What stays in the application

- The **pull sources** and **first clears** (`pulls`): built with the pull planner's own code,
  which reaches the site's event calendar.
- **story-chapters** and **story-covers**: their source (arknights.timo.beer) refuses GitHub's
  runners.
- The checks of what pages send: **pull-odds rules** and **payload budgets**.
- When it compiles an editorial edit without a refresh, the application files the official videos
  into events again (`sync-official-videos.mjs --offline`) and rebuilds any palette whose review
  or recipe changed, so those overrides show within minutes rather than the next night.

They run in the application's compile job, on the records this leaves.

## Rollout

1. **Shadow:** started by hand, with no art-repository keys; runs were compared with what the
   application's nightly published.
2. **Scheduled:** nightly at 16:37 UTC, ahead of the application's 19:57. A failed step opens
   one **Import failing** issue (`scripts/alert-issue.mjs`), and the next clean run closes it.
3. **Cutover (2026-10-30):** the art keys are here and `IMPORT_PUBLISHES_ART` is `1`; the
   application compiles from `imports` and runs only the steps that stay.
4. **Phase 4 (2026-10-30):** the game account map, official videos, guide videos (with the
   **Guide suggestions** issue) and free rewards moved here too.
5. **Clean-up:** the application deletes its copies of every script only this job runs.

## Files both repositories keep

Some modules are read by the site and by a step here (`lib/`, a few `config/` files, the stage
runner). Each is a copy of the application's, and the application's Check compares every file the
two share, so a change lands in both or fails there.

## Event lobby music

Minigames are included: explicit main-interface or venue BGM uses can match their activity
ids, including the `_entry` venue recording. Reviewed mode-name bridges cover minigame
calendar entries without activity ids; named seasons share the
mode-wide reference. Conflicting mode-wide and season-specific references are held for
review. Exploration, battle and shop music do not qualify as a lobby.

The `event-music` stage runs after the album refresh, reading PRTS's
[game music usage reference](https://prts.wiki/w/音乐鉴赏/游戏内音乐一览) once per import.
It adds explicit main-interface uses to `source/data/event-page-music.json`.
These page themes stay separate from the song guesser, whose event coverage requires a review
of every track on an OST, including battle/story uses and exclusions.
A recording must have exactly one Monster Siren link already present in the released song
catalogue, and the usage must identify a known event or reviewed mode family by names/aliases
or activity ID. Known reviewed lobby variants do not count as conflicting choices.
Album titles and `sys_` prefixes alone never establish a lobby use. PV, battle and story tracks
are not automatically assigned as a page theme.

Reviewed choices always win. New rows record `importedBy: event-music`, activity identity and
the source anchor. Subsequent imports retain old aliases and add official Global names.
Missing recordings, ambiguous uses and conflicting references go to the existing quarantine
report; neither an outage nor a truncated/reformatted response deletes existing associations.
The stage runner restores a failed stage and lets unrelated imports continue.

`referenceRecordings` can supply a reviewed missing MSR link for an exact reference file/title
and existing catalogue id. An upstream link takes precedence over that repair. `referenceReviews`
retains a reviewed choice against an exact conflicting file/title/incoming id; changes to any
of those values reopen the alert. These records carry a reason and source, and never suppress
unrelated or future discrepancies.

`recordings` contains manually verified YouTube-only lobby fallbacks, with event names,
title, video id, recording URL, and an exact reference file/title plus usage source.
The content compiler publishes these into both the page table and playable catalogue;
no MSR ids or album releases are invented and no audio is copied. An unchanged explicit
usage covered by a reviewed video does not raise a missing-recording alert. A newly
released MSR link is imported normally and takes priority over the video fallback.

`node scripts/sync/sync-event-music.mjs --dry-run` from `importer/` prints the reconciliation
without changing records. The importer commits source to `imports`; Prepare content release
then compiles the event page's `page-music` table and publishes it with the shared release.
Preview reads that versioned table, so future links require a content release, not an app deploy.
The website still needs a playable released recording and the visitor's media/autoplay choice.

### Global announcement artwork

The official-news check can start an import when Global announces an event, before the client patch. After `regional-schedules` confirms the event and banner windows, `global-announcement-art` uses that same cached official post to select their section images. It runs the image repository’s tested `--official-only` updater, validates the image inventory, publishes with the existing repository-scoped key, and adopts the exact new image revision before content preparation. This replaces existing CN art at stable paths without a manual application deploy.

Only unambiguous sections from the confirming Global post and Yostar’s image host are accepted. Bad images preserve the previous files. Missing announcement art can still be supplied by the image repository’s daily English-upload fallback. Source hashes make repeated runs idempotent. Publication races retry from the new repository head; failed adoption is reported as a failed import stage and retried on the next import.

### Global cash packs

`event-rewards` matches dated Global offers available on or after December 28,
2026 to the pinned EN `shop_client_table.json`. A unique
`GIFTPACKAGE` recommendation must reference a one-time `shopGPDataDict` entry
with the same display name and the same two inclusive UTC-7 calendar dates.
The announcement defines the sale times. For example, the Deterministic Chaos
recommendation stays on display after the announced 03:59 cutoff.

The matched pack carries the game's `goodId` for account purchase checks.
`normalGiftParam` supplies the price in cents and purchase limit if the notice
has no reviewed value. Some recommendations only link to an image. Reviewed
USD prices from the official sale artwork are scoped to the specific post and
pack name in `build-event-rewards.mjs`. Unmatched offers keep their announced
contents and dates without a guessed product ID or price.

The same file includes `storePacks` for ongoing Global cash offers. The
[standing store list](https://arknights.wiki.gg/wiki/Store/Packs) supplies
prices and contents missing from the EN table. Official notices override it.
Global posts [299](https://www.arknights.global/news/299) and
[1695](https://www.arknights.global/news/1695) retired Starter Advanced and
Weekly Growth. [291](https://www.arknights.global/news/291) specifies three
monthly purchases each for Funding and Battle Record. The account-specific
windows follow [4814](https://www.arknights.global/news/4814) and
[4164](https://www.arknights.global/news/4164).

`global-store-packs.mjs` checks each reviewed standing product against the
shop table. It refreshes `goodIds` for monthly products by exact English
name, leaving the current group to the account import. New standing products
require reviewed contents and prices. The catalogue distinguishes 30-day
cards and login rewards from immediate currency. Free packs and level
exchanges remain outside the cash catalogue.

The six [Global Originium tiers](https://arknights.wiki.gg/wiki/Store#Originium)
use `period: "topup"`. Each tier contains base Originite Prime only.
`firstBonus` and `repeatBonus` are additional units. The $0.99 tier gives
three units on first purchase and one thereafter. The live cash catalogue
supplies product IDs at import time. Global notices such as
[2371](https://www.arknights.global/news/2371) supply the latest
`bonusResetAt` and, when announced, `nextBonusResetAt`. The importer reads
the exact UTC-7 instant without projecting a future anniversary.

The `art` paths reference Global shop sprites in
`arkpedia-image-assets/content-art/shop-packs/`. Publish those assets before
shipping the catalogue. For new offers only add paths for confirmed sprites.
`artKey` can link back to a dated announcement sheet in `event-pack-art` when
the same offer appears there. The [Starter Special Headhunting Pack
sheet](https://webusstatic.yo-star.com/web-cms-test/upload/content/2026/10/09/NW0UhXYJ.jpg)
in Global post 4814 confirms its $25.99 price.

### CN event packs

`event-rewards` reads paid offer sections from cached official CN announcements as well
as Global posts. It joins a post to its primary event by its CN source/window, or by
the CN activity's name and window. Side modes in the same festival announcement do
not inherit the main event's packs. Contents use shared item IDs for known English
names; otherwise the CN wording remains. Offers retain their actual CN sale windows
and `region: "CN"`, independently of an estimated Global schedule.

`pack-art` stages source-scoped CN sheets from the official `web.hycdn.cn` host.
A sheet must start the sale section or an explicit pack heading; it covers only the
following offers up to the next image. The existing image bounds, download budget,
publication gate and retry cache apply. Missing art never becomes a published path.

When Global announces packs, its entire pack list replaces CN's, including offers
whose names or contents differ. Global artwork is resolved against the Global post,
so CN dates/prices cannot leak into the Global catalogue. Other unconfirmed reward
kinds may continue to use CN data. Existing CN-news, event-rewards, pack-art and
staged-art stages handle future events automatically on the normal import schedule.


The app consumes `importer/config/import-stages.json` from the pinned import tree
to identify stages the importer already owns. After adding, removing, or renaming
a stage, regenerate the catalogue from `importer/` with
`node scripts/content/write-import-stage-catalogue.mjs`. The importer tests check
its equality with the stage commands.

## Integrated Strategies planner

The nightly and patch imports run `is-planner` after staged artwork is published.
This single stage rebuilds the stage books first (the runs need their enemy tags),
then the runs and theme list. A failed build rolls back the set together. Replay it
from `importer/` with the pinned checkouts used for this run.

```sh
node scripts/sync/is-planner-runs.mjs .cache/upstream/en-gamedata/en/gamedata/excel/roguelike_topic_table.json .cache/upstream/cn-resource/gamedata/excel/roguelike_topic_table.json --with-stages
```

The planner matches themes by topic ID. The English table takes over on Global
opening day. Until then a CN theme keeps the CN stage and relic text, its reviewed
title and its CN marker. New topics need published CG art. The builder keeps the
reviewed image and crop if available. New grades without reviewed multipliers list
the missing modeling. New themes group operations under Unassigned until their floor
rules are reviewed. Keep manual ending advice keyed by ending ID. New endings carry
their official names without invented route steps. Review structural translations,
floor placements, grade effects and route advice when new mechanics arrive.

IS7 route text in `is-planner-endings.mjs` resolves relics, stages, choices,
encounters, nodes and zones by their game IDs on each Global import. Keep the
original CN walkthrough strings as `stepKeys` for existing saved checklists.
Match each translated step to its original position. The parallel `stepItems`
array links each step to `run.artifacts` by relic ID. Keep acquisition advice
and optional/avoid roles here and read icons, effects and names from the
artifact record. The fourth route and its
relic requirements appear only when that ending is in the selected table.
The stage book uses the same Global zone names for its alternate sixth floors.
From IS7 onward, ending illustrations use the table’s `bgId` when published
in the public asset index.

## Regional announcements from X and Naver

The existing client-version dispatcher also checks [@ArknightsEN](https://x.com/ArknightsEN),
[@ArknightsStaff](https://x.com/ArknightsStaff), [@ArknightsKorea](https://x.com/ArknightsKorea)
and official Naver café announcements and events. A new web campaign alone,
a regional launch or an unseen café article from the last seven days can start
the usual full import. The existing busy, hourly and retry rules apply. The
import commit is marked `patch` so the application watcher can prepare and
publish it with the serving compiler. No X token or new workflow is needed.

The `social-discovery` stage runs before regional schedules. Website notices
take priority over X links for matched regional launches. Regional matches
can add a news source without creating new schedule windows. The Global
launch stage still runs after regional schedules and official website news.
An unavailable Global feed does not block JP/KR or campaign verification.

- The public Teapawt timeline supplies IDs only. Up to 20 posts from the last seven
  days are checked through FxTwitter. The account ID, handle, canonical URL, status ID
  and creation second must agree. These two third-party services can lag or fail.
  Only valid photo metadata on `pbs.twimg.com` is used. Replies and reposts are excluded.
- `data/global-social-news.json` keeps the last 256 seen IDs and structured source
  facts. Seen IDs avoid repeated lookups and dispatches. Partial lookup failures leave
  the failed IDs eligible for another try. An unavailable feed retains accepted data
  while website reconciliation continues. An incomplete Global website refresh defers new
  Global launch timing.
- The parser accepts an explicit named launch and one Global UTC−7 opening time.
  The publication year resolves a missing year, including December into January.
  Timed events require one matching catalogue entry with that confirmed start.
  They receive News links and any illustrations, with no schedule changes. The
  importer never infers closing times, banners, packs, unlocks or rewards from X.
- A new Integrated Strategies theme must match one planner title with existing art.
  The topic ID resolves its CN launch from the pinned CN table. The post supplies
  Global timing. The mode overview groups photos by post, with the trailer as the
  primary announcement when available. The News tab gets one link. A fingerprint
  protects subsequent editorial edits, and existing editorial guides remain intact.
- A matching Global website headline or numbered launch heading takes priority.
  Incidental links, shop notices and prose mentions do not count. A later notice
  replaces the generated primary link, preserves guide art and supersedes an
  importer-owned time only when its own section gives an unambiguous opening.
- Unresolved candidates go to the existing quarantine report with a direct X link.
  Missing calendar and planner matches retry from the parsed facts for seven days
  without redispatch. Conflicts and unsupported wording require review. The hold
  expires after 14 days.

From `importer/`, run `node --test scripts/tests/test-global-social*.mjs` for offline
fixtures. To refresh a disposable checkout with current website and schedule inputs,
run `node scripts/sync/sync-global-social-news.mjs`, then
`node scripts/build/build-event-rewards.mjs` with the usual pinned EN/CN tables.
