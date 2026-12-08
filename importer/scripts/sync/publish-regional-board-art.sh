#!/usr/bin/env bash
# Copy JP's and KR's own event and banner art (the regional schedule's `art`) into the image
# repository with its tested copier (scripts/sync_regional_board_art.py there), push it, and wait
# for the asset index to adopt that revision, so stamp-regional-art.mjs can point each window at
# its copy in the same import. Main only, with the image repository's deploy key, like
# publish-global-announcement-art.sh. A host that does not answer leaves its picture for the next
# import; it does not fail the stage.
set -euo pipefail
if [ -n "${ARKPEDIA_RELEASE_BRANCH:-}" ] && [ "$ARKPEDIA_RELEASE_BRANCH" != main ]; then
  echo 'Only main publishes JP and KR artwork.'
  exit 0
fi
: "${CATALOGUE_IMAGE_DEPLOY_KEY:?Missing image repository deploy key}"
import_root=$PWD
art_work=$(mktemp -d)
trap 'rm -rf "$art_work"' EXIT
umask 077
printf '%s\n' "$CATALOGUE_IMAGE_DEPLOY_KEY" > "$art_work/image-key"
source "$(dirname "${BASH_SOURCE[0]}")/../content/data-remote.sh"
github_known_hosts "$art_work/known_hosts"
art_ssh="ssh -i $art_work/image-key -o IdentitiesOnly=yes -o UserKnownHostsFile=$art_work/known_hosts -o StrictHostKeyChecking=yes"
art_repo="$art_work/images"
expected=
published=
attempt() {
  rm -rf "$art_repo"
  git clone --quiet --filter=blob:none --no-checkout --depth 1 https://github.com/arkpedia/arkpedia-image-assets.git "$art_repo" || return 75
  git -C "$art_repo" sparse-checkout init --cone && git -C "$art_repo" sparse-checkout set scripts sources .github && git -C "$art_repo" checkout --quiet || return 75
  (cd "$art_repo" && ARKPEDIA_DATA_ROOT="$import_root" python3 scripts/sync_regional_board_art.py) || return 1
  (cd "$art_repo" && python3 scripts/validate_images.py --staged) || return 1
  if ! git -C "$art_repo" diff --cached --quiet; then
    git -C "$art_repo" -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
      commit --quiet -m 'Copy JP and KR event and banner art from the regional schedule' || return 1
    GIT_SSH_COMMAND="$art_ssh" git -C "$art_repo" push git@github.com:arkpedia/arkpedia-image-assets.git HEAD:main || return 75
    published=1
  fi
  expected=$(git -C "$art_repo" rev-parse HEAD)
}
for try in 1 2 3 4; do
  status=0
  attempt || status=$?
  if [ "$status" = 0 ]; then break; fi
  if [ "$status" != 75 ] || [ "$try" = 4 ]; then exit "$status"; fi
  echo "Artwork publication raced another update; retrying from the new head (attempt $try)."
  sleep "$((15 * try))"
done
if [ -z "$published" ]; then
  echo 'No new JP or KR artwork to copy.'
  exit 0
fi
for try in 1 2 3 4; do
  npm run assets:update
  adopted=$(node -p "require('./data/assets/revisions.json')['arkpedia-image-assets']")
  if [ "$adopted" = "$expected" ]; then
    node scripts/sync/refresh-media-pins.mjs
    exit 0
  fi
  if [ "$try" = 4 ]; then
    echo 'The asset index has not adopted the published JP/KR artwork revision; the stage will retry next import.' >&2
    exit 1
  fi
  sleep "$((15 * try))"
done
