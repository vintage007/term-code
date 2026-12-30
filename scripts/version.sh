#!/bin/sh
# Wypisuje wersję programu. Numer jest w package.json, a dopisek wydania próbnego (od rc1 do rc99) dodaje tag,
# dla którego działa CI, np. v0.1.0-rc1. Dzięki temu kolejne próby nie wymagają zmiany w repo.
set -eu

cd "$(dirname "$0")/.."
number=$(sed -n 's/^[[:space:]]"version": "\(.*\)",$/\1/p' package.json)
tag=v$number
if [ "${GITHUB_REF_TYPE:-}" = tag ]; then tag=$GITHUB_REF_NAME; fi
case ${tag#"v$number"} in
	'' | -rc[1-9] | -rc[1-9][0-9]) echo "${tag#v}" ;;
	*) echo "Tag $tag nie pasuje do wersji $number z package.json" >&2; exit 1 ;;
esac
