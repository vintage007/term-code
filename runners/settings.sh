# shellcheck shell=sh disable=SC2034 # the scripts that read this file use the variables
# Settings of the GitLab runners on this Mac. After a change, run `configure.sh` and `service.sh start` again.

GITLAB_URL=${GITLAB_URL:-https://gitlab.com}

# Everything the runners keep on this Mac, apart from the virtual machines: the program, its configuration and the tokens.
RUNNER_HOME=${RUNNER_HOME:-$HOME/.term-code-runners}
# The virtual machines. Another disk has to be formatted as APFS; then set TART_HOME in ~/.zshrc, so that `tart` uses it too.
export TART_HOME="${TART_HOME:-$HOME/.tart}"
# Without this, Tart makes room by deleting images it has downloaded for something else.
export TART_NO_AUTO_PRUNE=1

# The name, which is also the tag in .gitlab-ci.yml; the image; the free space in GB needed to download it.
# Apple allows at most two virtual machines with macOS at a time on one Mac.
MACHINES='
macos-27 ghcr.io/cirruslabs/macos-golden-gate-base@sha256:d06fa99f93377f83f26e99f075f62624752173594144b8850b0102babff15cc2 45
macos-15 ghcr.io/cirruslabs/macos-sequoia-base@sha256:608c32d4cd380dfe297f36e30dc5c75a6c8828daa29d5a16d33c82cd0b3e0cf1 40
'
MACHINE_CPUS=4
MACHINE_MEMORY_MB=6144
# Free space that has to remain for the copies made for jobs and for macOS itself.
RESERVE_GB=15

# Linux jobs run in containers of Docker Desktop.
LINUX_RUNNER=linux-arm64
LINUX_IMAGE=docker.io/library/debian:trixie-20261218-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979
LINUX_CPUS=6

# Jobs at the same time, from all the runners. The tests have time limits, so a busy Mac makes them fail.
CONCURRENT_JOBS=2

# From https://gitlab.com/gitlab-org/gitlab-runner/-/releases; the checksum is in the `release.sha256` file of that version.
RUNNER_VERSION=19.7.0
RUNNER_SHA256=805456f26b95b4ea936ded84688e56abafe882ab25acdaedf7ca7d8b3042c521

MACHINE_PREFIX=term-code-
JOB_PREFIX=term-code-job-
SERVICE=com.term-code.runners
RUNNER=$RUNNER_HOME/gitlab-runner
CONFIG=$RUNNER_HOME/config.toml
LOG=$RUNNER_HOME/runner.log
# launchd starts programs without the folder of Homebrew in PATH.
export PATH="$PATH:/opt/homebrew/bin"

fail() {
	echo "$*" >&2
	exit 1
}

# Not with `tart get`: every command of Tart except `clone` and `pull` deletes an interrupted download, which could be continued.
has_machine() {
	[ -d "$TART_HOME/vms/$MACHINE_PREFIX$1" ]
}
