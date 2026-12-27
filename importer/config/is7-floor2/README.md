# Black Flow Floor 2 candidate layouts

[Original community edge table](https://github.com/kamisamax9/arknights-blacksea-route/blob/104e3315cf50bc081bb3b1713d972e5539d0635c/references/09-%E4%BA%8C%E5%B1%82%E6%9E%84%E5%9E%8B.md)
by the arknights-blacksea-route Authors, pinned at commit
`104e3315cf50bc081bb3b1713d972e5539d0635c`.

The authors derived these ten candidates from screenshots embedded in
`二层构型图.xlsx`. They label the result evidence grade B (mechanical extraction,
incomplete manual review). Their October 24 correction lists eleven faint vertical
connections despite stating ten. All eleven are present in the actual tables. Treat both geometry and exit pairs as community observations.
Compatibility with the Global client remains unverified. Nothing here establishes
normal movement costs, Artifacts, scoring, player inventory or point of entry
into an ongoing run.

Keep [LICENSE](LICENSE) and the [reference notice](references/LICENSE.md)
intact with this material. The license covers the authors' original organization
and derivation. The game names, terms, mechanics, images and other third-party
material retain their own rights. The game's creators have not endorsed this
guide. No game screenshots are included.

## Reproduce the extract

In a checkout of the community repository at the commit above, this command
prints the index and ten edge lists saved as `references/layouts.md`. It
normalizes line endings and omits unrelated prose and route preferences.

```sh
python3 - <<'PY'
from pathlib import Path
from hashlib import sha256
raw = Path("references/09-二层构型.md").read_bytes()
assert sha256(raw).hexdigest() == "efc821810d2f40541d752539572a19143ef573541d216ba4a804900d470f6076"
text = raw.decode().replace("\r\n", "\n")
index = text[text.index("| 构型 |"):text.index("> **二层 2 个")]
boards = text[text.index("## 构型1"):text.index("## 附：")]
print((index + boards).rstrip())
PY
```

The two license files are unmodified copies at the same paths. Expected
Git blob IDs for the upstream files are listed below.

| File | Git blob |
| --- | --- |
| references/09-二层构型.md | `7040d18975f0abf0ca443fd467c2ffed0bf1ee07` |
| LICENSE | `6a7ab26b72d2dfe60e1769253223e2f19542fda6` |
| references/LICENSE.md | `ca9813de108fdac2f6a8d4f84712bb8aff0c9a07` |

The nightly guide importer uses the local snapshot, with no external lookup.
Run `scripts/sync/is7-guide.mjs` from `importer/` with the pinned Global, JP
and KR clients as described in [the importer guide](../../../docs/importer.md#is7-decision-guide).

## Additional Global main areas

[The same pinned community reference set](https://github.com/kamisamax9/arknights-blacksea-route/tree/104e3315cf50bc081bb3b1713d972e5539d0635c/references)
supplies the roads in `references/main-areas.json`. Both notices above apply.
Each entry keeps the source chart number, bottom-left origin, targets and
undirected roads. Sort each pair by row then column, deduplicate mirrored
adjacency entries, then sort the pairs by the same order. Do not insert
connections between neighboring cells without a reported road.

| Floor | Reference and selection | Start source |
| --- | --- | --- |
| 1 | 17, three adjacency lists and Dreadful End index | 17 |
| 3 | 10, L1–10 left area and Dreadful Foe table | `起点表.json` for L1, L2 and L4. L8 matches all 33 left-area edges in `tools/examples/L3-L8-R2.json`. Other starts use observations below. |
| 4 | 11, L1–10 left area and Dreadful End table | Match each triple of exits to the Floor 4 index in 02. |
| 5 | 13, L1–10 left area and Dreadful Foe table. L8 has nine columns. | `起点表.json` for L2, L6, L8 and L9. Other starts use observations below. |
| 6 | 15, third ending only, 6×5, 17 edges | (0,2) with Dreadful Foe at (3,2) |

The [secondary observations](https://github.com/ega0123/hlsh-helper/tree/b81965ba78918d8d6effb0e5006dc3c9b2e617c9/data/templates)
provided 12 missing start positions as individual facts. Group normalized x
and y values within 0.04, index x left to right and y bottom to top, then
match the **complete occupied cell set**. Confirm the observed start and
any available exit coordinates. Each additional start on Floors 3 and 5
matches a unique chart, with every observed road present in that chart.
Floor 1 template numbers match directly. On Floors 2–5 template 01 maps
to L2, 02 to L3, continuing through 09 to L10, then 10 to L1.

All 43 observed starts match. Only 30 road sets agree exactly. Keep the
primary chart where edges differ on Floor 2 L5/L7, Floor 3 L2/L3/L5/L7/L9/L10,
Floor 4 L3/L6/L8 and Floor 5 L5/L9. These are candidate maps awaiting Global
confirmation. No secondary templates or screenshots are redistributed.

The selected Global client contains only the first three endings. Exclude
the fourth ending's side areas and What the Blind See. The extra label in
the stage book's `lateFloors` alone cannot establish availability.
