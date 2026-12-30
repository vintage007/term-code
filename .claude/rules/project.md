# Projekt term-code

Edytor kodu działający w całości w terminalu, w wyglądzie i obsłudze możliwie najbliższy VS Code. Powstaje na kodzie Code - OSS (`microsoft/vscode`, licencja MIT). Główne zastosowanie: bastion hosty bez GUI i bez przeglądarki. Autor i właściciel praw: Robert Wasilewski.

## Decyzje
- **Klient i serwer.** Klient to TUI. Serwer obsługuje pliki, terminal, wyszukiwanie, Git i rozszerzenia; bazuje na serwerze z VS Code (`src/vs/server/node`), bez klienta webowego.
- **Kod VS Code** jest submodułem przypiętym do tagu wydania, z małymi łatkami. Nie forkujemy całego repo. Szczegóły: `upstream.md`.
- **Język:** TypeScript na Node, bo tylko tak można użyć modułów VS Code bez przepisywania.
- **Rysowanie:** własna siatka komórek, bez biblioteki TUI. W prototypach Ink i terminal-kit gubiły klawisze przy długich seriach i psuły układ przy złożonych emoji.
- **Rozszerzenia (etap 2):** Open VSX i pliki `.vsix`. Galerię da się wyłączyć w konfiguracji. Webview nie są obsługiwane.
- **Dystrybucja:** samodzielna paczka i kontener Docker (`devops.md`).
- **Hosting:** publiczne repozytorium na GitHubie (`vintage007/term-code`), pull requesty (PR). Repo na GitLabie to archiwum sprzed przeniesienia.

## Platformy
- Linux x64 i arm64: systemy oparte na Debianie i Fedorze, glibc 2.28 lub nowszy. To minimum serwera VS Code i Node 24.
- macOS arm64 (Apple Silicon, od M1), od wersji 13.5, jak Node 24.
- Poza zakresem: Windows, macOS na procesorach Intel, Alpine i inne systemy z musl.

## Etapy
Buduj tylko bieżący etap, ale nie zamykaj drogi następnym.

1. **Pierwsza wersja, tylko lokalnie:** edytor z kartami, drzewo plików, paleta poleceń, wyszukiwanie, terminal i Git. Jedno polecenie uruchamia klienta i serwer na tej samej maszynie, połączone gniazdem Unix.
2. **Rozszerzenia i debugger.**
3. **Tryb zdalny:** klient łączy się przez SSH z serwerem na innym hoście. Wejdzie do wersji finalnej, a tryb lokalny zostaje. Dlatego klient od początku rozmawia z serwerem wyłącznie przez protokół.

## Pierwsza wersja bez hosta rozszerzeń
W VS Code część funkcji to wbudowane rozszerzenia, więc w etapie 1:
- **Git:** użyj warstwy poleceń z `extensions/git/src/git.ts`, z małym zamiennikiem modułu `vscode`. Pozostałe pliki tego rozszerzenia mocno zależą od API rozszerzeń; widok i polecenia piszemy sami.
- **Kolorowanie i motywy:** gramatyki TextMate i motywy wbudowanych rozszerzeń to dane. Wczytuj je bez uruchamiania kodu rozszerzeń.
- **Podpowiedzi językowe, diagnostyka i formatowanie** czekają na etap 2. Nie buduj dla nich osobnego mechanizmu.

## Nie zgaduj
Jeśli czegoś nie wiesz, sprawdź to w kodzie lub dokumentacji. Jeśli nie da się sprawdzić albo to decyzja użytkownika, zapytaj. Założenia oznaczaj jako założenia.
