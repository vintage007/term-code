#!/bin/sh
# SSH starsze niż 8.4, np. w RHEL 8, pyta o hasło przez osobny program tylko wtedy, gdy wierzy, że system ma okna.
# Ustawienie dotyczy samego SSH: skrypty z repozytorium rozpoznają po tej zmiennej, czy mogą uruchomić przeglądarkę.
DISPLAY="${DISPLAY:-:}" exec ssh "$@"
