# Różnice względem VS Code

Świadome odstępstwa i ich powody.

## Skróty

Na każdym systemie obowiązują skróty z Linuksa, bo terminal nie przekazuje klawisza `Cmd`.

| Skrót | VS Code | term-code | Powód |
|---|---|---|---|
| `Ctrl+Shift+[`, `Ctrl+Shift+]` | zwinięcie i rozwinięcie kodu | strona w górę, strona w dół | klawiatura Apple nie ma osobnych PageUp i PageDown |
| `Ctrl+]`, `Ctrl+[` | zwiększenie i zmniejszenie wcięcia wiersza | następna i poprzednia karta | `Ctrl+PageDown` i `Ctrl+PageUp` wymagają brakujących klawiszy; wcięcie zmieniają `Tab` i `Shift+Tab` |
| `Ctrl+P` na otwartej liście plików | wybiera, a puszczenie `Ctrl` otwiera | wybiera następny, a otwiera `Enter` | terminal nie przekazuje puszczenia klawisza |

`Ctrl+Shift+P` i `Shift+Enter` w oknie szukania docierają tylko z terminali z rozszerzonymi klawiszami (niżej). Zawsze działają `F1` i `Shift+F3`.

Skróty opcji szukania (`Alt+C`, `Alt+W`, `Alt+R`, `Alt+L`) na Macu często wpisują znak, np. „ć”, bo tak działa `Option`. Opcje włącza wtedy `Tab` i spacja. Tak samo dostępna jest zamiana wszystkich trafień (`All`), bo wiele terminali nie odróżnia `Ctrl+Alt+Enter` od `Alt+Enter`.

### Kiedy działa `Ctrl+Shift+[`

Klasyczny terminal wysyła `Ctrl+[` i `Ctrl+Shift+[` tak samo jak `Escape`, a `Ctrl+Shift+]` tak samo jak `Ctrl+]`. Program włącza rozszerzone klawisze tam, gdzie terminal je zna, np. w iTerm2, kitty, Ghostty, WezTerm i foot.

- **Terminal.app** w macOS ich nie ma. Zostają `Fn+↑` i `Fn+↓`, czyli PageUp i PageDown, a z `Ctrl` poprzednia i następna karta.
- **tmux** przekazuje je po dopisaniu do `~/.tmux.conf`:

  ```
  set -s extended-keys on
  set -as terminal-features 'xterm*:extkeys'
  ```

## Zachowanie

| Obszar | term-code | Powód |
|---|---|---|
| Uruchomienie bez ścieżki | otwiera bieżący katalog | w terminalu katalog roboczy jest już wybrany |
| Schowek | `Ctrl+V` wkleja tekst skopiowany w programie; tekst z komputera wkleja skrót terminala | program nie odczytuje schowka użytkownika |
| Okno szukania | zajmuje wiersz nad treścią, zamiast ją przykrywać | w wąskim terminalu zasłaniałoby trafienia |
| Pole szukania | jeden wiersz, bez historii pod strzałkami | jeszcze niezrobione; nowy wiersz znajdzie `\n` w wyrażeniu regularnym |
| Szybkie otwieranie | tylko pliki, bez symboli (`@`, `#`) i samego `:` | symbole wymagają rozszerzeń językowych, czyli kolejnego etapu |
| Bardzo duże katalogi | szybkie otwieranie przeszukuje do 300 tys. plików i mówi, gdy lista jest niepełna; pełna ścieżka działa zawsze | lista jest w pamięci serwera, a katalogiem może być nawet `/` |
| Historia poleceń i opcje szukania | pamiętane do końca programu | jeszcze niezrobione |
| Kodowanie plików | tylko UTF-8; innych plików nie otwiera | zapis zmieniłby ich treść |
| Ustawienia użytkownika | jeszcze nieobsługiwane | kolejny etap |
