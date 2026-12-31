#!/bin/sh
# Tests the finished packages from dist/ on clean systems: no internet, no root and nothing extra installed.
# Only the test driver comes from the repo. The macOS package is tested only on a Mac, because it cannot run in a container.
# Containers have the computer's architecture. CI covers the other one, because emulation on a Mac lacks system calls that Fedora's `tar` uses.
# On a Mac without Docker, as in CI, only the macOS package is tested.
set -eu

cd "$(dirname "$0")/.."
arch=$(uname -m)
version=$(./scripts/version.sh)

# The oldest supported systems have glibc 2.28: Debian 10 and the RHEL 8 family. The other two are the newest releases.
images='
docker.io/library/debian:buster-20240612-slim@sha256:bb3dc79fddbca7e8903248ab916bb775c96ec61014b3d02b4f06043b604726dc
docker.io/library/almalinux:8.10-20261114@sha256:768bedc30fe0a536adb0a65d2eddb7caad364e514fbddd0ae9e026975f590342
docker.io/library/debian:trixie-20261218-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
docker.io/library/fedora:45@sha256:a7d72ba2745b100a3351087472e5ee7b2450af7cf331e7673007e3817612839c
'

# Unpacks the package the way a user does and runs the test on it. Arguments: the archive, the folder for the program.
# shellcheck disable=SC2016 # the shell in the container expands the variables
run_test='
	tar -xzf "$1" -C "$2"
	program=$2/$(basename "$1" .tar.gz)
	TERM_CODE_PROGRAM=$program/bin/term-code exec "$program/lib/node" --test --test-force-exit \
		--import ./scripts/flush-test-output.mjs out/test/e2e/smoke.test.mjs
'

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

case $arch in
	x86_64) platform=linux-x64 ;;
	aarch64 | arm64) platform=linux-arm64 ;;
	*) echo "Unsupported architecture: $arch" >&2; exit 1 ;;
esac
# Without the rest of `out/`, so that the test cannot use the program from the repo by mistake.
set --
for folder in dist node_modules out/test scripts; do
	set -- "$@" --volume "$PWD/$folder:/repo/$folder:ro"
done

if [ "$(uname -s)" = Darwin ] && ! command -v docker > /dev/null; then
	echo "No Docker: the Linux package is not tested"
	images=
fi
# The systems are tested at once, because they are independent. Each result goes to its own file, and a `.failed` file means an error.
for image in $images; do
	name=${image%@*}
	name="${name##*/} $arch"
	log=$work/$name
	{
		docker run --rm --init --network none --user 1000:1000 "$@" --workdir /repo \
			"$image" sh -euc "$run_test" sh "dist/term-code-$version-$platform.tar.gz" /tmp > "$log.log" 2>&1 || echo "$name" > "$log.failed"
	} &
done
if [ "$(uname -s)" = Darwin ]; then
	name="macOS $(sw_vers -productVersion) $arch"
	mkdir "$work/program"
	sh -euc "$run_test" sh "dist/term-code-$version-darwin-arm64.tar.gz" "$work/program" > "$work/$name.log" 2>&1 || echo "$name" > "$work/$name.failed"
fi
wait

for log in "$work"/*.log; do
	echo "== $(basename "$log" .log)"
	cat "$log"
done

# GitHub also shows this table on the page of the run. The names of the jobs contain only the machine, not the systems tested on it.
{
	echo '| System | Result |'
	echo '|---|---|'
	for log in "$work"/*.log; do
		if [ -e "${log%.log}.failed" ]; then result='❌ failed'; else result='✅ passed'; fi
		echo "| $(basename "$log" .log) | $result |"
	done
} | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"

if cat "$work"/*.failed 2>/dev/null; then
	echo "The package does not work on the systems listed above" >&2
	exit 1
fi
