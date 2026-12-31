#!/bin/sh
# Lists the tests that really failed in CI, also in attempts that someone later repeated with success. Jobs without a machine
# are left out. Usage: failures.sh [how many of the newest runs of the checks, 40 by default]
set -eu

# `gh run view` without `--attempt` shows the log of the newest attempt, even when the job comes from an older one.
# shellcheck disable=SC2016 # `jq` and the inner shell expand the variables
gh run list --workflow checks.yml --limit "${1:-40}" --json databaseId,attempt \
	--jq '.[] | .databaseId as $run | range(1; .attempt + 1) | "\($run) \(.)"' |
	xargs -P 8 -n 2 sh -c 'gh api "repos/{owner}/{repo}/actions/runs/$0/attempts/$1/jobs?per_page=50" --jq ".jobs[]
		| select(any(.steps[]?; .name == \"Run make test\" and .conclusion == \"failure\"))
		| \"\(.run_id) \(.run_attempt) \(.id) \(.name) on \(.head_branch)\""' |
	while read -r run attempt job where; do
		echo "== $where: run $run, attempt $attempt, job $job"
		gh run view "$run" --attempt "$attempt" --log --job "$job" |
			awk -F '\t' '/failing tests:/ { found = 1; next } found && /✖|Error:/ { sub(/^[^ ]+ +/, "", $3); print "   " $3 }'
	done
