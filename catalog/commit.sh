#!/usr/bin/env bash
# commit.sh "message" path...   Commit what a collector wrote on top of whatever is on main now.
# Two collectors may run at once and both add descriptions; a rebase would then stop on a conflict and lose hours of
# work. Instead the new main is taken as the base and only our own files are laid on it, descriptions merged one by one.
set -u
message="$1"; shift
git config user.name "catalog-bot"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
for attempt in 1 2 3 4 5; do
  git fetch -q origin main || { sleep 10; continue; }
  case " $* " in *" catalog/desc "*) python catalog/merge_desc.py || exit 1;; esac
  git reset -q origin/main          # moves the branch, keeps our files as they are on disk
  for p in "$@"; do [ -e "$p" ] && git add "$p"; done
  git diff --cached --quiet && { echo "nothing new"; exit 0; }
  git commit -q -m "$message" && git push -q origin HEAD:main && { echo "pushed"; exit 0; }
  echo "main moved, trying again ($attempt)"; sleep $((attempt * 5))
done
echo "could not push"; exit 1
