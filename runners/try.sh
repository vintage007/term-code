#!/bin/sh
# Runs commands in a fresh copy of a machine, in the same way as a job, but without GitLab.
#
# try.sh macos-15                  downloads the project from GitHub and runs all its tests
# try.sh macos-15 'sw_vers; df -h' runs these commands
set -eu

folder=$(cd "$(dirname "$0")" && pwd)
. "$folder/settings.sh"

[ $# -gt 0 ] || fail 'Give the name of a machine, such as macos-15'
has_machine "$1" || fail "$1 is not installed. Run install.sh first."
commands=${2:-'git clone --depth 1 https://github.com/vintage007/term-code.git && cd term-code && make setup && make test'}

# Real numbers of jobs are much higher.
export CUSTOM_ENV_CI_JOB_ID=$$
script=$(mktemp)
trap '"$folder/executor.sh" cleanup; rm -f "$script"' EXIT
trap 'exit 130' INT TERM
echo "$commands" > "$script"
"$folder/executor.sh" prepare "$1"
"$folder/executor.sh" run "$script" try
