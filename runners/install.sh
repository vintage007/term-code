#!/bin/sh
# Installs Tart and GitLab Runner and downloads the virtual machines. What is already there stays as it is.
#
# install.sh               both machines
# install.sh macos-15      only this one, for example when there is no space for both
set -eu

. "$(dirname "$0")/settings.sh"

[ "$(uname -sm)" = 'Darwin arm64' ] || fail 'This needs a Mac with Apple Silicon.'
# The image of macOS 27 has a disk format that older systems cannot read.
[ "$(sw_vers -productVersion | cut -d. -f1)" -ge 26 ] || fail 'This needs macOS 26 or newer.'
for name in "$@"; do
	echo "$MACHINES" | grep -q "^$name " || fail "Unknown machine: $name. The machines are listed in settings.sh."
done

if ! command -v tart > /dev/null; then
	command -v brew > /dev/null || fail 'Install Homebrew first: https://brew.sh'
	brew tap openai/tools
	brew install openai/tools/tart
fi

mkdir -p "$RUNNER_HOME"
chmod 700 "$RUNNER_HOME"
if [ "$(shasum -a 256 "$RUNNER" 2> /dev/null | cut -d' ' -f1)" != "$RUNNER_SHA256" ]; then
	echo "Downloading GitLab Runner $RUNNER_VERSION"
	download=$(mktemp "$RUNNER_HOME/download.XXXXXX")
	trap 'rm -f "$download"' EXIT
	curl --fail --silent --show-error --location --max-time 600 -o "$download" \
		"https://gitlab-runner-downloads.s3.amazonaws.com/v$RUNNER_VERSION/binaries/gitlab-runner-darwin-arm64"
	[ "$(shasum -a 256 "$download" | cut -d' ' -f1)" = "$RUNNER_SHA256" ] || fail 'Wrong checksum of GitLab Runner'
	chmod 700 "$download"
	mv "$download" "$RUNNER"
fi

mkdir -p "$TART_HOME"
echo "$MACHINES" | while read -r name image size; do
	[ -n "$name" ] || continue
	case " ${*:-$name} " in *" $name "*) ;; *) continue ;; esac
	if has_machine "$name"; then
		echo "$name is already installed"
		continue
	fi
	free=$(df -g "$TART_HOME" | awk 'NR == 2 { print $4 }')
	needed=$((size + RESERVE_GB))
	[ "$free" -ge "$needed" ] || fail "$name needs $needed GB of free space in $TART_HOME, and there are $free GB. See \"Disk space\" in README.md."
	echo "Downloading $name, about $size GB"
	tart clone "$image" "$MACHINE_PREFIX$name"
	tart set "$MACHINE_PREFIX$name" --cpu "$MACHINE_CPUS" --memory "$MACHINE_MEMORY_MB"
done

echo 'Done. Next: try.sh, then configure.sh.'
