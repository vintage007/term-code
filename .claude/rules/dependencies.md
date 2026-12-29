# Zależności i wersje

- Używaj najnowszych **stabilnych** wersji bibliotek i narzędzi. Bez alpha, beta, RC i nightly.
- **Wyjątek: to, co dzielimy z VS Code.** Node, TypeScript i wspólne biblioteki (np. `node-pty`, `@xterm/*`, `vscode-textmate`) mają wersję z przypiętego wydania VS Code, nawet jeśli jest to beta. Node według `lib/vscode/.nvmrc`. Nie podbijaj ich osobno.
- Nie podawaj wersji z pamięci. Sprawdź ją przed dodaniem, np. `npm view <pakiet> version time.modified license`, strona wydań projektu.
- „Najnowsza” nie znaczy „pływająca”: zapisuj dokładną wersję i zatwierdzaj plik blokady. W CI instaluj wyłącznie z pliku blokady.
- Nowa zależność musi mieć uzasadnienie. Najpierw to, co jest w VS Code, potem moduły wbudowane w Node, potem obecne zależności. Sprawdź utrzymanie, podatności i zgodność licencji z MIT.
- Skrypty instalacyjne pakietów są domyślnie wyłączone; zezwalaj tylko na potrzebne, np. moduły natywne.
- Moduł natywny musi działać na każdej wspieranej platformie i w kontenerze. Sprawdź to przed dodaniem.
- Aktualizacje rób w osobnych commitach, wersje główne pojedynczo i po lekturze changelogu. Potem pełne testy i `make audit`.
- Jeśli najnowszej wersji nie da się użyć, powiedz o tym i zapisz powód przy przypiętej wersji.
