# Public R2 publisher

Self-contained copy of the audited Arkpedia public-assets publisher, initially introduced at 99c4f163c38542e933da313852fef67d73e61446 (PR #805) and synchronized with deterministic receipts and incremental Git caching at ecefdefec5a730107208b55be44b568e67f66330 (PR #806). The only source adaptation is the local contract import. Keep both copies synchronized when changing the object/receipt format.

The application repository is private; this job deliberately needs no access to it. Dependency installation receives no credentials. The upload step receives only object read/write credentials scoped to arkpedia-public-assets via the main-only public-assets environment. Git sources are restricted to approved public Arkpedia repositories and immutable commits. No deletion or overwrite is performed.

`native-assets.mjs` and its tests are the native public-view publisher from the
matching Arkpedia commit `a91e58c7a4dd52ec65ab40aafa2925cc964c31c9`, adapted only to local imports.
Keep its source synchronized with `scripts/content/native-assets.mjs`; keep the
contract and original mirror synchronized too. It uses the existing dependency.

The legacy migration path used an isolated sample canary. When
`ARKPEDIA_NATIVE_ASSETS_MIRROR=true` and unified publication is disabled,
the mirror job also creates immutable, URL-shaped media copies in
`arkpedia-public-assets-direct` before the live-pointer publisher can run. Failure,
including either storage budget being exceeded, blocks the pointer update.
`ARKPEDIA_ASSETS_DELIVERY=native` with mirroring disabled fails explicitly.
An atomic native-bucket lease serializes application/data publishers; per-repository
GitHub concurrency groups alone cannot coordinate them. Its 256-byte public control
object holds only a random owner ID and expiry, never credentials.

Configure the same variables/budgets as the application repository and the
main-only `public-assets` environment secrets `ARKPEDIA_NATIVE_R2_ACCESS_KEY_ID` /
`ARKPEDIA_NATIVE_R2_SECRET_ACCESS_KEY`. The new native identity needs native-bucket object read/write only. The original
source identity remains unchanged and its native-publication adapter refuses writes.
The current workflow preserves this tooling before checking out historical content,
including rollback releases predating the native publisher.
Do not enable delivery until both publishers, a full historical inventory and an
isolated native-domain canary have passed. Hostname/rule changes are separate
reviewed operations; this repository does not change DNS or serve account data.

Generated `arkpedia-data` snapshots deliberately stay on the deduplicated reader.
Native publication covers all retained media revisions, avoiding repeated copies
of thousands of unchanged JSON records per content release. The canary inventory
measured 47.6 GB across 40 media revisions, about $0.72/month before allowances
and operations; production activation is separate from the approved sample canary.

The selected steady state is now **one unified bucket**, not a permanent old
mirror dependency. `ARKPEDIA_UNIFIED_ASSETS=true` selects `unified-assets.mjs`: it
reads approved GitHub commits, writes media directly at native URL paths, and
keeps generated JSON deduplicated in the same new bucket. Media dependencies finish
before JSON readiness/live-pointer adoption. This step receives only the native
credential and skips both legacy mirror stages. Small media uploads use up to 16 concurrent transfers, with a shared 256 MB
in-flight body reservation; large originals retain that same memory bound.
Interrupted runs verify and reuse existing native paths before resuming.
Existing completed revisions do not need a Git fetch or old-bucket reads. Activate both publishers only after
the historical media/JSON migrations and new-bucket reader checks pass.

Keep unified publication, the shared Git source helpers, `mediaReadiness.mjs`,
`readiness-graph.mjs` and their tests synchronized with the application. The
public copy uses local imports.

### Completed revisions

An apply run first reads the requested receipts and follows each referenced
revision once, including the physical targets of native folder and file maps.
The publisher checks length, ETag, identity, counts, directory digests and
map structure. Data receipts must agree with each referenced media map.
A fully verified batch uses no lease, inventory, Git fetch or writes.

Missing or unreadable receipts require a new inventory under the renewable
lease. The publisher checks inventory MD5 and sizes before trusting receipts,
enforces both storage budgets before asset writes, and stops on corrupt
records or missing physical dependencies. Keep historical files and receipts.
Reverting the publisher changes only how it verifies existing pins.

Each batch reports `receiptReads`, `verifiedReceipts`, `inventoryListRequests`
(LIST pages), and `skippedInventory`. The storage totals and `remainingBytes`
are null on a skipped inventory. A planning run gives current storage usage.
The workflow's `unified-assets.test.mjs` imports `receipt-reuse.cases.mjs` to
exercise full batches, corrupt receipts and fallback under the lease.

### Native reuse compatibility

The optional `ARKPEDIA_NATIVE_MEDIA_REUSE=true` mode uses matching immutable
readiness directory hashes to reuse completed native media groups. Model bundles
remain atomic and stored bytes are unchanged. New receipts carry sparse `native`
maps; data readiness carries bounded `media` maps for its dependencies. Git JSON
and historical URLs remain unchanged. `media-reuse.mjs`, `mediaDelivery.mjs` and
`media-reuse.test.mjs` are vendored from the app with local imports only.

An old simulator snapshot may omit thousands of model folders present in a
newer physical copy. If masking those folders exceeds the 128,000-byte
version 1 map limit, the publisher uses the requested revision as the default
and lists the retained folders stored elsewhere. It checks for unexpected
files at that revision before changing the default. Every retained file still
resolves to the same physical copy. An oversized replacement map or readiness
receipt still stops publication before writes.

Deploy the app consumer with `nativeMediaDelivery: 1` first; publication refuses
reuse without that clean production capability. Enable the same flag in both
repositories after verification. Keep the existing per-run/total byte budgets,
lease, new-bucket-only destination and readiness-before-pointer ordering. Disabling
the flag does not undo published maps: older app rollback requires restoring and
verifying an unmapped historical content release first. No deletion is performed.

### Single files in image and skin folders

Reuse works per folder, so a new outfit used to store every picture in each folder it
touched again: 21 MB of new art was planned as 4.3 GB on 17 December 2026.
`ARKPEDIA_NATIVE_MEDIA_FILE_REUSE=true`, on top of the flag above, stores only the changed
files of the image and skin repositories. It is off by default. The readiness map becomes
version 2 and names the files stored at another revision than their folder; a kept file
must match its stored Git hash, or the MD5 of its original Git bytes. Those names take at
most 8,000 bytes a revision: past that, the folders that save least are stored whole again.

Set the variable only after an app release that advertises `nativeMediaFiles: 1` is in
production. Until then the publisher refuses to write. Turning it off stops new version 2
maps and leaves published ones. The simulator has [file map support](https://github.com/arkpedia/arkpedia-stage-simulator/pull/62).
Its optional publisher uses the same two switches as the main mirror. SD and
L2D models always stay in complete bundles on version 1 maps.
The app's `docs/development/unified-asset-storage.md` has the full description.

## Images before a content release

Dispatch **Content release** (`content.yml`) on `main` with only `image_revision`
set to a reviewed 40-character lowercase commit SHA from `arkpedia-image-assets`.
Leave `revision` and `animation_revision` blank. The job validates the current
release and sends only the image pin to unified storage. It requires unified
publication and uses the existing lease, byte limits, native reuse checks and
receipt verification. Check the receipt and public image URLs before adopting
the revision. Both image and animation dispatches skip the live pointer,
editorial sync and simulator backfill.

Pushes confined to `content.yml`, the event media pin helper, its test and this
README skip publication. A push that includes source or release changes still
runs the normal workflow. The heartbeat may flag a tooling-only main commit
after one hour until the next content release.

## Event animations before a content release

The existing Content release owner accepts an optional `animation_revision`: a
full immutable `arkpedia-l2d-assets` commit. This uses the same unified publisher,
bucket-scoped credential, native lease, storage budgets and verified receipts.
An asset-only dispatch skips the live-pointer job. It does not regenerate records
or promote the selected data snapshot. Normal push releases and rollbacks are
unchanged when the input is blank.

Use the current live data revision as `revision` and the reviewed asset commit as
`animation_revision` when dispatching `content.yml` on `main`. The pin helper is
preserved before selecting that older data checkout, as the publisher itself is.
Verify the new animation files over the CDN before the site adopts their URLs.

Asset-only event dispatches enable the existing verified native-media reuse mode.
The L2D repository also contains the full model archive; unchanged directory
hashes reuse completed immutable media instead of copying that archive for every
new event pack. The publisher still refuses reuse unless clean production reports
`nativeMediaDelivery: 1`, and still applies its lease, byte budgets and create-only
verification. Normal content releases continue using the repository flag.

## Stage simulator art

The stage simulator (`arkpedia/arkpedia-stage-simulator`) loads its own commit-pinned
art and lists every revision in `data/arkpedia-asset-pins.json` on its `master`
branch. After the live pointer advances, the optional `simulator_art` job runs
`simulator-pins.mjs` with a directory, batch size 10 and explicit `--apply`.
Without `--apply` the command only writes pin files. Only `image`, `skin`,
`sd` and `l2d` repositories are accepted. When both media reuse switches
are enabled, batches with image or skin pins go first. Group membership stays
unchanged so complete batches can still bypass inventory.

Each batch invokes the same unified publisher and uses the normal lease when
needed. The optional job shares one `NATIVE_NEW_BYTES` upload allowance across
all batches. It keeps another `NATIVE_NEW_BYTES` available under
`NATIVE_TOTAL_BYTES` for the next primary release. A batch that would use
that reserve or exceed the remaining allowance is deferred before writes.
The job logs a notice and stops. No batch starts after 20 minutes.

Invalid receipts, lost leases and violations of the ordinary hard budgets still
fail the simulator job. Inspect its step result separately from the overall
release status. Published batches can be verified again on the next release.
