#!/bin/sh
# Tests the built image from outside (`docker run -it`) and from inside, with the same test as the package. Argument: the image name.
set -eu

cd "$(dirname "$0")/.."
image=$1

inside=$(mktemp)
trap 'rm -f "$inside"' EXIT
docker run --rm --init --read-only --network none --entrypoint /opt/term-code/lib/node \
	--volume "$PWD/node_modules:/repo/node_modules:ro" --volume "$PWD/out/test:/repo/out/test:ro" --workdir /repo \
	--env TERM_CODE_PROGRAM=/opt/term-code/bin/term-code \
	"$image" --test --test-force-exit out/test/e2e/smoke.test.mjs > "$inside" 2>&1 &
smoke=$!

status=0
echo "== $image, from outside"
TERM_CODE_IMAGE=$image node --test --test-force-exit --import ./scripts/flush-test-output.mjs out/test/image/image.test.mjs || status=1
wait "$smoke" || status=1
echo "== $image, from inside"
cat "$inside"
exit $status
