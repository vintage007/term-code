# DevOps

Zasady dotyczą plików, które powstają lub są zmieniane. Nie dodawaj CI, kontenerów ani infrastruktury bez prośby użytkownika.

## Automatyzacja
- `Makefile` jest jedynym źródłem poleceń. CI wywołuje te same cele `make`, zamiast powielać komendy. Podstawowe cele: `check`, `lint`, `test`, `build`, `audit`, `upstream` (submoduł i łatki).
- Buildy są powtarzalne: przypięte wersje narzędzi, plik blokady, przypięty submoduł.
- Wersja aplikacji ma jedno źródło, a wydania mają tagi SemVer: `vX.Y.Z`, próbne od `vX.Y.Z-rc1` do `vX.Y.Z-rc99`. Dopisek `rc` pochodzi z tagu i jest w nazwach paczek, obrazu i w `--version`. `--version` pokazuje też wersję VS Code, na której powstał build.

## Paczka samodzielna
- Jedno archiwum na platformę, z własnym Node i modułami natywnymi. Działa po rozpakowaniu: bez instalacji Node, bez roota i bez internetu.
- Platformy według `project.md`: Linux x64, Linux arm64 i macOS arm64.
- Moduły natywne dla Linuksa buduj względem glibc 2.28 i sprawdzaj to w CI, bo build na nowszym systemie nie ruszy na starszym.
- Zawiera tylko to, czego używa program. Pilnuj rozmiaru i czasu startu.
- Test końcowy uruchamia gotowe archiwum w czystym systemie, nie kod z repo: najstarszy i najnowszy wspierany Debian, Fedora i macOS. GitHub daje macOS 15 i nowszy, więc wersji od 13.5 do 14 CI nie sprawdza.

## Kontener
- Powstaje z tego samego archiwum co paczka samodzielna.
- Jeden obraz wieloarchitekturowy: `linux/amd64` i `linux/arm64`. Baza z glibc, nie Alpine.
- Multi-stage, minimalny obraz końcowy, użytkownik inny niż root, `.dockerignore`. Obrazy bazowe z konkretną wersją i digestem, nigdy `latest`.
- Działa przez `docker run -it` z podmontowanym katalogiem, bez sieci, bez `--privileged` i z systemem plików tylko do odczytu poza katalogiem danych. Pliki zapisane w podmontowanym katalogu zachowują właściciela użytkownika.
- Poprawnie obsługuje sygnały i zmianę rozmiaru terminala.

## CI/CD (GitHub Actions)
- Minimum dla każdego PR: format, typy, lint, testy, build, `make audit` i skan sekretów. Błąd któregokolwiek blokuje scalenie. Wyjątek: zmiany w samej dokumentacji (`docs/`, `.claude/`, pliki `.md`) uruchamiają tylko skan sekretów. Ochrona `main` ma wymagać jednego wyniku, `checks-passed`: pominięte zadania z macierzą nie zgłaszają swoich nazw i blokowałyby scalenie.
- Paczki i obraz powstają tylko po utworzeniu tagu wydania, także próbnego. Etapy idą po kolei: kontrole, paczki, obraz, wydanie. Obraz powstaje z paczek, które przeszły testy.
- Bez Docker-in-Docker: każde zadanie ma własną maszynę wirtualną z Dockerem, więc obraz i testy używają tych samych poleceń `make` co lokalnie. Zadania nie działają w kontenerach.
- Testy działają na Linuksie x64 i arm64 oraz na macOS arm64.
- Akcje przypinaj do pełnego SHA z numerem wersji w komentarzu, obrazy do digestu, a maszyny do konkretnej wersji systemu, nigdy `latest`. Każde zadanie ma `timeout-minutes`.
- Repo jest publiczne, więc PR może przyjść od kogoś obcego. `permissions` to domyślnie `contents: read`; prawo zapisu mają tylko zadania wydania. Nie używaj `pull_request_target` i nie wstawiaj `${{ github.* }}` wprost do skryptów.
- Submoduł pobieraj płytko (`make setup`), bo historia VS Code jest bardzo duża.
- Artefakty buduj raz i publikuj te same, które przeszły testy; do wydań dołączaj sumy kontrolne.

## Konfiguracja
- Konfiguracja przez `settings.json`, flagi i zmienne środowiskowe, z bezpiecznymi wartościami domyślnymi.
- Sekrety nigdy nie trafiają do repo, obrazów ani logów. Dostępy według zasady najmniejszych uprawnień.

## Git
- Zmiany wchodzą na `main` wyłącznie przez pull request (PR). Nie commituj ani nie wypychaj bezpośrednio na `main`.
- Każda nowa funkcjonalność ma własną gałąź `feature/<nazwa>` i własny PR. Pozostałe zmiany: `fix/<nazwa>`, `ci/<nazwa>`, `docs/<nazwa>`, `upstream/<tag>`. Gałąź zaczynaj od aktualnego `main`.
- PR scala się z zielonym wynikiem `checks-passed`.
- Conventional Commits (`feat:`, `fix:`, `chore:`…), jedna logiczna zmiana na commit.
