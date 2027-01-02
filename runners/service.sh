#!/bin/sh
# Turns the runners on and off.
#
# service.sh start     now and after every login; also after a change of the configuration
# service.sh stop      now and after every login; running jobs are interrupted
# service.sh status    the service, the runners and the jobs that have a virtual machine now
# service.sh log       what GitLab Runner writes, until Ctrl+C
set -eu

. "$(dirname "$0")/settings.sh"

agent=$HOME/Library/LaunchAgents/$SERVICE.plist
domain=gui/$(id -u)

stop() {
	rm -f "$agent"
	if launchctl bootout "$domain/$SERVICE" 2> /dev/null; then
		# `bootout` returns before the program ends.
		while launchctl print "$domain/$SERVICE" > /dev/null 2>&1; do sleep 1; done
	fi
	# Copies of machines that no job cleans up any more, for example after the Mac was turned off.
	for copy in $(tart list --source local --quiet | grep "^$JOB_PREFIX" || true); do
		tart stop "$copy" --timeout 5 2> /dev/null || true
		tart delete "$copy"
	done
}

case ${1:-} in
	start)
		[ -s "$CONFIG" ] || fail 'Run configure.sh first.'
		stop
		mkdir -p "$(dirname "$agent")"
		# `caffeinate -s` keeps the Mac awake only while it is plugged in.
		cat > "$agent" <<-END
			<?xml version="1.0" encoding="UTF-8"?>
			<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
			<plist version="1.0">
			<dict>
				<key>Label</key><string>$SERVICE</string>
				<key>ProgramArguments</key>
				<array>
					<string>/bin/sh</string>
					<string>-c</string>
					<string>caffeinate -s -w \$\$ &amp; exec "\$0" run --config "\$1" --working-directory "\$2"</string>
					<string>$RUNNER</string>
					<string>$CONFIG</string>
					<string>$RUNNER_HOME</string>
				</array>
				<key>EnvironmentVariables</key>
				<dict>
					<key>TART_HOME</key><string>$TART_HOME</string>
				</dict>
				<key>RunAtLoad</key><true/>
				<key>KeepAlive</key><true/>
				<key>ExitTimeOut</key><integer>60</integer>
				<key>StandardOutPath</key><string>$LOG</string>
				<key>StandardErrorPath</key><string>$LOG</string>
			</dict>
			</plist>
		END
		launchctl bootstrap "$domain" "$agent"
		echo 'The runners are on.'
		;;
	stop)
		stop
		echo 'The runners are off.'
		;;
	status)
		if launchctl print "$domain/$SERVICE" 2> /dev/null | grep -E '^	(state|pid) ='; then
			"$RUNNER" verify --config "$CONFIG"
		else
			echo 'The runners are off.'
		fi
		tart list --source local
		;;
	log) tail -n 50 -F "$LOG" ;;
	*) fail 'Use: service.sh start, stop, status or log' ;;
esac
