# Ustawienia

Nazwy i wartości są takie same jak w VS Code. Program nie czyta ustawień zainstalowanego VS Code, ale możesz skopiować z niego własny plik: nieznane wpisy program pomija.

## Jak zmienić ustawienie

1. Naciśnij `F1`, wpisz `user settings` i naciśnij `Enter`. Otworzy się plik `settings.json`. To samo robi `Ctrl+,`, o ile Twój terminal przekazuje ten skrót.
2. Między nawiasami `{` i `}` wpisz ustawienie, na przykład:

   ```json
   {
     "editor.tabSize": 2,
     "files.autoSave": "afterDelay"
   }
   ```

   Kolejne wpisy oddziela przecinek. Komentarze zaczynają się od `//`.
3. Zapisz plik: `Ctrl+S`. Zmiana działa od razu, także w otwartych plikach.

Żeby wrócić do wartości domyślnej, usuń wpis.

**Gdy w pliku jest błąd**, program powie, którego ustawienia dotyczy i jakie wartości są dozwolone. Pozostałe ustawienia działają.

Bez otwierania pliku zmienisz:

| Co | Jak |
|---|---|
| motyw kolorów | `Ctrl+K Ctrl+T` albo `F1` i „Color Theme”; strzałki pokazują motyw od razu, `Enter` wybiera, `Escape` przywraca poprzedni |
| automatyczny zapis | menu File, „Auto Save” |
| klawisz do dodawania kursora myszą, zaznaczanie kolumnami | menu Selection |
| pytanie przed synchronizacją Gita, pytanie po przeciągnięciu pliku | przycisk „Don't Show Again” lub „Don't Ask Again” w pytaniu |

Program dopisuje wtedy zmianę do pliku, a Twoje komentarze zostawia.

## Ustawienia dla jednego języka

```json
{
  "editor.tabSize": 4,
  "[yaml]": { "editor.tabSize": 2 },
  "[markdown]": { "editor.wordWrap": "off" }
}
```

Część języków ma własne wartości od początku, tak jak w VS Code: YAML ma wcięcie 2 spacje, Go i Makefile tabulatory, a w Markdown długie wiersze się zawijają.

## Ustawienia projektu

Plik `.vscode/settings.json` w otwartym katalogu dotyczy tylko tego projektu i ma pierwszeństwo przed Twoim. Otwiera go `F1` i „Open Workspace Settings (JSON)”; jeśli go nie ma, powstanie.

Projekt może pochodzić od kogoś obcego, dlatego jego plik ma ograniczenia:

- **nie wyłączy pytań o zgodę**: `git.confirmSync` i `explorer.confirmDragAndDrop` działają tylko w Twoim pliku;
- wzorzec plików może mieć najwyżej 3 gwiazdki w jednej części ścieżki, bo przy większej liczbie program mógłby się zatrzymać na długo.

## Lista ustawień

### Edycja

Wszystkie można ustawić osobno dla języka.

| Ustawienie | Domyślnie | Działanie |
|---|---|---|
| `editor.tabSize` | `4` | szerokość wcięcia |
| `editor.insertSpaces` | `true` | `Tab` wstawia spacje, a przy `false` tabulator |
| `editor.detectIndentation` | `true` | wcięcia już użyte w pliku mają pierwszeństwo przed dwoma ustawieniami wyżej |
| `editor.wordWrap` | `"off"` | zawijanie długich wierszy: `"on"` do szerokości okna, `"wordWrapColumn"` do podanej liczby znaków |
| `editor.wordWrapColumn` | `80` | liczba znaków dla `"wordWrapColumn"` |
| `editor.lineNumbers` | `"on"` | numery wierszy: `"off"`, `"relative"` (odległość od kursora) albo `"interval"` (co dziesiąty) |
| `editor.autoClosingBrackets`, `editor.autoClosingQuotes` | `"languageDefined"` | samo dopisywanie zamykającego nawiasu i cudzysłowu; `"never"` wyłącza |
| `editor.autoSurround` | `"languageDefined"` | nawias wpisany na zaznaczonym tekście go otacza; `"never"` wyłącza |
| `editor.bracketPairColorization.enabled` | `true` | różne kolory par nawiasów |
| `editor.comments.insertSpace` | `true` | spacja po znaku komentarza |
| `editor.cursorSurroundingLines` | `0` | tyle wierszy zostaje widocznych nad i pod kursorem |
| `editor.scrollBeyondLastLine` | `true` | przewijanie poza ostatni wiersz |
| `editor.multiCursorModifier` | `"alt"` | klawisz, z którym kliknięcie dodaje kursor; `"ctrlCmd"` to `Ctrl` |
| `editor.columnSelection` | `false` | zaznaczanie kolumnami |

Inne ustawienia `editor.*` zwykle działają, jeśli dotyczą samej edycji, ale nie sprawdzaliśmy każdego. Te, które opisują wygląd okna graficznego, np. czcionkę lub minimapę, nic nie zmieniają: czcionkę wybierasz w swoim terminalu.

### Pliki

| Ustawienie | Domyślnie | Działanie |
|---|---|---|
| `files.autoSave` | `"off"` | automatyczny zapis: `"afterDelay"` po chwili bez pisania, `"onFocusChange"` po wyjściu z pliku, `"onWindowChange"` po przejściu do innego okna |
| `files.autoSaveDelay` | `1000` | ta chwila, w milisekundach |
| `files.trimTrailingWhitespace` | `false` | zapis usuwa spacje z końca wierszy |
| `files.insertFinalNewline` | `false` | zapis dodaje brakujący koniec ostatniego wiersza |
| `files.trimFinalNewlines` | `false` | zapis usuwa puste wiersze z końca pliku |
| `files.eol` | `"auto"` | koniec wiersza w nowych plikach: `"\n"` albo `"\r\n"` |
| `files.exclude` | `.git` i podobne | pliki, których nie pokazują eksplorator ani wyszukiwanie |
| `files.associations` | brak | język dla nazwy pliku, np. `{ "*.conf": "ini" }` |

O automatycznym zapisie:

- **Plik bez nazwy** nie zapisuje się sam, bo program nie wie gdzie.
- **Gdy ktoś zmienił plik na dysku**, program niczego nie nadpisze i powie o tym. Zapisz plik przez `Ctrl+S`, żeby wybrać wersję.
- **Przy wyjściu z programu** takie pliki zapisują się bez pytania.
- `"onFocusChange"` i `"onWindowChange"` rozpoznają przejście do innego okna tylko w terminalach, które o tym mówią, np. w iTerm2. W tmux dopisz do `~/.tmux.conf`: `set -g focus-events on`.

### Wzorce plików

`files.exclude` i `search.exclude` uzupełniają listę domyślną:

```json
{
  "files.exclude": {
    "**/*.log": true,
    "**/build": true,
    "**/*.js": { "when": "$(basename).ts" },
    "!build/raport.txt": true,
    "**/.git": false
  }
}
```

`**/` oznacza „w dowolnym katalogu”. Kolejno: ukryj pliki `.log`, ukryj katalogi `build`, ukryj plik `.js`, gdy obok leży `.ts` o tej samej nazwie, ale pokaż `build/raport.txt`, i nie ukrywaj `.git`.

### Szukanie

| Ustawienie | Domyślnie | Działanie |
|---|---|---|
| `search.exclude` | `node_modules` i podobne | co jeszcze pomijają szukanie w projekcie i lista plików (`Ctrl+P`) |
| `search.useIgnoreFiles` | `true` | pomijaj pliki z `.gitignore` |
| `search.useGlobalIgnoreFiles`, `search.useParentIgnoreFiles` | `false` | uwzględniaj też `.gitignore` całego konta i katalogów nadrzędnych |
| `search.followSymlinks` | `true` | szukaj także za dowiązaniami |
| `search.smartCase` | `false` | wielka litera w szukanym tekście włącza rozróżnianie wielkości liter |

### Wygląd, terminal i pytania

| Ustawienie | Domyślnie | Działanie |
|---|---|---|
| `workbench.colorTheme` | `"Dark 2026"` | motyw kolorów; najłatwiej wybrać go z listy (`Ctrl+K Ctrl+T`) |
| `terminal.integrated.scrollback` | `1000` | tyle przewiniętych wierszy pamięta terminal, najwyżej 50000 |
| `git.confirmSync` | `true` | pytanie przed pobraniem i wysłaniem commitów naraz; tylko w Twoim pliku |
| `explorer.confirmDragAndDrop` | `true` | pytanie po przeciągnięciu pliku; tylko w Twoim pliku |

Motywy: `Dark 2026`, `Dark Modern`, `Dark+`, `Visual Studio Dark`, `Light 2026`, `Light Modern`, `Light+`, `Visual Studio Light`, `Default High Contrast`, `Default High Contrast Light`.

## Gdzie są pliki

| Plik | Dotyczy |
|---|---|
| `~/.term-code/User/settings.json` | wszystkich projektów; czytasz go tylko Ty |
| `.vscode/settings.json` w katalogu projektu | tego projektu |

Skróty klawiszowe są w osobnym pliku: [Własne skróty](keymap.md#własne-skróty).
