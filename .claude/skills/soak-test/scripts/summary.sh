#!/bin/sh
# What to look at first in the results of one or more soak tests: summary.sh logs/2026-12-31_21-33-23
set -eu
[ $# -gt 0 ] || { echo "Usage: $0 <folder with actions.jsonl>..." >&2; exit 1; }
for folder; do cat "$folder/actions.jsonl"; done | jq --slurp --raw-output '
	def median: sort | .[length / 2 | floor];
	def count_by(f): group_by(f) | map({key: (.[0] | f), count: length}) | sort_by(-.count);
	map(select(.action)) as $actions |
	"By pace:",
	($actions | group_by(.pace)[] |
		"  \(.[0].pace): \(length) actions, \(map(select(.result == "failed")) | length) failed, \((map(.ms) | add) / 360000 | round / 10) h"),
	"Failures by what was missing:",
	($actions | map(select(.result == "failed")) | count_by(.error)[] | "  \(.count) x \(.key)"),
	"Action right before a failure (the cause may be there):",
	([range(1; $actions | length) as $i | select($actions[$i].result == "failed") | $actions[$i - 1]] | count_by(.action)[] |
		"  \(.count) x \(.key)"),
	"Waited more than 2 s and succeeded:",
	($actions | map(select(.result == "ok" and .slowestMs > 2000)) | count_by(.action)[] | "  \(.count) x \(.key)"),
	"Median time (the same one for many different actions means a timer, not work):",
	($actions | map(select(.slowestMs)) | group_by(.action) | map({ms: (map(.slowestMs) | median / 10 | round * 10)}) | count_by(.ms)[:5][] |
		"  \(.key) ms: \(.count) kinds of actions")
'
