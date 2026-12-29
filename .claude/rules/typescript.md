---
paths:
  - "src/**"
  - "test/**"
  - "**/*.ts"
  - "**/*.tsx"
  - "package.json"
  - "tsconfig*.json"
---

# TypeScript i architektura

## Architektura
- `src/cli` uruchamia całość, `src/client` to TUI, `src/server` to serwer, `src/shared` to typy i protokół, `src/upstream` to adaptery do VS Code.
- `src/client` i `src/server` nie importują się nawzajem. Wspólne rzeczy są w `src/shared`, które nie zależy od żadnego z nich.
- Klient nie sięga do plików, procesów ani Gita w obszarze roboczym przez `fs` lub `child_process`. Robi to serwer. Inaczej tryb zdalny nie zadziała.
- Różnice między Linuksem a macOS trzymaj w jednym module. Nie zakładaj `/proc` ani systemu plików rozróżniającego wielkość liter. Ścieżka gniazda Unix ma na macOS limit 103 bajtów.
- Zależności przekazuj przez konstruktor. Interfejsy usług bierz z VS Code, jeśli istnieją.

## Kod
- `strict`, moduły ESM, bez `any` i bez `@ts-ignore`. Dane z zewnątrz mają typ `unknown` do czasu walidacji.
- Zasoby (nasłuchy, procesy, gniazda, timery) zwalniaj przez `IDisposable` i `DisposableStore` z VS Code.
- Długie operacje przyjmują `CancellationToken` i mają timeout. `AbortSignal` tylko na styku z obcym API.
- Każdy `Promise` jest oczekiwany albo ma obsługę błędu. Kontekst błędu dodawaj przez `new Error("...", { cause })`.
- Nie blokuj pętli zdarzeń: bez synchronicznego I/O poza startem, a ciężkie obliczenia w wątku roboczym.

## Testy
- Testy tabelaryczne, pliki w katalogu tymczasowym, bez stałych opóźnień do synchronizacji i bez dostępu do internetu.
- Poprawka błędu zaczyna się od testu, który ten błąd odtwarza.
- Klienta testuj na sztucznym serwerze, a serwer przez protokół. Pełną ścieżkę sprawdza kilka testów end-to-end.

## Przed zakończeniem zadania
Uruchom i doprowadź do sukcesu: `make check` (format, typy, lint, testy), `make build` i `make audit`. Jeśli cel jeszcze nie istnieje, powiedz, czego nie sprawdzono.
