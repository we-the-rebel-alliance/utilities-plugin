#!/usr/bin/env bash
# Wait for the tagged commit's `native.yml` run on `master`, verify its manifest and attested artifacts, and stage
# `native.json` plus the pinned native programs into `$EXTRA_DIR` for the reusable plugin release workflow.
set -euo pipefail

: "${EXTRA_DIR:?EXTRA_DIR must be set}"
: "${GITHUB_REF_NAME:?GITHUB_REF_NAME must be set}"
: "${GITHUB_SHA:?GITHUB_SHA must be set}"
: "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY must be set}"
: "${RUNNER_TEMP:?RUNNER_TEMP must be set}"

deadline=$((SECONDS + 2400))
run=""
while [ -z "$run" ]; do
  run="$(gh run list --repo "$GITHUB_REPOSITORY" --workflow native.yml --branch master --commit "$GITHUB_SHA" --limit 1 --json databaseId --jq '.[0].databaseId // empty' 2>/dev/null || true)"
  [ -n "$run" ] && break
  if [ "$SECONDS" -ge "$deadline" ]; then
    echo "::error::no native run was started for $GITHUB_SHA; $GITHUB_REF_NAME would publish no native.json and no programs, so it is not released."
    exit 1
  fi
  sleep 15
done

while :; do
  state="$(gh run view "$run" --repo "$GITHUB_REPOSITORY" --json status,conclusion --jq '(.status + " " + .conclusion)')"
  status="${state%% *}"
  conclusion="${state##* }"
  [ "$status" = "completed" ] && break
  if [ "$SECONDS" -ge "$deadline" ]; then
    echo "::error::the native run $run for $GITHUB_SHA was still $status after the release's wait; $GITHUB_REF_NAME is not released."
    exit 1
  fi
  sleep 15
done

if [ "$conclusion" != "success" ]; then
  echo "::error::the native run $run for $GITHUB_SHA ended $conclusion; $GITHUB_REF_NAME would publish no native.json and no programs, so it is not released."
  exit 1
fi

manifest_dir="$RUNNER_TEMP/native-manifest"
rm -rf "$manifest_dir"
gh run download "$run" --repo "$GITHUB_REPOSITORY" --name native-manifest --dir "$manifest_dir"
manifest_file="$manifest_dir/native.json"
node scripts/release-manifest.mjs "$manifest_file" "$GITHUB_REF_NAME" "$GITHUB_SHA"

had_manifest=0
backup_manifest=""
if [ -e manifest/native.json ]; then
  had_manifest=1
  backup_manifest="$RUNNER_TEMP/native-manifest-prev.json"
  cp manifest/native.json "$backup_manifest"
fi
cleanup() {
  if [ "$had_manifest" -eq 1 ]; then
    mv -f "$backup_manifest" manifest/native.json
  else
    rm -f manifest/native.json
  fi
}
trap cleanup EXIT
mkdir -p manifest
cp "$manifest_file" manifest/native.json

rm -rf "$EXTRA_DIR/native" "$EXTRA_DIR/native.json"
mkdir -p "$EXTRA_DIR/native"
node scripts/attach-native.mjs --repo "$GITHUB_REPOSITORY" --manifest "$manifest_file" --out "$EXTRA_DIR/native"
cp "$manifest_file" "$EXTRA_DIR/native.json"

# Write the listing outside `$EXTRA_DIR`: every file inside `$EXTRA_DIR` becomes a Release asset.
node scripts/release-assets.mjs "$EXTRA_DIR/native" > "$RUNNER_TEMP/assets.txt"
extra="$(find "$EXTRA_DIR" -type f ! -path "$EXTRA_DIR/native.json" ! -path "$EXTRA_DIR/native/*")"
if [ -n "$extra" ]; then
  echo "::error::the extra release directory would carry an unnamed file: $extra"
  exit 1
fi
find "$EXTRA_DIR" -type f | LC_ALL=C sort
