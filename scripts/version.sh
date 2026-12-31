#!/bin/sh
# Prints the program version. The number is in package.json, and the release candidate suffix (rc1 to rc99) comes from the tag
# that CI runs for, such as v0.1.0-rc1. This way further candidates need no change in the repo.
set -eu

cd "$(dirname "$0")/.."
number=$(sed -n 's/^[[:space:]]"version": "\(.*\)",$/\1/p' package.json)
tag=v$number
if [ "${GITHUB_REF_TYPE:-}" = tag ]; then tag=$GITHUB_REF_NAME; fi
case ${tag#"v$number"} in
	'' | -rc[1-9] | -rc[1-9][0-9]) echo "${tag#v}" ;;
	*) echo "Tag $tag does not match version $number from package.json" >&2; exit 1 ;;
esac
