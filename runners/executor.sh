#!/bin/sh
# Runs each GitLab job in a fresh copy of a virtual machine and deletes the copy afterwards. GitLab Runner calls this script:
# https://docs.gitlab.com/runner/executors/custom/
#
# executor.sh prepare <machine>
# executor.sh run <file with commands> <stage>
# executor.sh cleanup
#
# The commands go through `tart exec`, not SSH. macOS stops programs started in the background from connecting to the local
# network until someone agrees in a window, so a job over SSH waits forever.
set -eu

. "$(dirname "$0")/settings.sh"

BOOT_TIMEOUT=180
STOP_TIMEOUT=5

# The values come from GitLab Runner. Without them, as in try.sh, any error is 1.
system_failure() {
	echo "$*" >&2
	exit "${SYSTEM_FAILURE_EXIT_CODE:-1}"
}

# Names beginning with CUSTOM_ENV_ come from the job, so they are not trusted.
case ${CUSTOM_ENV_CI_JOB_ID:-} in
	'' | *[!0-9]*) system_failure 'The job has no correct number' ;;
esac
copy=$JOB_PREFIX$CUSTOM_ENV_CI_JOB_ID

case $1 in
	prepare)
		echo "Starting a fresh copy of $2"
		tart clone "$MACHINE_PREFIX$2" "$copy" || system_failure "Could not copy $2"
		# Two copies with the same address could not use the network at the same time.
		tart set "$copy" --random-mac || system_failure "Could not set up the copy of $2"
		output=$(mktemp)
		nohup tart run --no-graphics --no-audio --no-clipboard "$copy" > "$output" 2>&1 < /dev/null &
		waited=0
		until tart exec "$copy" true 2> /dev/null; do
			if [ "$waited" -ge "$BOOT_TIMEOUT" ] || ! kill -0 $! 2> /dev/null; then
				cat "$output" >&2
				system_failure "The copy of $2 did not start"
			fi
			sleep 1
			waited=$((waited + 1))
		done
		;;
	run)
		# A login shell, because the image adds Homebrew to PATH in the profile.
		code=0
		tart exec -i "$copy" /bin/bash --login < "$2" || code=$?
		[ "$code" -ne 0 ] || exit 0
		tart exec "$copy" true 2> /dev/null || system_failure 'The virtual machine has stopped'
		if [ -n "${BUILD_EXIT_CODE_FILE:-}" ]; then echo "$code" > "$BUILD_EXIT_CODE_FILE"; fi
		exit "${BUILD_FAILURE_EXIT_CODE:-1}"
		;;
	cleanup)
		# Nothing to stop if it has not started.
		tart stop "$copy" --timeout "$STOP_TIMEOUT" 2> /dev/null || true
		tart delete "$copy" || system_failure "Could not delete $copy"
		;;
	*) system_failure "Unknown command: $1" ;;
esac
