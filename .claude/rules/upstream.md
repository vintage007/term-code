# Kod VS Code i licencje

## Submoduł i łatki
- Źródła są w `lib/vscode`, przypięte do tagu stabilnego wydania, nigdy do `main`.
- Nie edytuj plików w `lib/vscode` bezpośrednio. Konieczna zmiana to osobna, mała łatka w `patches/` z opisem: co zmienia, dlaczego i kiedy można ją usunąć.
- Kolejność wyboru: użycie modułu bez zmian, potem konfiguracja (opis produktu w `build.mjs`), potem własna implementacja interfejsu z VS Code, potem podmiana modułu, a łatka na końcu.
- Podmiana modułu to wpis w `overrides` w `build.mjs`: cały plik VS Code zastępuje nasz, bez zmiany submodułu. Plik ma opisywać, co zastępuje i dlaczego. Build przerywa się, gdy VS Code usunie podmieniany moduł.
- Aktualizacja to osobny MR z gałęzi `upstream/<tag>`: nowy tag, nałożenie łatek, pełne testy, przegląd zmian w używanych modułach i licencjach.

## Czego używać
- Bierz tylko moduły potrzebne działającej funkcji. Zanim napiszesz własną logikę edytora, skrótów, motywów, ustawień, wyszukiwania lub protokołu, poszukaj jej w `lib/vscode/src/vs`.
- Używaj warstw `common` i `node`. Model widoku edytora (`vs/editor/common/viewModel`) nie zależy od przeglądarki.
- Warstwy `browser` i `electron-*` oraz `vs/sessions` są domyślnie zakazane. Wyjątek wymaga sprawdzenia, że moduł z całym drzewem importów działa bez DOM. Dziś są to polecenia edytora i reakcja na mysz (`src/upstream/commands.ts`), klucze kontekstu i kolorowanie TextMate.
- Moduły VS Code nie są stabilnym API. Importuj je przez cienkie adaptery w `src/upstream/`, żeby zmiana w nowym wydaniu dotykała jednego miejsca.
- Klient i serwer pochodzą z tego samego buildu. Serwer VS Code odrzuca klienta z innym commitem; nie obchodź tego.
- Nie dołączaj funkcji Copilot, agentów, telemetrii ani eksperymentów Microsoftu.

## Licencja MIT
- Projekt jest na licencji MIT, © Robert Wasilewski (`LICENSE`). Kod Microsoftu pozostaje pod ich notą: zachowuj nagłówki copyright Microsoftu w plikach skopiowanych lub zmienionych.
- Każda paczka i każdy obraz zawiera: `LICENSE` projektu, `LICENSE.txt` i `ThirdPartyNotices.txt` z VS Code oraz licencje pozostałych zależności.
- MIT obejmuje repozytorium VS Code, a nie wszystko wokół niego. Licencję każdego wbudowanego rozszerzenia i binarium sprawdź osobno.

## Znaki towarowe i Marketplace
- Nazwy „Visual Studio Code” i „VS Code” ani ich logo nie mogą być częścią nazwy, ikony lub domeny produktu. Opis faktu, np. „oparty na Code - OSS”, nie może sugerować poparcia Microsoftu.
- Nie używaj Visual Studio Marketplace ani rozszerzeń stamtąd: regulamin dopuszcza je tylko w produktach Microsoftu. Dotyczy to też pobranych z niego plików `.vsix`.
- Nie używaj gotowych binariów VS Code Server od Microsoftu. Serwer budujemy ze źródeł.
