# Różnice względem VS Code

Świadome odstępstwa i ich powody.

## Skróty

Na każdym systemie obowiązują skróty z Linuksa, bo terminal nie przekazuje klawisza `Cmd`.

| Skrót | VS Code | term-code | Powód |
|---|---|---|---|
| `Ctrl+Shift+[`, `Ctrl+Shift+]` | zwinięcie i rozwinięcie kodu | strona w górę, strona w dół | klawiatura Apple nie ma osobnych PageUp i PageDown |
| `Ctrl+]` | wcięcie wiersza | następna karta | `Ctrl+PageDown` wymaga brakującego klawisza; wcięcie zaznaczenia działa pod `Tab` |

### Kiedy działa `Ctrl+Shift+[`

Klasyczny terminal wysyła `Ctrl+Shift+[` tak samo jak `Escape`, a `Ctrl+Shift+]` tak samo jak `Ctrl+]`. Program włącza rozszerzone klawisze tam, gdzie terminal je zna, np. w iTerm2, kitty, Ghostty, WezTerm i foot.

- **Terminal.app** w macOS ich nie ma. Zostają `Fn+↑` i `Fn+↓`, czyli PageUp i PageDown.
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
| Kodowanie plików | tylko UTF-8; innych plików nie otwiera | zapis zmieniłby ich treść |
| Ustawienia użytkownika | jeszcze nieobsługiwane | kolejny etap |
