#!/bin/sh
# Uruchamia term-code we własnym Node z tej paczki. Działa też przez dowiązanie, np. z ~/.local/bin.
program=$(dirname "$(readlink -f "$0")")/../lib
exec "$program/node" "$program/cli.mjs" "$@"
