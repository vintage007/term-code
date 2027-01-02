#!/bin/sh
# Lists what work on this project has left on this computer: how big it is, how old, and what speaks for keeping it. It only reads.
# Usage: survey.sh            everything, in groups
#        survey.sh temporary  only the paths of the temporary folders of tests and of the program that nothing uses, one in a line
set -eu

cd "$(dirname "$0")"
# The main folder also when the script runs in a worktree, because logs/ and .tools/ are only there.
cd "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
# Images of the program and of the tester. Our own images for experiments have names that begin with `tc-`.
OUR_IMAGES='(^|/)term-code(-soak)?:|^tc-'
processes=$(ps -axo pid=,ppid=,etime=,args=)

title() {
	printf '\n== %s\n' "$1"
}
row() { # <path> [note]
	printf '%8s  %s  %s%s\n' "$(du -sh "$1" 2> /dev/null | cut -f1 | tr -d ' ')" "$(date -r "$1" +%F)" "$1" "${2:+  [$2]}"
}
count() { # Counts the lines on the input.
	wc -l | tr -d ' '
}

# Is the folder in the arguments of a running process? Only the end of its path is compared, because on macOS the same folder is in /var
# and in /private/var.
is_used() { # <the end of the path>
	case $processes in *"$1"*) ;; *) return 1 ;; esac
}

named_like_temporary() {
	for place in "${TMPDIR:-/tmp}" /tmp /dev/shm; do
		[ ! -d "$place" ] || (cd "$place" && pwd -P)
	done | sort -u | while read -r place; do
		find "$place" -maxdepth 1 -type d -user "$(id -u)" \( -name 'tc-*' -o -name 'tc moje programy-*' -o -name 'term-code-*' \) 2> /dev/null
	done
}
# The name alone is not enough: folders made for the user to try something had such names too. `mkdtemp` and our tests end a name with
# 6 random characters or with a number, and the folder of a running program contains only its sockets and the token.
is_temporary() {
	echo "$1" | grep -qE -e '-([A-Za-z0-9]{6}|[0-9]+)$' || return 1
	case $(basename "$1") in
		term-code-*) [ -z "$(find "$1" -mindepth 1 ! -type s ! -name token | head -n 1)" ] ;;
	esac
}
temporary_folders() {
	named_like_temporary | while read -r folder; do
		if is_temporary "$folder" && ! is_used "$(basename "$folder")"; then
			echo "$folder"
		fi
	done
}

if [ "${1:-}" = temporary ]; then
	temporary_folders
	exit
fi

title 'Running now (leave what they use)'
echo "$processes" | grep -E '^ *[0-9]+ +[0-9]+ +[0-9:-]+ +[^ ]*node .*(/cli\.mjs|/server\.mjs --socket-path|out/test/)' | while read -r pid parent time command; do
	# A server always has the program as its parent, so this one was left by a test or a session that ended.
	note=
	case $parent:$command in 1:*server.mjs*) note='  [its program is gone]' ;; esac
	echo "process $pid, running for $time: $(echo "$command" | cut -c 1-120)$note"
done

if docker info > /dev/null 2>&1; then
	released=$(git tag --list 'v*' --sort=-v:refname | grep -v -m 1 -e '-rc' | sed 's/^v//')
	title 'Docker: containers and volumes of this project'
	docker ps --all --format '{{.Names}}  {{.Image}}  {{.Status}}' | grep -E '^(term-code|tc-)|  ([^ ]*/)?(term-code|tc-)' || echo 'no containers'
	docker volume ls --format '{{.Name}}' | grep -E '^(term-code|tc-)' | while read -r volume; do
		case $volume in
			term-code) echo "$volume  [keep: settings and unsaved files of the program from the image]" ;;
			*) echo "$volume" ;;
		esac
	done
	# An image can create such a volume by itself, and it stays when the container is removed without `--volumes`.
	docker system df --verbose --format '{{range .Volumes}}{{.Name}} {{.Size}}{{println}}{{end}}' | while read -r volume size; do
		if [ -n "$(docker volume ls --quiet --filter label=com.docker.volume.anonymous --filter "name=$volume")" ]; then
			printf '%8s  %s  %s  [no name: look inside]\n' "$size" "$(docker volume inspect --format '{{.CreatedAt}}' "$volume" | cut -c 1-10)" "$volume"
		fi
	done
	title 'Docker: images of this project (the sizes overlap, because images share layers)'
	docker image ls --format '{{.Repository}}:{{.Tag}} {{.Size}} {{.CreatedAt}}' | grep -E "$OUR_IMAGES" | while read -r image size day _; do
		note=
		case $image in ghcr.io/*:"$released") note='  [keep: the released version]' ;; esac
		[ -z "$(docker ps --all --quiet --filter "ancestor=$image")" ] || note="$note  [a container uses it]"
		printf '%8s  %s  %s%s\n' "$size" "$day" "$image" "$note"
	done
	title 'Docker: other images'
	docker image ls --format '{{.Repository}}:{{.Tag}} {{.Size}} {{.ID}}' | grep -vE "$OUR_IMAGES" | while read -r image size id; do
		if git grep -qF "$id" -- . ':!docs'; then
			note='keep: a script of this repository uses it'
		else
			note='not from this repository, ask'
		fi
		printf '%8s  %s  [%s]\n' "$size" "$image" "$note"
	done
	title 'Docker: whole disk, shared by all projects'
	docker system df
else
	title 'Docker is not running: containers and images were not checked'
fi

title 'Results of soak tests in logs/'
for folder in logs/*/; do
	[ -d "$folder" ] || continue
	folder=${folder%/}
	day=$(basename "$folder" | cut -c 1-10)
	note=$(sed -n 3p "$folder/report.md" 2> /dev/null | cut -d, -f 1-3 || true)
	note=${note:-no report.md}
	[ ! -f "docs/soak-tests/$day.md" ] || note="$note; a run of this day is in docs/soak-tests/$day.md"
	row "$folder" "$note"
done

title 'Worktrees'
git worktree list --porcelain | sed -n 's/^worktree //p' | tail -n +2 | while read -r folder; do
	if [ -d "$folder" ]; then
		changed=$(git -C "$folder" --no-optional-locks status --porcelain | count)
		unpushed=$(git -C "$folder" log --oneline HEAD --not --remotes | count)
		row "$folder" "$(git -C "$folder" branch --show-current): $changed files not committed, $unpushed commits not pushed"
	else
		echo "$folder  [the folder is gone: git worktree prune]"
	fi
done

title 'Folder of the project'
[ ! -d .tools/grype ] || row .tools/grype 'database of the image scanner; make audit-image downloads it again'
for folder in .tools/audit-*; do
	[ ! -d "$folder" ] || row "$folder" 'an interrupted make audit-image'
done
[ ! -d dist ] || row dist 'packages; make package builds them again'
git status --porcelain | sed -n 's/^?? \(.*\)/\1  [not in Git, so this is the only copy]/p'

title 'Temporary folders of tests and of the program that nothing uses (paths: survey.sh temporary)'
temporary_folders | while read -r folder; do
	du -sk "$folder" 2> /dev/null | awk -v name="$(basename "$folder" | sed 's/-[^-]*$//')" '{ print name, $1 }'
done | awk '{ folders[$1]++; size[$1] += $2 } END { for (name in folders) printf "%s-*: %d folders, %d KB\n", name, folders[name], size[name] }'
named_like_temporary | while read -r folder; do
	if is_used "$(basename "$folder")"; then
		row "$folder" 'a running process uses it'
	elif ! is_temporary "$folder"; then
		row "$folder" 'not made by a test: look inside and ask'
	fi
done

# Claude Code gives every session a folder with a number for a name. Which project it belongs to is only in the transcripts.
title 'Scratch folders of Claude Code sessions in this project'
transcripts=${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects
ours=$(pwd -P | sed 's/[^A-Za-z0-9]/-/g')
scratch="/claude-$(id -u)/s/[0-9]+/scratchpad"
if [ -d "$transcripts/$ours" ]; then
	others=$(find "$transcripts" -mindepth 1 -maxdepth 1 -type d ! -name "$ours" \
		-exec grep -rhoE --include='*.jsonl' "$scratch" {} + 2> /dev/null | sort -u)
	grep -rhoE --include='*.jsonl' "$scratch" "$transcripts/$ours" 2> /dev/null | sort -u | while read -r folder; do
		path=$(cd /tmp && pwd -P)$folder
		[ -d "$path" ] && [ -n "$(ls -A "$path")" ] || continue
		note=
		case $others in *"$folder"*) note='another project mentions it too, ask' ;; esac
		[ -z "$(find "$path" -mtime -1 2> /dev/null | head -n 1)" ] || note="${note:+$note; }changed in the last 24 hours"
		! is_used "$folder" || note="${note:+$note; }a running process uses it"
		row "$path" "$note"
	done | sort -h
fi
