#!/bin/sh
# Four testers at once at a fast pace, each in its own area: burst.sh <image> [hours]. Shows races within minutes.
set -eu
[ $# -gt 0 ] || { echo "Usage: $0 <image> [hours]" >&2; exit 1; }
export TERM_CODE_IMAGE="$1" SOAK_HOURS="${2:-0.2}" SOAK_PACE=burst
# The names of the folders in logs/ are then in local time, as with `make soak`.
export TZ="${TZ:-$(readlink /etc/localtime | sed 's|.*/zoneinfo/||')}"
cd "$(dirname "$0")/../../../.."
mkdir -p logs
compose() {
	docker compose --project-name "term-code-burst-$1" --file test/soak/compose.yaml "$2" ${3:+"$3"}
}
stop() {
	for i in 1 2 3 4; do compose "$i" down --volumes >/dev/null 2>&1 || true; done
}
trap stop EXIT
trap 'exit 130' INT TERM

compose 1 build --quiet
before=$(mktemp)
ls logs > "$before"
i=0
for only in '^(files|window|search|git: browse)' '^(editing|settings|terminal|end: the server)' '^git' ''; do
	i=$((i + 1))
	SOAK_ONLY="$only" compose "$i" up --detach >/dev/null 2>&1
	# The results are in a folder named after the second of the start.
	sleep 2
done
for i in 1 2 3 4; do
	docker wait "term-code-burst-$i-soak-1" >/dev/null
done
ls logs | grep -vxFf "$before" | sed 's|^|logs/|' | while read -r folder; do
	echo "$folder: $(sed -n 3p "$folder/report.md")"
done
rm "$before"
