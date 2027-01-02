#!/bin/sh
# Writes the configuration of GitLab Runner. Asks for the token of each runner that does not have one yet; README.md says how
# to create a runner on GitLab. To change a token, delete its file in ~/.term-code-runners/tokens and run this again.
set -eu

folder=$(cd "$(dirname "$0")" && pwd)
. "$folder/settings.sh"

[ -x "$RUNNER" ] || fail 'Run install.sh first.'
umask 077
mkdir -p "$RUNNER_HOME/tokens"

# The runners use their own copy, because these files change or disappear when another branch is checked out.
cp "$folder/settings.sh" "$folder/executor.sh" "$RUNNER_HOME"

ask_for_token() {
	file=$RUNNER_HOME/tokens/$1
	[ ! -s "$file" ] || return 0
	printf 'Token of the runner %s (glrt-…, it stays invisible; Enter skips this runner): ' "$1"
	stty -echo 2> /dev/null || true
	read -r token < /dev/stdin || true
	stty echo 2> /dev/null || true
	echo
	case $token in
		'') echo "Skipped $1" ;;
		glrt-*[!A-Za-z0-9._-]* | [!g]*) fail 'This is not a token of a runner. It begins with glrt-.' ;;
		glrt-*) echo "$token" > "$file" ;;
		*) fail 'This is not a token of a runner. It begins with glrt-.' ;;
	esac
}

new=$(mktemp "$RUNNER_HOME/config.XXXXXX")
trap 'rm -f "$new"; stty echo 2> /dev/null || true' EXIT
echo "concurrent = $CONCURRENT_JOBS" > "$new"

add_runner() {
	cat <<-END >> "$new"

		[[runners]]
		  name = "$1"
		  url = "$GITLAB_URL"
		  token = "$(cat "$RUNNER_HOME/tokens/$1")"
		  limit = 1
	END
	cat >> "$new"
}

for name in $(echo "$MACHINES" | awk 'NF { print $1 }'); do
	if ! has_machine "$name"; then
		echo "Skipped $name: the machine is not installed"
		continue
	fi
	ask_for_token "$name"
	[ -s "$RUNNER_HOME/tokens/$name" ] || continue
	add_runner "$name" <<-END
		  executor = "custom"
		  shell = "bash"
		  builds_dir = "/Users/admin/builds"
		  cache_dir = "/Users/admin/cache"
		  [runners.custom]
		    prepare_exec = "$RUNNER_HOME/executor.sh"
		    prepare_args = ["prepare", "$name"]
		    run_exec = "$RUNNER_HOME/executor.sh"
		    run_args = ["run"]
		    cleanup_exec = "$RUNNER_HOME/executor.sh"
		    cleanup_args = ["cleanup"]
	END
done

if docker=$(docker context inspect --format '{{.Endpoints.docker.Host}}' 2> /dev/null); then
	ask_for_token "$LINUX_RUNNER"
	if [ -s "$RUNNER_HOME/tokens/$LINUX_RUNNER" ]; then
		# The socket of Docker is only for GitLab Runner. Given to jobs, it would let them read all the files of the user.
		add_runner "$LINUX_RUNNER" <<-END
			  executor = "docker"
			  [runners.docker]
			    host = "$docker"
			    image = "$LINUX_IMAGE"
			    pull_policy = "if-not-present"
			    privileged = false
			    cpus = "$LINUX_CPUS"
			    volumes = ["/cache"]
		END
	fi
else
	echo "Skipped $LINUX_RUNNER: there is no Docker"
fi

grep -q '^\[\[runners\]\]' "$new" || fail 'No runner has a token, so there is nothing to configure.'
"$RUNNER" verify --config "$new"
mv "$new" "$CONFIG"
echo 'Done. Next: service.sh start.'
