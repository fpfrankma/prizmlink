#!/bin/sh
# Enable Pages on this existing repository using an authenticated GitHub CLI.
set -eu
cd "$(dirname "$0")"
repo=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
echo "Publish the root of $repo (main) to GitHub Pages? Type PUBLIC to continue."
read -r answer
[ "$answer" = PUBLIC ] || exit 1
gh api --method POST "repos/$repo/pages" -f 'source[branch]=main' -f 'source[path]=/' --jq '.html_url'
