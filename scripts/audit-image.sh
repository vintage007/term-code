#!/bin/sh
# Szuka w obrazie podatności, które mają już poprawkę, i kończy się błędem, gdy któraś jest poważna. Argument: nazwa obrazu.
# Skaner dostaje plik z obrazem zamiast gniazda Dockera, bo gniazdo daje pełną władzę nad komputerem.
set -eu

cd "$(dirname "$0")/.."
scanner=docker.io/anchore/grype:v0.124.0@sha256:4a04a5aa499cf7b31034a7a64adc098d642ab35b76535db878503dfacf8e9a77
# Baza podatności zostaje między uruchomieniami; skaner sam pobiera nowszą.
database=.tools/grype
mkdir -p "$database"
work=$(mktemp -d "$PWD/.tools/audit-XXXXXX")
trap 'rm -rf "$work"' EXIT

docker save --output "$work/image.tar" "$1"
docker run --rm --user "$(id -u):$(id -g)" --volume "$work:/work" --volume "$PWD/$database:/database" \
	--env TMPDIR=/work --env GRYPE_DB_CACHE_DIR=/database \
	"$scanner" docker-archive:/work/image.tar --only-fixed --fail-on high --quiet
