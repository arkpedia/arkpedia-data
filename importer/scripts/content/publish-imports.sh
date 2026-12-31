#!/usr/bin/env bash
# Publish the new import, preserving the last branch on a rejected update.
set -euo pipefail

# Nonfatal stages may have rolled back their own changes. Check the final tree
# before moving any remote ref, including the temporary replacement branch.
node importer/scripts/content/banner-integrity.mjs --import

ref=refs/heads/imports
remote=$(git ls-remote origin "$ref")
previous=${remote%%$'\t'*}

push_import() {
  local expected=$1 delay
  for delay in 0 2 8; do
    sleep "$delay"
    if git push --force-with-lease="$ref:$expected" origin "HEAD:$ref"; then
      echo 'published=true' >> "${GITHUB_OUTPUT:-/dev/null}"
      return 0
    fi
  done
  return 1
}

if [[ -n "$previous" ]]; then
  # A retry within the same second can produce the exact same commit. A
  # shallow fetch of that SHA would hide HEAD's parent from rev-parse.
  if [[ "$previous" == "$(git rev-parse HEAD)" ]]; then
    echo 'This commit is already on the imports branch.'
    exit 0
  fi
  git fetch --depth 1 origin "$previous"
  # A full import can rediscover the exact snapshot still waiting on the same
  # main. Read its parent from the shallow commit; a new base may fix a conflict.
  parent=$(git cat-file commit "$previous" | sed -n '2s/^parent //p')
  if [[ "$parent" == "$(git rev-parse HEAD^)" ]] && git diff --quiet "$previous" HEAD -- source; then
    echo 'These records are already waiting on the imports branch.'
    exit 0
  fi
  if ! git diff --quiet "$previous" HEAD -- .github/workflows; then
    # GITHUB_TOKEN cannot update an existing ref when its workflows would change.
    # Upload the replacement first and use a lease so an intervening write survives.
    candidate="refs/heads/import-candidate-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
    git push origin "HEAD:$candidate"
    git push --force-with-lease="$ref:$previous" origin ":$ref"
    if ! push_import ''; then
      git push --force-with-lease="$ref:" origin "$previous:$ref" ||
        echo "::error::Failed to restore $ref; the replacement is available at $candidate."
      exit 1
    fi
    git push origin ":$candidate" ||
      echo "::warning::Could not remove the published import candidate $candidate."
    exit 0
  fi
fi

push_import "$previous"
