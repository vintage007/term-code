#!/bin/sh
# Downloads Node in the version from scripts/node.txt into .tools/, without changing the system version.
# The checksum is in the repo, so it does not depend on the server we download from.
#
# install-node.sh             Node with npm for this computer, into .tools/node
# install-node.sh <platform>  just the program and license, into .tools/node-<platform>; the package is built from them
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
checksums="$root/scripts/node.txt"
version=$(sed -n 's/.*  node-v\(.*\)-linux-x64\.tar\.gz$/\1/p' "$checksums")

# A newer Node in VS Code means that the exception described in scripts/node.txt is no longer needed.
newest=$(printf '%s\n' "$version" "$(cat "$root/lib/vscode/.nvmrc")" | sort -V | tail -n 1)
[ "$newest" = "$version" ] || { echo "VS Code already has Node v$newest; remove the exception described in scripts/node.txt" >&2; exit 1; }

if [ $# -gt 0 ]; then
	platform=$1
	target="$root/.tools/node-$platform"
	contents="node-v$version-$platform/bin/node node-v$version-$platform/LICENSE"
else
	case "$(uname -s)-$(uname -m)" in
		Darwin-arm64) platform=darwin-arm64 ;;
		Linux-x86_64) platform=linux-x64 ;;
		Linux-aarch64) platform=linux-arm64 ;;
		*) echo "Unsupported platform: $(uname -s) $(uname -m)" >&2; exit 1 ;;
	esac
	target="$root/.tools/node"
	contents=
fi

# A file gives the version, because a program for another platform cannot be asked for it.
if [ "$(cat "$target/.version" 2>/dev/null)" = "$version" ]; then
	echo "Node v$version is already in $target"
	exit 0
fi

archive="node-v$version-$platform.tar.gz"
expected=$(awk -v name="$archive" '$2 == name { print $1 }' "$checksums")
[ -n "$expected" ] || { echo "No checksum for $archive" >&2; exit 1; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl --fail --silent --show-error --location --max-time 300 -o "$work/$archive" "https://nodejs.org/dist/v$version/$archive"

if command -v sha256sum >/dev/null 2>&1; then
	actual=$(sha256sum "$work/$archive" | cut -d' ' -f1)
else
	actual=$(shasum -a 256 "$work/$archive" | cut -d' ' -f1)
fi
[ "$actual" = "$expected" ] || { echo "Wrong checksum of $archive" >&2; exit 1; }

mkdir -p "$work/node"
# shellcheck disable=SC2086 # `contents` is a list of files, or nothing, which means the whole archive
tar -xzf "$work/$archive" -C "$work/node" --strip-components=1 $contents
echo "$version" > "$work/node/.version"
mkdir -p "$root/.tools"
rm -rf "$target"
mv "$work/node" "$target"
echo "Installed Node v$version in $target"
