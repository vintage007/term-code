#!/bin/sh
# Git and SSH accept only a single program without arguments, so this one runs the right one, in the same Node as the server.
exec "$TERM_CODE_ASKPASS_NODE" "$TERM_CODE_ASKPASS_MAIN" "$1"
