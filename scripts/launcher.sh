#!/bin/sh
# Runs term-code in its own Node from this package. Also works through a link, e.g. from ~/.local/bin.
program=$(dirname "$(readlink -f "$0")")/../lib
exec "$program/node" "$program/cli.mjs" "$@"
