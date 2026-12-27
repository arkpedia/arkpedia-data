#!/usr/bin/env bash
# The nightly import, run from importer/ (whose data/ and public/ are ../source/'s): every refresh
# step of the application's Prepare content release, which compiles the release from what this
# leaves on the `imports` branch (docs/importer.md). The application keeps only the pull sources
# and first clears (built with the pull planner's own code), the story chapters and covers (their
# source refuses GitHub's runners), and the checks of what pages send (pull-odds rules, payload
# budgets).
set -euo pipefail
# What every collection held before any step: completeness fails the run if one shrinks by more
# than 2% from here, unless ARKPEDIA_ALLOW_SHRINK names it.
node scripts/content/check-completeness.mjs --record-baseline
set -euo pipefail
# Every command is a stage (scripts/content/run-stage.mjs). One that fails has what
# it changed under data/ and public/ put back, so its records stay as last published
# (one that finishes an earlier stage's output in place takes that stage back with
# it); the stages that --need it are skipped, the rest carry on, and
# data/stage-report.json and the 'Content quarantined' issue say what happened. Only
# an --invariant stage fails this step: the game tables no stage can do without (CN
# from any one of its mirrors, EN) and the completeness invariants. Its quarantine
# holds are kept even then, so the issue and the evidence show the day's, not
# yesterday's.
stage() { node scripts/content/run-stage.mjs run "$@"; }
node scripts/content/run-stage.mjs begin
trap 'node scripts/content/run-stage.mjs end' EXIT
# One commit per upstream mirror for the whole run, in data/upstream.lock.json.
stage pin-upstream -- node scripts/content/pin-upstream.mjs
# The CN tables, every one from the same mirror at one commit (Kengxxiao, else
# yuanyan3060), before anything reads them: the catalogue, voices and inventory here
# fetch theirs from the mirror this settles on, the stages of refresh-stage-data.sh
# read its checkout (scripts/content/cn-tables.mjs).
stage upstream-cn --invariant --timeout-minutes 30 -- node scripts/content/cn-tables.mjs
# Regional client titles and the separately archived CN board are independent.
stage ccb-titles --needs upstream-cn -- python3 scripts/imports/import_ccb_archive.py titles
stage ccb-boards --needs ccb-titles -- python3 scripts/imports/import_ccb_archive.py boards
stage ccb-map-labels --needs ccb-boards -- python3 scripts/imports/import_ccb_maps.py
# Each region's live client version (data/client-versions.json), after the pins: whether
# the mirror the tables come from has caught up with the game is read at the pinned commit
# (scripts/sync/watch-client-versions.mjs). It reports a mirror behind; it blocks nothing.
stage client-versions -- node scripts/sync/watch-client-versions.mjs
supplemental_charwords="$RUNNER_TEMP/en-supplemental-charwords.json"
stage charwords --output "$supplemental_charwords" -- curl --fail --silent --show-error --location --retry 3 \
  "$(node scripts/content/pin-upstream.mjs raw-url PuppiizSunniiz/ArknightsGameData_YoStar en_US/gamedata/excel/charword_table.json)" \
  --output "$supplemental_charwords"
# Adopts each asset repository's head, even past a folder this code does not map yet
# (check-published-assets.mjs --adopting); Validate holds that folder below.
stage asset-revisions -- npm run assets:update
# Before the catalogue: a skill or base skill the game spells differently gets its icon in
# this run's media plan, not the next night's (sync-operator-english.mjs main()).
# The supplement only adds voice credits here, so without it the English refresh
# still runs, reading an empty table and keeping each record's current credits.
supplement="$supplemental_charwords"
if [ ! -s "$supplement" ]; then supplement="$RUNNER_TEMP/no-supplemental-charwords.json"; echo '{}' > "$supplement"; fi
stage operator-english -- env ARKPEDIA_EN_SUPPLEMENTAL_CHARWORDS="$supplement" node scripts/sync/sync-operator-english.mjs
# The official CN announcements (data/official-news/cn), before the catalogue: an event or
# banner announced on CN is published that day, a week before the client carries it.
stage cn-news -- node scripts/sync/sync-cn-news.mjs
# The in-game notice boards of every region (data/official-bulletins.json): banners by pool
# id with their official art's hash, events and notices, as derived facts only
# (scripts/sync/sync-official-bulletins.mjs).
stage official-bulletins -- node scripts/sync/sync-official-bulletins.mjs
stage catalogue -- node scripts/sync/sync-catalogue.mjs
stage cn-outfit-shops --needs catalogue,upstream-cn -- node scripts/sync/sync-cn-outfit-shops.mjs
# Publishes the media plan the catalogue stage wrote in this run, never an older one.
stage catalogue-assets --needs catalogue -- bash scripts/sync/publish-catalogue-assets.sh
stage media-pins -- node scripts/sync/refresh-media-pins.mjs
bash scripts/sync/refresh-stage-data.sh
# JP's and KR's own event and banner art (the regional schedule's `art`, an address on Yostar's
# hosts): copied into the image repository and pinned, from main only, then each window pointed at
# its copy, which is all the site shows (scripts/sync/stamp-regional-art.mjs).
stage regional-board-art --needs regional-schedules -- bash scripts/sync/publish-regional-board-art.sh
stage regional-art-paths --needs regional-schedules -- node scripts/sync/stamp-regional-art.mjs
# Use published board crops first, then mirror other event and community artwork.
stage official-art -- node scripts/imports/import-official-art.mjs
# Confirm CN limited/crossover rules after both clients and regional schedules are read.
# Global mechanics must agree once available; JO/Orienteering retain regional rosters.
stage cn-pull-odds --needs catalogue,upstream-cn,upstream-en -- node scripts/sync/sync-pull-odds.mjs
# Keep special-mode recruits out of the collectible operator directories.
stage temporary-operators --needs upstream-en -- node scripts/sync/sync-temporary-operators.mjs
# Shadow mode, publishing nothing: the CN, Global, JP and KR game tables decoded from the
# official servers ourselves (arkprts + flatc), compared by content with the mirror copies
# this run read (scripts/imports/shadow-official-tables.py). After the stage refresh, which
# checks out the CN and EN tables; the stage checks out the JP and KR ones itself.
stage official-tables --timeout-minutes 30 -- python3 scripts/imports/shadow-official-tables.py
# The game's own names for operators, outfits and branches in Japanese, Korean and Simplified
# Chinese, joined on the game's ids, for the site's language layer (data/official-names.json).
# Also enemies, stages, materials and the other items events' reward lists print, by the ids in
# event-rewards.json, which the stage refresh writes.
# After the stage refresh (EN tables) and upstream-cn (CN tables); it checks out the JP and KR
# tables itself, from the same repository and pinned commit as the EN ones. A table that is
# missing or cut short fails it, and yesterday's names stay.
stage official-names --needs upstream-cn,upstream-en --timeout-minutes 20 -- node scripts/sync/sync-official-names.mjs
# The story readers keep their own groups and part order. This stage supplies optional display titles by client story ID.
stage official-story-titles --needs official-names -- node scripts/sync/sync-official-story-titles.mjs
# The game's own words for its terms (Stun, Arts damage, Sanity, recruitment tags) in the same
# three languages (data/game-terms.json): the glossary the site's translations keep to. Each
# curated form is checked against that client's own skill, talent and item texts by id; a form
# the client does not write fails the stage, and yesterday's glossary stays. After
# official-names, whose JP and KR checkout it reuses.
stage game-terms --needs upstream-cn,upstream-en --timeout-minutes 20 -- node scripts/sync/sync-game-terms.mjs
# The game's own words for each operator's record text (skills, talents, trait, potentials,
# base skills, modules and summons) in data/official-record-text.json. Global joins check
# EN wording and numbers. Reviewed CN-only slots use CN ids and receipts, in zh-CN only.
# Both stages reuse the official-names checkouts. A missing or short table fails the stage.
stage official-record-text --needs upstream-cn,upstream-en,operator-english --timeout-minutes 20 -- node scripts/sync/sync-official-record-text.mjs
# The game's own words for each enemy's handbook text (description, abilities, race) in the
# same three languages (data/official-enemy-text.json), keyed by slug as official-names keys
# enemy names. Written only where the EN handbook, rendered by the enemy records' own code,
# gives the record's English, and an ability list only where the client's lines match it in
# number and format; anything else stays English. After the stage refresh's enemy-records,
# whose records it pairs with, and official-names, whose JP and KR checkout it reuses. A
# missing or short table fails it; yesterday's stays.
stage official-enemy-text --needs upstream-cn,upstream-en,enemy-records --timeout-minutes 20 -- node scripts/sync/sync-official-enemy-text.mjs
# The game's own words for the stage pages' record text in the same three languages
# (data/official-stage-text.json): stage descriptions, chapter, event and mode names, storyline
# headings, map tiles and the devices a map starts with, joined on the game's ids and written
# only where the EN table gives the site's English. After the stage refresh, whose records it
# pairs with, and official-names, whose JP and KR checkout it reuses. A missing or short table
# fails it; yesterday's stays.
stage official-stage-text --needs upstream-cn,upstream-en --timeout-minutes 20 -- node scripts/sync/sync-official-stage-text.mjs
# The game's own words for what the site prints about an outfit (its blurb and collection line)
# and each outfit series' name, in the same three languages (data/official-skin-text.json),
# joined on the skin id and the brand id. A client's text is written only where it is cut the
# way the record's English was; anything else stays English. After the catalogue, which writes
# data/skins.json, and official-names, whose JP and KR checkout it reuses. A missing or short
# table fails it; yesterday's stays.
stage official-skin-text --needs upstream-cn,upstream-en --timeout-minutes 20 -- node scripts/sync/sync-official-skin-text.mjs
# The game's own words for Stronghold Protocol (alliances, decisions, strategies, equipment) in
# the same three languages (data/official-stronghold-text.json), joined to the records through
# the EN client's own season table by id. An effect line only where the EN client prints the
# record's English; a client on another season gives alliance names only. After official-names,
# whose JP and KR checkout it reuses. A missing or short table fails it; yesterday's stays.
stage stronghold-global --needs upstream-en,enemy-index -- node scripts/build/build-stronghold-season.mjs --client en
stage official-stronghold-text --needs upstream-cn,upstream-en,official-names,stronghold-global -- node scripts/sync/sync-official-stronghold-text.mjs
# The Stronghold Protocol season CN plays now (data/gamemodes/stronghold-next/), beside the one
# Global plays, so the site is ready before Global gets it. Readers do not see it. Names come by
# game id from the EN tables; CN lines become English through
# config/stronghold-provisional-en.json, and a line it lacks stays CN and is reported. When
# Global opens that season, the Global build writes the client's own text into
# data/gamemodes/stronghold/ (scripts/build/build-stronghold-season.mjs).
stage stronghold-next --needs upstream-cn,upstream-en -- node scripts/build/build-stronghold-season.mjs --client cn
# The game's own words for the furniture event pages list (a theme's name and description, each
# piece's name and how it is had) in the same three languages (data/official-furniture-text.json),
# joined on the theme and furniture ids event-rewards.json gives them. A description or "how it is
# had" line only where the EN client prints the record's English. After official-names, whose JP
# and KR checkout it reuses. A missing or short table fails it; yesterday's stays.
stage official-furniture-text --needs upstream-cn,upstream-en,official-names -- node scripts/sync/sync-official-furniture-text.mjs
# Every operator's costs -- promotions, skill levels, masteries, module stages -- written
# over whatever the record had, from the Global tables or, for a CN-only operator, the CN
# ones (scripts/sync/sync-operator-costs.mjs). Then it reads every record back and fails
# on a cost that still disagrees with the tables. After the English refresh and the
# catalogue, which write some of them, and the stage refresh, which checks out the EN
# tables; before the material catalogue, which reads the records' costs.
stage operator-costs -- node scripts/sync/sync-operator-costs.mjs
# The planner's material catalogue, from the operator records as they now stand (after
# the English refresh renames their costs), the recipes, the depot order and the item
# tables the stage refresh synced. Then the other planners' item ids for it: a
# catalogue with a material the aliases lack fails /planner's export, so if the
# aliases cannot be rebuilt the catalogue goes back to yesterday's with them (--output).
stage material-catalogue -- node scripts/build/build-material-catalogue.mjs
stage import-aliases --needs material-catalogue --output data/material-catalogue.json -- npx tsx scripts/build/build-import-aliases.ts
# The game's character and module ids, for importing an account into the planner: from
# the operator records as they now stand and the EN client's tables. A record that no
# longer lines up with the client fails it, and yesterday's map stays.
# Each profile card theme's colours, from the client's own theme bundles on Yostar's
# CDN (no table carries them); only a changed bundle is fetched. Before the id map,
# which carries them to the account page.
stage namecard-styles -- python3 scripts/imports/import-namecard-styles.py
stage game-account-map -- npx tsx scripts/build/build-game-account-map.ts
stage medal-layouts -- python3 scripts/imports/import-medal-layouts.py
# Keep the CN preview geometry independent of the Global account catalogue.
stage medal-layouts-cn -- python3 scripts/imports/import-medal-layouts.py --cn
# Shadow mode, publishing nothing: the CN client's own avatar and skill-icon sprites compared
# with the mirror files arkpedia-image-assets publishes (scripts/imports/shadow-client-art.py),
# and any operator whose avatar the client ships while the site has no icon for them yet.
stage client-art -- python3 scripts/imports/shadow-client-art.py
stage medal-catalogue -- node scripts/build/build-medal-catalogue.mjs
# Official client text follows the Global catalogue without rewriting its IDs or art.
stage official-medal-text --needs official-names,medal-catalogue -- node scripts/sync/sync-official-medal-text.mjs
# Each event's all-stages medal out of that catalogue, for the Pull Planner's rerun ticks.
stage rerun-clear-medals --needs medal-catalogue -- node scripts/build/build-rerun-clear-medals.mjs
stage reward-names -- node scripts/sync/sync-reward-names.mjs
# The voice lines take newly released operators' English text from the supplement:
# without it they keep yesterday's lines rather than fall back to Chinese. The skin
# table says which outfits bring a voice set of their own (CN's is fetched by URL).
stage voices --needs charwords -- env ARKPEDIA_EN_CHARWORDS=.cache/upstream/en-gamedata/en/gamedata/excel/charword_table.json \
  ARKPEDIA_EN_SKINS=.cache/upstream/en-gamedata/en/gamedata/excel/skin_table.json \
  ARKPEDIA_EN_SUPPLEMENTAL_CHARWORDS="$supplemental_charwords" npm run voices:refresh
# The game's own words for each operator's story text (profile, basic info, physical exam,
# archive files, voice lines) in Japanese, Korean and Simplified Chinese
# (data/official-operator-story.json). Global joins require matching EN text and shape.
# Reviewed CN-only records pair directly by id, section, unlock and current transcript.
# Neither set of CN-only joins contributes to the Global coverage checks.
stage official-operator-story --needs upstream-cn,upstream-en,operator-english,voices --timeout-minutes 20 -- node scripts/sync/sync-official-operator-story.mjs
# Monster Siren's new albums and songs, before the lyrics that key on them.
stage albums -- npm run albums:refresh
# Explicit lobby uses from PRTS, matched to released songs and known event identities.
# Independent of a failed album refresh: the previous catalogue is still valid.
stage event-music -- node scripts/sync/sync-event-music.mjs
# Arknights: Endfield's albums and songs, from its label's YouTube channel
# (data/endfield-albums.json, scripts/sync/sync-endfield-albums.mjs).
stage endfield-albums -- npm run endfield-albums:refresh
# The official English bulletin archive. A failed page leaves the last complete index in place.
stage endfield-news -- npm run endfield-news:refresh
# Arknights: Endfield's tier-list entities, from pinned EndfieldData tables and the Endfield wiki
# (data/endfield-tier-list.json, scripts/sync/sync-endfield-tier-list.mjs).
stage endfield-tier-list -- npm run endfield-tier-list:refresh
# Numbered streams can precede the catalogue. A failed roster refresh does not block them.
stage endfield-broadcasts -- npm run endfield-broadcasts:refresh
# Its banners and events with their dates, from the official update notes the bulletin index lists
# (data/endfield-events.json), named against the refreshed roster.
stage endfield-events --needs endfield-news,endfield-tier-list -- npm run endfield-events:refresh
# What each of its banners and weapon issues can give, with the game's odds and guarantees
# (data/endfield-gacha.json), from the same game pin.
stage endfield-gacha --needs endfield-tier-list -- npm run endfield-gacha:refresh
# Gear, operator curves, weapon ranks, essence tags and level-up costs.
stage endfield-builds --needs endfield-tier-list -- npm run endfield-builds:refresh
# Use the refreshed roster and the same game pin for individual operator dossiers.
stage endfield-operators --needs endfield-tier-list -- npm run endfield-operators:refresh
# Each event's PVs and official videos (data/event-videos.json), from the official YouTube
# channels' uploads (data/official-videos.json): after the albums, whose operator EPs it
# reads. Feeds on main's run only (scripts/sync/sync-official-videos.mjs). The application files
# them again offline when it compiles an editorial edit, so an override shows within minutes.
stage official-videos -- npx tsx scripts/sync/sync-official-videos.mjs
stage lyrics -- npm run lyrics:refresh
# The art the importers above staged under .cache/ instead of publishing -- a new
# event's stage renders, drop and reward icons, crests, CC/IS/RA renders, album
# covers (config/staged-art.json) -- published to arkpedia-image-assets with the same
# deploy key and publisher as the catalogue's media; then those importers run again,
# so their records point at the files and their quarantine entries clear today.
# After the last importer that stages art, before anything that reads the records.
stage staged-art -- bash scripts/sync/publish-catalogue-assets.sh --staged
# Retry even on quiet nights when the artwork or character tables arrive after a notice.
stage endfield-stories -- npm run endfield-stories:refresh
# Rebuild stages, runs and the list together after staged-art has refreshed map paths.
stage is-planner --needs upstream-en,upstream-cn,simulator-tables,is-nodes,enemy-records -- node scripts/sync/is-planner-runs.mjs .cache/upstream/en-gamedata/en/gamedata/excel/roguelike_topic_table.json .cache/upstream/cn-resource/gamedata/excel/roguelike_topic_table.json --with-stages
# The palette game's five swatches for every Base and Elite 2 artwork, read from
# arkpedia-skin-assets at the commit data/assets/revisions.json pins once staged-art,
# the last stage that moves the pins (its assets:update re-pins every asset repository),
# has run: the commit the release publishes. Only new or changed art is downloaded.
# Art without a review or recipe gets an automatic palette and a hold; the completeness
# stage holds any released operator still without one (test-stage-runner.ts keeps
# every --revisions reader after every stage that moves the pins).
stage palettes -- python3 scripts/palettes/build-color-palettes.py --revisions data/assets/revisions.json
# The icons a reader may choose as their profile avatar (public/profile-avatars.json), from the
# published asset index as staged-art, the last stage to rewrite it (assets:update), left it.
stage profile-avatars -- node scripts/build/build-profile-avatars.mjs
stage content-inventory -- node scripts/sync/sync-content-inventory.mjs
# A scheduled limited, crossover or Orienteering banner whose announcement nobody has
# read shows no odds in the pull planner. Each is listed in the daily issue until its
# rules are in data/pull-odds-rules.json (scripts/content/check-pull-odds.ts). It reads
# the day's banners, so it runs after every stage that adds them.
# What the guessers send to readers, measured once every stage that adds records has
# run. It writes nothing: over budget fails only this stage, so the daily issue names
# it until the payload is trimmed or the budget raised, and the release still goes
# out (scripts/audits/check-payload-budgets.ts).
stage completeness --invariant --keep data/quarantine.json -- node scripts/content/check-completeness.mjs
