# Data catalogue

What `source/data/` holds. Game records live only in this repository; the Arkpedia application keeps code and fetches them (its `npm run data:pull`). Existing dataset names remain stable because importers, dynamic file lookups, and refresh pipelines depend on them.

| Area | Files/folders |
| --- | --- |
| Operators | `operators-*star/`, `operator-forms.json`, `operator-voice-lines.json`, `skill-ranges.json`, `skill-timings.json` |
| Temporary operators | `temporary-operators.json` (Integrated Strategies recruits and Stronghold Protocol backups, outside the collectible roster) |
| Stages | `stages/`, `stage-geometry/`, `stage-conditional/`, `stages-content.json`, `supply-stages.json` (derived from `stages/`), stage indexes and legends |
| Enemies | `enemies/`, `enemy_appearances.json`, `enemy-stage-appearances.json` |
| Events and banners | `events/`, `headhunting_banners.json`, content windows and rotations |
| Skins and music | `skins.json`, `albums.json` |
| Global story reader | The [story reader importer](importer.md#global-story-reader) joins `story-reader-library.json` and `story-reader-chapters.json` to pinned English text and scene records in `story-reader/`. The external reader keeps its own `story-library.json` and `story-chapters.json`. Keep reviewed chronology in `story-chronology.json` and the published portrait manifest in `story-portraits.json`. |
| Story map and manga | `story-map.json` owns series IDs, story connections, board pictures and placement. `story-manga.json` indexes the [official English chapters](importer.md#english-manga), reading directions, thumbnails and ordered page URLs under the same IDs. |
| NPC archive | [Story characters](importer.md#npc-archive) in `story-npcs.json`, with chapter-specific names, artwork and English game profile sources. The app counts dialogue from `story-reader/`. |
| Base and game modes | `gamemodes/`, `base-formulas.json`, `is-nodes.json`, `is-planner/themes.json` (the themes `/game-modes/is` offers), `is-planner/stages-{2..7}.json` and `is-planner/runs-{2..7}.json` (stage variants, difficulty, relics and ending guides; Global tables, and the CN tables for a theme Global has not run, such as IS7), `ra-*.json`, `stronghold_enemies.json`, `gamemodes/stronghold/` (the Stronghold Protocol season Global plays), `gamemodes/stronghold-next/` (the one CN plays, with provisional English, not shown to readers; see [importer](importer.md#stronghold-protocol-seasons)), `mode-rotations.json`, `sss-cycle.json` (the SSS cycle the home ticker counts down to, kept by hand) |
| Planner and materials | `material-catalogue.json` (derived by `scripts/build/build-material-catalogue.mjs`), `material-names.json` (English names of CN-only materials, kept by hand), `operatorLevelExpLmd.json`, `battle-records.json`, `item-sort-ids.json`, `item-icons.json`, `import-aliases.json` |
| Endfield | `endfield-tier-list.json` (operator identity, base stats, rank 1 skills, maps, bosses and stories), `endfield-reference.json` (operator profiles, attributes, tags, voice credits, potential snapshots and weapon catalogue), `endfield-operators/<id>.json` (operator files, dialogue, voice links, skill ranks, talents and potentials), `endfield-news.json` (official English bulletin index), `endfield-events.json` (every version's banners, weapon issues and events with their dates on both servers, from the official update notes), `endfield-patches.json` (version debuts, story summaries and feature highlights), `endfield-builds.json` (craftable gear, sets, operator progression, skill rank metrics, upgrade costs, weapon ranks and essence tags), `endfield-gacha.json` (what each banner and weapon issue can give, with the game's rates and guarantees), `endfield-albums.json` |
| Games and curation | `stage-guesser.json`, `music-guesser-review.json`, `color-palette*.json`, `techniques_definitions.json` |
| Editorial pages | `event-announcements.json`, `event-pack-art.json`, `mode-details.json`, `community-{web,offline}-events.json`, `selector-{ratings,tickets,super-meta}.json`, `music-guesser-{event-music,event-expansion,main-story}.json`, `stronghold-{opening,playbook}.json`, `youtube-creators.json`, `community-projects.json`, `patreon-supporters.json` |
| Profile icons | The nightly import builds `profile-avatars.json` from the published asset index and operator records. It groups Arknights base skills by facility and includes Endfield portraits when the operator image in `endfield-tier-list.json` matches a published `endfield/operators/*.webp` file. Both editions use this catalogue. |
| Asset manifests | `assets/`: external file inventory, public availability index, and the asset repositories' pinned commits (`revisions.json`) |
| Stage simulator | `simulator/raw/enemy_database.json` and `simulator/raw/enemy_handbook_table.json`, byte-exact from the pinned EN game data, and `simulator/upstream.json`, their receipt (repository, commit, bytes, SHA256). Read by arkpedia-stage-simulator, not by the site. |
| Polls and statistics | `polls/index.json` (every poll, open or closed), `polls/<id>.json` (a closed poll's frozen result, e.g. `power-scale-v1.0.json`), and later `statistics/` (dated aggregates). Totals only: votes and per-person data stay in Arkpedia's database, and raw responses are archived privately. |

Keep publication explicit and preserve source provenance. Never add raw survey responses, account ids or per-person records here.

## Ceobe's Fungimist archive

`is-planner/is1-archive.json` is a historical Global catalogue. Keep it outside
`themes.json` and the nightly planner import. The original event used
`roguelike_table.json`. The later `rogue_1` topic is Phantom (IS2) and reuses IDs.

[Global notice 431](https://www.arknights.global/news/431), section 07, supplies
the title and inclusive server-time minutes. Adventures ended March 18, 2021.
Honey Biscuit Castle stayed open through March 25 at 03:59 UTC−7.

The March 26 en_US snapshot retains the English stage, ending and collectible
text. The builder strips game styling, pairs 21 emergency conditions with their
base operations and checks all 32 level filenames. The 190 relic records include
8 starting squads and 182 numbered collectibles with effects, including penalties.
Hidden unlock strings remain as printed. These are catalogue entries, without
claims about drop pools or route steps. Ending items come from `unlockItemId`.

Reproduce from the repository root with a temporary directory for inputs.

```sh
dir=$(mktemp -d)
rev=1be695b5f0b768dc2db6702fa6d0c9d8438ed601
repo=Kengxxiao/ArknightsGameData
curl -fsSL "https://raw.githubusercontent.com/$repo/$rev/en_US/gamedata/excel/roguelike_table.json" -o "$dir/table.json"
curl -fsSL "https://api.github.com/repos/$repo/contents/en_US/gamedata/levels/activities/act12d6?ref=$rev" -o "$dir/levels.json"
node scripts/build-is1-archive.mjs "$dir/table.json" "$dir/levels.json" > "$dir/archive.json"
diff -u source/data/is-planner/is1-archive.json "$dir/archive.json"
node --test scripts/is1-archive.test.mjs
```

### Historical planner books

The app loads `theme-1.json`, `stages-1.json` and `runs-1.json` separately from
the nightly themes. Use the `is1_` prefix for saved stage and run choices.
The archive retains original game IDs. Never pass IS1 through the permanent
topic importer. The original item `iconId` and ending `backgroundId` resolve in
`content-art/integrated-strategies/is1/`. The first two endings share the
same background. The image repository records the historical PRTS sources
and checksums in `sources/is1-game-art.json`. The theme uses the existing `/content-art/rogue_0.webp`.

[PRTS stage and route tables](https://prts.wiki/w/刻俄柏的灰蕈迷境) support the
floor assignments and authored ending advice. Global records supply English
terms, difficulty rules and buff selectors. Relic 150's class conflicts with
its English text, so the planner skips its effect. Unsupported effects remain
descriptive. Select curse or bonus items manually. The planner does not draw
random rewards or simulate progression.

The stage builder reads the historical enemy database and 32 level files at
the same revision, checking the combined digest in filename order. The current
handbook supplies profile links, icons and ranks. Spawn counts follow the
planner's conditional roster rules. One unused enemy reference has no spawn.
Maps preserve the top row first. These isolated maps have no stage detail page
or timed playback. Rebuild after the archive commands above.

```sh
mkdir -p "$dir/levels"
jq -r '.[].download_url' "$dir/levels.json" | xargs -P 4 -n 1 curl -fsSL --output-dir "$dir/levels" -O
curl -fsSL "https://raw.githubusercontent.com/$repo/$rev/en_US/gamedata/levels/enemydata/enemy_database.json" -o "$dir/levels/enemy_database.json"
python3 scripts/build-is1-stages.py "$dir/table.json" "$dir/levels" > "$dir/stages-1.json"
node scripts/build-is1-runs.mjs "$dir/table.json" > "$dir/runs-1.json"
diff -q source/data/is-planner/stages-1.json "$dir/stages-1.json"
diff -q source/data/is-planner/runs-1.json "$dir/runs-1.json"
```

## Endfield patch highlights

Edit `source/data/endfield-patches.json` by hand for each release. Use the official English update notice linked in `endfield-events.json`. Match the new operator, weapon and area sections to catalogue IDs in `endfield-tier-list.json` and `endfield-reference.json`. Include lower rarities and reward weapons. Reruns and dates belong in the calendar. Keep story and feature summaries brief and original. A story's optional `imageId` points to a story illustration for the same version.

Keep official [English preview programs](https://www.youtube.com/@ArknightsEndfieldEN/streams) in the separate `videos` list so an announced version can have a video before it has patch notes. Use the YouTube watch ID and set `kind` to `livestream` for broadcasts and their archives, `preview` for separately uploaded programs or `trailer` for trailers. For an upcoming program, record the announced airtime as `startsAt` in UTC. Keep the replay ID after the broadcast. The [November reveal](https://www.youtube.com/watch?v=FoPHvgCU_Pw) covered 1.7. The [2.0 preview](https://www.youtube.com/watch?v=-VuvS4nX5qs) aired December 29, 2026 at 19:30 UTC+8.

### Version previews

Use `previews` for a substantive program guide before patch notes arrive. Keep these records separate from `versions` so older readers still show the broadcast. Link the official notice in `notice`, retain the broadcast in `videos` and include a separate `trailerId` when available. Use `launchDate` only for an explicitly announced calendar date. Leave exact windows to the verified calendar.

Put claim instructions for the official version guide in `registration`. Set `endsAt` from its notice with an explicit UTC offset. The [2.0 notice](https://endfield.gryphline.com/en-us/news/8984) sets a deadline for both pre-registration and browsing. The separate `rewards` list starts with an anniversary overview. A redemption `code` has its own deadline. Omit its `endsAt` if the publisher only says it expires before maintenance.

Put announced operators, weapons, areas and bosses under `announced` while they lack catalogue IDs. Each entry uses the same `title`, `description`, optional `image` and timestamped `source` as preview stories and highlights. Images belong under `/endfield/patches/<version>/`. Keep reruns in highlights. Once the full guide and catalogue are available, move verified debuts into the ID lists in `versions` and retire the preview.

Group preview highlights by `headhunting`, `pass`, `events`, `gameplay`, `equipment` or `quality`. Keep collaborations, merchandise and future plans that have no confirmed debut in the separate `program` list. Retain the timestamped program links for each. Read server times from the official English guide or notice, respecting after-update and before-maintenance labels. The [anniversary overview](https://x.com/AKEndfield/status/2138251259719336235) confirms when Fortune Connect-and-Win and the other 2.0 gifts become available.

Use `preUpdate: true` for a reward that ends at launch, such as [Pallid Anomaly](https://x.com/AKEndfield/status/2138115360641445997). Omit `endsAt` until the exact maintenance time is known. Use `rewardTitle` for newly listed activities so older readers preserve existing links. Give each new activity a unique `rewardId` or its own pre-update link. Put purchases in `paidOffers`. Keep their `items`, including the 1,500 Oroberyl in the [Cosmic Echoes Collection Pack](https://x.com/AKEndfield/status/2137901448679534904), out of the free reward totals.

### Operator skins

Record announced outfits in the top-level `skins` list in `endfield-patches.json`, even when the version has no guide yet. Give each outfit a stable `id`, a roster `operatorId`, its debut `version` and an official `source` link. Use a timestamp for a broadcast reveal. Add `name` and `obtain` only when confirmed. Use `portrait` and `weaponShell` for the names of included items. The optional `image` points to the original slide at `/endfield/skins/<id>.webp`. The optional `artwork` points to `/endfield/skins/<id>-artwork.webp` in the image repository.

Use `details` for outfit notes. Link a separate accessory or a general weapon shell explanation to an existing highlight in the same version by `accessoryTitle` or `weaponShellGuideTitle`.

Keep the showcase link separate from `offer.source`, which documents the acquisition terms. The [Adornments Mall announcement](https://www.youtube.com/watch?v=-VuvS4nX5qs&t=2903s) described payment in Origeometry or by direct purchase. For the 2.0 `bundle`, `discount` applies throughout the version and `regular` for a limited time afterward. A `login` gift is free. For Perlica, `priceSource` links to the earlier figures recorded in `discount` and `regular` for context only. The later gift announcement supersedes those prices.

### Operator stories

In `endfield-patches.json`, `operatorStories` links an operator ID to a reviewed narrative event ID.
Check every roster ID's final suffix against `achv_quest_<suffix>` in
[AchievementTable](https://github.com/rmxlinux/EndfieldData/blob/54b0ea00fc2f4b005b2017b95047385deb9a9755/TableCfg/AchievementTable.json).
Resolve the medal's `name.id` with [I18nTextTable_EN](https://github.com/rmxlinux/EndfieldData/blob/54b0ea00fc2f4b005b2017b95047385deb9a9755/TableCfg/I18nTextTable_EN.json)
using exact 64-bit keys. The eleven matches through 1.7 have the same names as the
[narrative events](https://endfield.wiki.gg/wiki/Event/Narrative) after removing medal quotation marks and ignoring capitalization.

For 1.1 onward, use the calendar's Narrative Event name and cover. The launch version
has no calendar rows, so its four entries carry the English medal title and the
image repository's event artwork directly. Wulfgard's Lone Wolf uses a wide strip.
Keep portrait records separate. The [story importer](importer.md#endfield-operator-stories) adds verified future stories and their artwork.

### Launch coverage

The launch record uses the [release preview](https://endfield.gryphline.com/en-us/news/4499), [launch time](https://endfield.gryphline.com/en-us/news/9574) and [start of 1.1 maintenance](https://endfield.gryphline.com/en-us/news/9570). Its operator, weapon and map lists are the 1.7 catalogue minus the confirmed 1.1–1.7 debuts. Both Endministrator forms have their own IDs. Keep these launch lists fixed when the catalogue grows.

For bosses, check both the display and in-game names against the new enemies. Two notices abbreviate the enemy list. The fights with [Ruan Yi in 1.1](https://www.youtube.com/watch?v=fPWhZEoVjSA) and [Si in 1.6](https://www.youtube.com/watch?v=kx0HmPPLVk4) also have version-specific footage or music.

Run `node --test importer/scripts/tests/test-endfield-patches.mjs` from the repository root to check the references.
