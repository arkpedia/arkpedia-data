# Unofficial operator translations and combat keywords

`source/data/operator-translations.json` contains CN → English replacements keyed by
immutable character ID and exact original text. Initial coverage is Homebound, Pedro,
de Toledo, Clementia, Mechanist and Jacinta: all remaining Chinese mechanics in their
traits, skills (every rank/mastery), talents (every promotion/potential), potentials,
base skills, modules and tags. Names are provisional. These translations were prepared
with AI assistance by Arkpedia; they are not Hypergryph/Yostar localizations or credited
to another community translator. Existing English fan text keeps its original wording.

The source sentences are retained verbatim beside each replacement. Changed CN text
must receive a new entry after review; the application never applies a replacement to
a different sentence. Official Global traits and skills bypass the overlay; exact CN-only module text can still be translated. The game overview is also included for all CN operators with a Chinese overview. Archive stories, voice actor names and editorial guides remain outside the supplement.
Skill and base-skill artwork retains its original filename when its display name changes.

`source/data/combat-keywords.json` contains English definitions from the game's
`termDescriptionDict` (combat `ba.*` entries). The initial snapshot was retrieved on
2026-11-15 from [ArknightsAssets/ArknightsGamedata](https://github.com/ArknightsAssets/ArknightsGamedata/blob/master/en/gamedata/excel/gamedata_const.json).
The application's combat-keyword generator can regenerate it from a reviewed pinned Global constants file. Elemental terms combine the
enemy-target and ally-target definitions with explicit labels; they must not describe
Nervous Impairment against enemies using the ally-only stun/True damage behavior.
Aliases cover existing inflections such as Stunned; text matching is by whole word.

Both supplements are game records: hydrate them into the application alongside existing
`data/` records and compile a content release with the companion application change.
Older application content snapshots remain readable without the supplements.

The supplement also covers CN-only module names, missions and every upgrade stage on
Blaze the Igniting Spark, Fiammetta, Gavial the Invincible, Kirin R Yato, Narantuya,
Qiubai, Reed the Flame Shadow, Shu, Ulpianus and Vulpisfoglia. Their module disclaimer
is separate from their official English skills and talents. Total initial coverage:
251 exact-source strings across 32 operators, including 21 game overview translations.

The companion application seeds missing supplements from this immutable source commit
with checksum verification. Its server backfills older published operator pages and
preview API payloads, allowing isolated Preview review before a production content release.
Newer compiled content carries the enriched payload and remains authoritative.

## Shared Base terminology

`source/data/base-skill-glossary.json` records four shared terms and the eleven game buffs that reference them. IDs come from the pinned CN building/constants tables; names and definitions prefer Global English when that term exists. CN-only group member names come from the canonical operator rosters. The record includes immutable source links. Monster Hunter Squad normalizes to the official Monster Hunter Party (`cc.tag.mh`); the Bubble Kingdom Hunting Squad (`cc.tag.mh2`) remains separate. The CN place name 泡影国 consistently uses Bubble Kingdom in the English supplement. Source descriptions and numeric effects are preserved.

Voice transcript audit (2026-11-15): the current Global and supplemental English charword tables contain no rows for the 23 CN-only operators with Chinese transcripts. Community dialogue pages checked for those operators contain Chinese text (four pages were absent); isolated untranslated battle exclamations are not treated as English translations. Retain the explicit Chinese game text label; no voice transcript translation is claimed.

## Scoped combat effects

`source/data/combat-keyword-supplement.json` adds seven effects to the original 55.
Keep the two files separate so readers that only support the original table cannot
attach the new names to unrelated prose. Seed this file through the same immutable
commit and SHA-256 check as the other operator text records.

The English client supplies **Arts Amplification**. The six other English names and
explanations are Arkpedia renderings of the pinned Chinese client, prepared with AI
assistance. `official` describes the canonical English name and definition only.
`sourceName` retains the Chinese client name. Aliases match existing English records
verbatim, including Arts Abundance on Yukari and Arts Supplement on Astgenne's DEC-X
module. The same S.E.E.S. roster is used in combat and Base, with separate IDs.

| Client term | English name | Reviewed effects |
| --- | --- | --- |
| `ba.magicarcane` | Arts Amplification | Kirin R Yato and Astgenne the Lightchaser modules, Yukari Takeba S2 |
| `ba.groundbind` | Grounded | Angelina the Mellow Wish S2 |
| `ba.airprotect` | Anti-Air Sanctuary | Angelina the Mellow Wish S3, Jacinta talents and module |
| `ba.nightmare` | Nightmare | Morpheus S2 |
| `ba.triggereffect` | Trigger effect | Pedro, Yukari Takeba and Тоска traits and skills, Тоска talents |
| `ba.dt.rampage` and `ba.dt.rampage2` | Frenzy | Caleido S1, S2, talent and module |
| `ba.sees` | S.E.E.S. | Makoto Yuki's talent |

Use `scopes[operator.internalName]` to select eligible **effect descriptions**.
Match bounded spellings case-insensitively, preserving punctuation and choosing the
longest match first. Anti-Air Sanctuary takes precedence over ordinary Sanctuary.
Ignore headings, missions and names such as S.E.E.S. Leader, even if that talent has
an eligible description. The operator Nightmare's own skill has a different effect.
Named summons may use the `summons` section when their descriptions carry a verified
term. None of these seven occur on summons in this snapshot. When another operator's
synergy quotes an eligible effect, inherit its IDs by exact English description,
independent of the page showing the quote. Translate the display and explanation
together by canonical ID, leaving the English lookup string intact.

Frenzy has two targets. Caleido inflicts `enemyTerm` on enemies in S1 and S2. Her S2
also converts incoming damage into Frenzy on herself. Keep both labeled definitions
together as for the other Elemental Injury terms.

Run `node --test scripts/combat-keyword-supplement.test.mjs` after compiling the
release. To recheck the client references offline, place each file listed under
`sources[region].sha256` from its pinned `root` in `<directory>/<region>/<filename>`
and run the test with `ARKPEDIA_COMBAT_TABLES=<directory>`. The test verifies the
file hashes and the client tags behind the reviewed scopes.

On a client refresh, compare `termDescriptionDict` by ID, then inspect tagged skills,
traits, talents, summons and module stages. Review new spellings and scopes before
adding them. Replace provisional wording once the English client covers a term.
If the main combat table acquires the ID, reconcile the aliases and context gates in
the reader and retire the duplicate in the same reviewed update. Retain older source
spellings while existing operator translations or cached pages still use them.
