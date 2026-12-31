#!/bin/sh
# SSH older than 8.4, e.g. in RHEL 8, asks for a password through a separate program only when it believes that the system has windows.
# The setting concerns SSH alone: scripts from the repository tell by this variable whether they can start a browser.
DISPLAY="${DISPLAY:-:}" exec ssh "$@"
