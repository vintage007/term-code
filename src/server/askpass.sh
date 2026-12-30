#!/bin/sh
# Git i SSH przyjmują tylko jeden program bez argumentów, więc ten uruchamia właściwy, w tym samym Node co serwer.
exec "$TERM_CODE_ASKPASS_NODE" "$TERM_CODE_ASKPASS_MAIN" "$1"
