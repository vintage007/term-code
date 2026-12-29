# Prototypy TUI

Trzy programy rysują ten sam ekran na tym samym modelu tekstu, kolorowaniu i motywie z VS Code 1.151.1. Różnią się tylko sposobem rysowania i odczytu klawiszy. To kod do porównania, nie początek aplikacji: czyta pliki bezpośrednio i nie ma podziału na klienta i serwer.

- `own`: własna siatka komórek, bez biblioteki
- `ink`: Ink 8 (React)
- `tk`: terminal-kit 3

OpenTUI odpadło, bo wymaga Node 26.4 lub nowszego, a VS Code 1.151.1 używa Node 24.22.3.

## Uruchomienie

```sh
make setup prototypes
make prototype V=own    # albo ink, tk
make prototypes-bench
```

**Wybrano `own`** (2026-12-29). Pozostałe warianty zostają tylko jako porównanie.

Klawisze: strzałki, `Ctrl+↑/↓` lub PageUp/PageDown strona, pisanie, `Ctrl+B` pasek boczny, `Ctrl+]` lub `Ctrl+PageDown` następna karta, `Ctrl+Q` wyjście. `Ctrl+↑/↓` i `Ctrl+]` działają tylko w `own`. Zmiany nie są zapisywane.

## Wyniki (2026-12-29, Mac arm64, 120×40, mediana)

| | own | ink | tk |
|---|---|---|---|
| Reakcja na klawisz przy pisaniu | 2,1 ms | 9,9 ms | 2,9 ms |
| Przewinięcie o wiersz | 2,3 ms, 6,9 KB | 11,1 ms, 15 KB | 3,6 ms, 8,2 KB |
| Pamięć | 180 MB | 305 MB | 179 MB |
| Klawisz rozcięty na dwie porcje | poprawnie | poprawnie | wpisuje resztę kodu do pliku |
| 500 klawiszy naraz (system dzieli je w środku kodu) | poprawnie | błąd w 4 z 4 prób | błąd w 4 z 4 prób |
| Emoji złożone, terminal bez ich łączenia | układ zachowany | ekran przesunięty | tekst przesunięty w wierszu |
| Emoji złożone w `tmux` | poprawnie | poprawnie | tekst przesunięty w wierszu |
| Jeden plik wynikowy | tak | tak | nie, wymaga `node_modules` |

Bez różnic: identyczny ekran w 80×24, 120×40 i 200×55, poprawna zmiana rozmiaru, przywrócony terminal po wyjściu, SIGTERM i SIGHUP.

Przez SSH (Debian 12 arm64, opóźnienie 25 ms, 2 Mbit/s) wszystkie reagują podobnie, w 34–59 ms: decyduje sieć. Po zerwaniu połączenia program się kończy, a sesja w `tmux` zostaje.

## Ograniczenia pomiaru

- Reakcja jest mierzona do chwili, gdy zmianę przetworzy emulator (`@xterm/headless`), a nie do wyświetlenia na monitorze.
- Nie sprawdzono Linuksa x64, Fedory ani prawdziwych aplikacji terminala innych niż emulator i `tmux` 3.3a.
- Test SSH uruchamia `bench-ssh.mjs` w obrazie z `ssh.Dockerfile`; nie ma jeszcze celu w `Makefile`.
- `tsc` nie zgłasza błędów w kodzie prototypów, ale zgłasza je w plikach VS Code, bo te wymagają własnej konfiguracji typów.
