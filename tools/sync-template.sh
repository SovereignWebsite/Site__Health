#!/usr/bin/env bash
# Copy the health-check template's site/ into this site at one pinned commit, apply overlay/ last, and write
# site/template.json (the commit, and a hash of every file as copied and as written).
#   bash tools/sync-template.sh <template commit>
#   TEMPLATE_DIR=/path/to/a/clone bash tools/sync-template.sh <commit>   (reuse a local clone)
# Only pin a commit that cl-1.google.dev reviewed and cl-1.security.semgrep attested; cl-1.health.template says
# when to move. Never edit a copied file: what must differ goes in overlay/ (see overlay/README.md) or becomes a
# template option. Kept by cl-1.health.site@dinis.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
commit="${1:?usage: bash tools/sync-template.sh <template commit>}"
repo=https://github.com/SovereignWebsite/Site__Template__Health-Check
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
src="${TEMPLATE_DIR:-}"
if [ -z "$src" ]; then
  src="$work/template"
  git clone --quiet --filter=blob:none --no-checkout "$repo" "$src"
fi
git -C "$src" fetch --quiet origin "$commit" 2>/dev/null || true
full=$(git -C "$src" rev-parse --verify "$commit^{commit}")
mkdir "$work/out"
git -C "$src" archive "$full" site tools/stamp-assets.mjs tests/family-profile.test.mjs | tar -x -C "$work/out"
# Single-file overrides from a later commit (tools/sync-overrides.txt), written over the copy before the sync runs.
overrides=""
if [ -f tools/sync-overrides.txt ]; then
  while read -r path oc from want base; do
    case "$path" in ''|'#'*) continue;; esac
    [[ "$oc" =~ ^[0-9a-f]{40}$ ]] || { echo "sync-overrides.txt: $path needs a full commit" >&2; exit 1; }
    # Inside the copy only, and never the pinned API (its manifest is the only way in): review nits on 2e143f2, SH6-1.
    for p in "$path" "${from:-site/$path}"; do
      [[ "$p" =~ ^[A-Za-z0-9._/-]+$ ]] || { echo "sync-overrides.txt: $p has characters outside A-Z a-z 0-9 . _ / -" >&2; exit 1; }
      case "$p" in /*|*..*) echo "sync-overrides.txt: $p must be a plain relative path" >&2; exit 1;; esac
    done
    case "$path" in api/*) echo "sync-overrides.txt: $path is under api/: move the API pin instead" >&2; exit 1;; esac
    git -C "$src" fetch --quiet origin "$oc" 2>/dev/null || true
    git -C "$src" merge-base --is-ancestor "$full" "$oc" || { echo "sync-overrides.txt: $oc is not after $full" >&2; exit 1; }
    # Optional: the file the patch replaces must be this base (sha256), and the patch must be this file (sha256).
    if [ -n "${base:-}" ]; then
      have=$(sha256sum "$work/out/site/$path" | cut -d' ' -f1)
      [ "$have" = "$base" ] || { echo "sync-overrides.txt: site/$path is $have at $full, not the base $base the patch is for" >&2; exit 1; }
    fi
    git -C "$src" show "$oc:${from:-site/$path}" > "$work/out/site/$path"
    if [ -n "${want:-}" ]; then
      got=$(sha256sum "$work/out/site/$path" | cut -d' ' -f1)
      [ "$got" = "$want" ] || { echo "sync-overrides.txt: ${from:-site/$path} at $oc is $got, not $want" >&2; exit 1; }
    fi
    overrides="$overrides$path=$oc:${from:-site/$path},"
  done < tools/sync-overrides.txt
fi
SYNC_OVERRIDES="$overrides" node tools/sync-template.mjs "$work/out/site" "$full" "$repo"
