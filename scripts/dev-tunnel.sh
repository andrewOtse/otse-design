#!/bin/sh
# Starts the live tunnel with only git-tracked files, so local notes,
# .claude/ and .git/ never become public. Links keep edits live.
# A new file appears after `git add` and a restart.
set -e
cd "$(dirname "$0")/.."
root=$(pwd)
public_dir="$root/.netlify/tunnel"

rm -rf "$public_dir"
mkdir -p "$public_dir"
git ls-files | while IFS= read -r file; do
  [ -f "$file" ] || continue
  mkdir -p "$public_dir/$(dirname "$file")"
  ln -s "$root/$file" "$public_dir/$file"
done

exec netlify dev --live "$@"
