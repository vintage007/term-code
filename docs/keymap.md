# Skróty klawiszowe

Obowiązują skróty VS Code dla Linuksa, także na Macu, bo terminal nie przekazuje `Cmd`. Odstępstwa i ich powody opisuje [differences.md](differences.md).

- **Gwiazdka \*** oznacza skrót, który działa tylko w terminalu z rozszerzonymi klawiszami, np. iTerm2, kitty, Ghostty, WezTerm lub foot. W Terminal.app go nie ma, a w `tmux` trzeba [włączyć tę obsługę](differences.md#kiedy-działa-ctrlshift).
- Każde polecenie z nazwą znajdziesz też w palecie (`F1`). Paleta pokazuje jego skrót.

## Klawiatura Apple

| Klawisz w tabelach | Na klawiaturze Apple |
|---|---|
| `F1`, `F3`, `F6` | `Fn+F1`, `Fn+F3`, `Fn+F6` |
| `Home`, `End` | `Fn+←`, `Fn+→` |
| `PageUp`, `PageDown` | `Fn+↑`, `Fn+↓` albo `Ctrl+Shift+[`\*, `Ctrl+Shift+]`\* |
| `Delete` | `Fn+Backspace` |
| `Alt` | `Option` |

- **`Option` wpisuje znaki**, np. `Option+C` daje „ć”. Żeby działały skróty z `Alt`, ustaw w iTerm2: Settings → Profiles → Keys → Left Option key → `Esc+`. Polskie znaki wpiszesz wtedy prawym `Option`.
- **`Ctrl` ze strzałkami** domyślnie przechwytuje macOS (Mission Control). Wyłączysz to w Ustawieniach systemowych → Klawiatura → Skróty klawiszowe → Mission Control.

## Eksplorator i edytor

| Skrót | Działanie |
|---|---|
| `F6` | przejdź z edytora do eksploratora i z powrotem |
| `Ctrl+Shift+E`\* | to samo; pokaże też ukryty pasek boczny |
| `Ctrl+0`\*, `Ctrl+1`\* | przejdź do paska bocznego, do edytora |
| `Ctrl+B` | pokaż lub ukryj pasek boczny |

W eksploratorze:

| Skrót | Działanie |
|---|---|
| `↑`, `↓`, `Home`, `End`, `PageUp`, `PageDown` | poruszaj się po liście |
| `Enter` | otwórz plik i przejdź do niego; zwiń lub rozwiń katalog |
| `Spacja` | to samo, ale zostań na liście |
| `→`, `←` | rozwiń katalog, zwiń go lub przejdź do nadrzędnego |

## Pliki i karty

| Skrót | Działanie |
|---|---|
| `Ctrl+P`, `Ctrl+E` | otwórz plik po nazwie |
| `Ctrl+S`, `Ctrl+K S` | zapisz, zapisz wszystko |
| `Ctrl+W` | zamknij kartę |
| `Ctrl+]`, `Ctrl+PageDown` | następna karta |
| `Ctrl+[`\*, `Ctrl+PageUp` | poprzednia karta |
| `Alt+1`…`Alt+9` | karta o tym numerze |
| `Ctrl+Q` | zakończ |

## Paleta poleceń i lista plików

| Skrót | Działanie |
|---|---|
| `F1`, `Ctrl+Shift+P`\* | paleta poleceń |
| `Ctrl+P` | lista plików; ponowne naciśnięcie wybiera następny |
| `↑`, `↓`, `PageUp`, `PageDown`, `Ctrl+Home`, `Ctrl+End` | wybierz pozycję |
| `Enter` | wykonaj polecenie albo otwórz plik |
| `Escape` | zamknij listę |

Na liście plików `nazwa:12` otwiera plik w wierszu 12, a `nazwa:12:5` także w kolumnie 5. Pełna ścieżka otwiera plik spoza katalogu. Znak `>` na początku zmienia listę w paletę.

## Szukanie i zamiana w pliku

| Skrót | Działanie |
|---|---|
| `Ctrl+F` | szukaj; pole zaczyna od słowa pod kursorem lub zaznaczenia |
| `Ctrl+H` | zamień; przy zaznaczeniu w jednym wierszu kursor staje od razu w polu „Replace” |
| `Enter`, `F3` | następne trafienie; `F3` działa też po zamknięciu okna |
| `Shift+F3`, `Shift+Enter`\* | poprzednie trafienie |
| `Ctrl+F3` | następne wystąpienie słowa pod kursorem |
| `Alt+Enter` | zaznacz wszystkie trafienia |
| `Enter` w polu „Replace” | zamień bieżące trafienie |
| `Ctrl+Alt+Enter`\* | zamień wszystkie |
| `Tab`, `Shift+Tab` | przejdź między polami i przyciskami |
| `Spacja`, `Enter` na przycisku | włącz lub wyłącz opcję, zamień wszystkie (`All`) |
| `Escape` | zamknij okno |

| Przycisk | Skrót | Opcja |
|---|---|---|
| `Aa` | `Alt+C` | rozróżniaj wielkość liter |
| `ab` | `Alt+W` | tylko całe słowa |
| `.*` | `Alt+R` | wyrażenie regularne |
| `≡` | `Alt+L` | tylko w zaznaczonym fragmencie |
| `AB` | `Alt+P` | zachowaj wielkość liter przy zamianie |

## Edycja

Skróty kursora, zaznaczania, usuwania i schowka działają też w polach tekstowych, np. w palecie.

| Skrót | Działanie |
|---|---|
| `Ctrl+←`, `Ctrl+→` | przejdź o słowo |
| `Home`, `End` | początek, koniec wiersza |
| `Ctrl+Home`, `Ctrl+End` | początek, koniec pliku |
| `Ctrl+↑`, `Ctrl+↓` | przewiń bez ruszania kursora |
| `Shift` z powyższymi i ze strzałkami | zaznacz (nie dotyczy przewijania) |
| `Ctrl+A` | zaznacz wszystko |
| `Ctrl+C`, `Ctrl+X`, `Ctrl+V` | kopiuj, wytnij, wklej; bez zaznaczenia w pliku dotyczy całego wiersza |
| `Ctrl+Z` | cofnij |
| `Ctrl+Y`, `Ctrl+Shift+Z`\* | ponów |
| `Ctrl+Backspace`\*, `Ctrl+Delete` | usuń słowo przed kursorem, za kursorem |
| `Alt+↑`, `Alt+↓` | przesuń wiersz |
| `Ctrl+Shift+Alt+↑`, `Ctrl+Shift+Alt+↓` | powiel wiersz |
| `Ctrl+Shift+K`\* | usuń wiersz |
| `Ctrl+Enter`\*, `Ctrl+Shift+Enter`\* | nowy wiersz poniżej, powyżej |
| `Tab`, `Shift+Tab` | zwiększ, zmniejsz wcięcie zaznaczonych wierszy |
| `Ctrl+/` | dodaj lub usuń komentarz wiersza |
| `Ctrl+Shift+A`\* | komentarz blokowy |
| `Ctrl+K Ctrl+C`, `Ctrl+K Ctrl+U` | dodaj komentarz, usuń komentarz |
| `Ctrl+K Ctrl+X` | usuń spacje z końców wierszy |
