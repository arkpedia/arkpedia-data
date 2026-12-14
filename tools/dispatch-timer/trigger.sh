#!/bin/sh
# Starts the client-version dispatcher (.github/workflows/client-version-dispatch.yml) on main.
# GitHub's own schedule for it is hourly but fires only one to three times a day, so a game patch
# could wait half a day for its import; hetzner-vps runs this every ten minutes instead
# (arkpedia-dispatch.timer). The dispatcher itself decides whether to start an import, so a
# run here with nothing new costs one short job and changes nothing.
#
# The token comes from systemd's credential store (ImportCredential in arkpedia-dispatch.service): a
# fine-grained token for arkpedia/arkpedia-data only, with Actions: Read and write. No token yet:
# say so and succeed, so the timer can be installed before the token exists.
set -eu

token_file="${CREDENTIALS_DIRECTORY:-/nonexistent}/arkpedia-github-token"
if [ ! -s "$token_file" ]; then
  echo "No GitHub token yet (/etc/credstore/arkpedia-github-token): nothing started."
  exit 0
fi

# The token goes to curl on stdin (--config -), never in its arguments, which other users on the
# host can read; printf is the shell's own, so it never runs as a process of its own either.
token=$(cat "$token_file")
status=$(printf 'header = "Authorization: Bearer %s"\n' "$token" | curl --config - \
  --silent --show-error --output /dev/null --write-out '%{http_code}' \
  --max-time 30 --retry 2 --retry-delay 5 \
  --request POST \
  --header 'Accept: application/vnd.github+json' \
  --header 'X-GitHub-Api-Version: 2022-11-28' \
  --header 'User-Agent: arkpedia-dispatch-timer' \
  --data '{"ref":"main","inputs":{"dry_run":"false"}}' \
  https://api.github.com/repos/arkpedia/arkpedia-data/actions/workflows/client-version-dispatch.yml/dispatches)

case "$status" in
  204) echo "Dispatcher started." ;;
  401) echo "GitHub refused the token (401): expired or revoked. Replace /etc/credstore/arkpedia-github-token." >&2; exit 1 ;;
  403|404) echo "GitHub answered $status: the token lacks Actions write on arkpedia/arkpedia-data, or the workflow moved." >&2; exit 1 ;;
  *) echo "GitHub answered $status; the next run tries again." >&2; exit 1 ;;
esac
