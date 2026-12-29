#!/bin/sh
# Pobiera Node w wersji przypiętej przez VS Code do .tools/node, bez zmiany wersji systemowej.
# Suma kontrolna pochodzi z submodułu, więc nie zależy od serwera, z którego pobieramy.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
version=$(cat "$root/lib/vscode/.nvmrc")
target="$root/.tools/node"

case "$(uname -s)-$(uname -m)" in
	Darwin-arm64) platform=darwin-arm64 ;;
	Linux-x86_64) platform=linux-x64 ;;
	Linux-aarch64) platform=linux-arm64 ;;
	*) echo "Niewspierana platforma: $(uname -s) $(uname -m)" >&2; exit 1 ;;
esac

if [ -x "$target/bin/node" ] && [ "$("$target/bin/node" --version)" = "v$version" ]; then
	echo "Node v$version jest już w $target"
	exit 0
fi

archive="node-v$version-$platform.tar.gz"
expected=$(awk -v name="$archive" '$2 == name { print $1 }' "$root/lib/vscode/build/checksums/nodejs.txt")
[ -n "$expected" ] || { echo "Brak sumy kontrolnej dla $archive" >&2; exit 1; }

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl --fail --silent --show-error --location --max-time 300 -o "$work/$archive" "https://nodejs.org/dist/v$version/$archive"

if command -v sha256sum >/dev/null 2>&1; then
	actual=$(sha256sum "$work/$archive" | cut -d' ' -f1)
else
	actual=$(shasum -a 256 "$work/$archive" | cut -d' ' -f1)
fi
[ "$actual" = "$expected" ] || { echo "Zła suma kontrolna $archive" >&2; exit 1; }

mkdir -p "$work/node"
tar -xzf "$work/$archive" -C "$work/node" --strip-components=1
mkdir -p "$root/.tools"
rm -rf "$target"
mv "$work/node" "$target"
echo "Zainstalowano Node v$version w $target"
