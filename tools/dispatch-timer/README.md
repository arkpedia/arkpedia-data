# Dispatch timer (hetzner-vps)

Starts `.github/workflows/client-version-dispatch.yml` on `main` every ten minutes from hetzner-vps.

The workflow's own `schedule` is hourly, but GitHub fired it only one to three times a day (December 2026). On 2026-11-30, for example, it saw new JP and KR client versions at 11:51 UTC and did not run again until 02:34 the next day. That meant a game patch, and the rerun dates its tables carry (`docs/importer.md`, **Schedule authority**), could wait half a day for its import.

The dispatcher decides for itself whether to start an import (`importer/scripts/content/client-version-dispatch.mjs`), so a run with nothing new is one short job and changes nothing. The repository is public, so these runs cost no Actions minutes. The workflow's `schedule` stays as the fallback: if the timer stops (the token expires, or the VPS is down), dispatch simply goes back to GitHub's cadence.

| File | Installed at |
|---|---|
| `trigger.sh` | `/usr/local/lib/arkpedia-dispatch/trigger.sh` (root, 0755) |
| `arkpedia-dispatch.service` | `/etc/systemd/system/arkpedia-dispatch.service` |
| `arkpedia-dispatch.timer` | `/etc/systemd/system/arkpedia-dispatch.timer` |
| the token | `/etc/credstore/arkpedia-github-token` (root, 0600) |

The service runs as a throwaway user (`DynamicUser`) with no capabilities and a read-only system. systemd hands it a copy of the token for that run alone (`ImportCredential`), and the token reaches curl on stdin, never in a command line.

## The token

A fine-grained personal access token:

- **Resource owner:** `arkpedia`
- **Repository access:** only `arkpedia/arkpedia-data`
- **Repository permissions:** Actions: **Read and write** (Metadata: read is added automatically)
- **Expiration:** the longest the organization allows. Note the date.

When it expires, the service logs a 401 and dispatch falls back to GitHub's schedule until a new token replaces the file.

## Install

```sh
# from a checkout of this repository
scp tools/dispatch-timer/trigger.sh tools/dispatch-timer/arkpedia-dispatch.{service,timer} hetzner-vps:/tmp/
ssh hetzner-vps 'set -e
  install -d -m 0755 /usr/local/lib/arkpedia-dispatch
  install -m 0755 /tmp/trigger.sh /usr/local/lib/arkpedia-dispatch/trigger.sh
  install -m 0644 /tmp/arkpedia-dispatch.service /tmp/arkpedia-dispatch.timer /etc/systemd/system/
  install -d -m 0700 /etc/credstore
  rm /tmp/trigger.sh /tmp/arkpedia-dispatch.service /tmp/arkpedia-dispatch.timer
  systemctl daemon-reload && systemctl enable --now arkpedia-dispatch.timer'
```

Then the token. Paste it at the blank line, then press Return and Ctrl-D. It travels only over SSH and is never shown or stored on this machine:

```sh
ssh hetzner-vps 'umask 077; tr -d "[:space:]" > /etc/credstore/arkpedia-github-token; chmod 0600 /etc/credstore/arkpedia-github-token'
```

## Check

```sh
ssh hetzner-vps 'systemctl list-timers arkpedia-dispatch.timer --no-pager; systemctl start arkpedia-dispatch.service; journalctl -u arkpedia-dispatch.service -n 5 --no-pager'
gh run list -R arkpedia/arkpedia-data --workflow client-version-dispatch.yml --event workflow_dispatch --limit 3
```

`Dispatcher started.` in the journal and a new `workflow_dispatch` run mean it works. Before the token exists the journal says `No GitHub token yet`.

## Remove

```sh
ssh hetzner-vps 'systemctl disable --now arkpedia-dispatch.timer
  rm -f /etc/systemd/system/arkpedia-dispatch.{service,timer} /etc/credstore/arkpedia-github-token
  rm -rf /usr/local/lib/arkpedia-dispatch && systemctl daemon-reload'
```

Then revoke the token on GitHub.
