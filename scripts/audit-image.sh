#!/bin/sh
# Scans the image for vulnerabilities that already have a fix, and fails when any of them is serious. Argument: the image name.
# The scanner gets a file with the image instead of the Docker socket, because the socket gives full control over the computer.
set -eu

cd "$(dirname "$0")/.."
scanner=docker.io/anchore/grype:v0.124.0@sha256:4a04a5aa499cf7b31034a7a64adc098d642ab35b76535db878503dfacf8e9a77
# The vulnerability database stays between runs; the scanner downloads a newer one itself.
database=.tools/grype
mkdir -p "$database"
work=$(mktemp -d "$PWD/.tools/audit-XXXXXX")
trap 'rm -rf "$work"' EXIT

docker save --output "$work/image.tar" "$1"
docker run --rm --user "$(id -u):$(id -g)" --volume "$work:/work" --volume "$PWD/$database:/database" \
	--env TMPDIR=/work --env GRYPE_DB_CACHE_DIR=/database \
	"$scanner" docker-archive:/work/image.tar --only-fixed --fail-on high --quiet
