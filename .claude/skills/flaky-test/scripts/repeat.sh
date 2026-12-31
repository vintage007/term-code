#!/bin/sh
# Repeats one test for 50 seconds, 4 at a time, and counts the results. With `linux` every run is in a container with one
# processor, because a slow machine reveals more. It tests what is in `out/`, so run `make build` first.
# Usage: repeat.sh <file, e.g. out/test/e2e/mouse.test.mjs> <full name of the test> [linux]
set -eu

DURATION_S=50
AT_ONCE=4
# The version of Node is the one from scripts/node.txt. This variant of the image has Git.
IMAGE=docker.io/library/node:24.24.0-trixie@sha256:d1ad65ef0c4244223de9fb5fb5752cf756231585484fd1de67e1d66e156ca4c5

cd "$(dirname "$0")/../../../.."
file=$1
name=$2
system=${3:-}
PATH=$PWD/.tools/node/bin:$PATH
# The option takes a regular expression, and names of tests contain characters such as `+`.
pattern=$(printf '%s' "$name" | sed 's/[][\\.*^$+?(){}|/]/\\&/g')
work=$(mktemp -d)
mkdir "$work/logs"

if [ "$system" = linux ]; then
	# `out/` has the native files of this computer only.
	cp -R out "$work/out"
	node -e 'import("./scripts/native.mjs").then(({ copyNative }) => copyNative("linux-" + process.arch, process.argv[1]))' "$work/out"
fi

run_test() {
	set -- --test --test-name-pattern="$pattern" "$file"
	if [ "$system" = linux ]; then
		docker run --rm --init --cpus 1 --network none --user 1000:1000 --workdir /repo \
			--volume "$work/out:/repo/out:ro" --volume "$PWD/node_modules:/repo/node_modules:ro" "$IMAGE" node "$@"
	else
		node "$@"
	fi
}

end=$(($(date +%s) + DURATION_S))
for worker in $(seq "$AT_ONCE"); do
	count=0
	while [ "$(date +%s)" -lt "$end" ]; do
		count=$((count + 1))
		log=$work/logs/$worker-$count.log
		run_test > "$log" 2>&1 || true
		# The summary is not enough: when no test has this name, Node reports the file itself as passed.
		if grep -qF "✔ $name (" "$log"; then
			echo passed
			rm "$log"
		elif grep -qF "✖ $name (" "$log"; then
			echo failed
		else
			echo "not run, see the log"
		fi
	done &
done | sort | uniq -c

rm -rf "$work/out"
if ! rmdir "$work/logs" "$work" 2> /dev/null; then
	echo "Logs: $work/logs"
fi
