# Skróty klawiszowe

Obowiązują skróty VS Code dla Linuksa, także na Macu, bo terminal nie przekazuje `Cmd`. Odstępstwa i ich powody opisuje [differences.md](differences.md).

- **Gwiazdka \*** oznacza skrót, który działa tylko w terminalu z rozszerzonymi klawiszami, np. iTerm2, kitty, Ghostty, WezTerm lub foot. W Terminal.app go nie ma, a w `tmux` trzeba [włączyć tę obsługę](differences.md#kiedy-działa-ctrlshift).
- Każde polecenie z nazwą znajdziesz też w palecie (`F1`). Paleta pokazuje jego skrót.

## Klawiatura Apple

| Klawisz w tabelach | Na klawiaturze Apple |
|---|---|
| `F1`, `F3`, `F4`, `F6` | `Fn+F1`, `Fn+F3`, `Fn+F4`, `Fn+F6` |
| `Home`, `End` | `Fn+←`, `Fn+→` |
| `PageUp`, `PageDown` | `Fn+↑`, `Fn+↓` albo `Ctrl+Shift+[`\*, `Ctrl+Shift+]`\* |
| `Delete` | `Fn+Backspace` |
| `Alt` | `Option` |

- **`Option` wpisuje znaki**, np. `Option+C` daje „ć”. Żeby działały skróty z `Alt`, ustaw w iTerm2: Settings → Profiles → Keys → Left Option key → `Esc+`. Polskie znaki wpiszesz wtedy prawym `Option`.
- **`Ctrl` ze strzałkami** domyślnie przechwytuje macOS (Mission Control). Wyłączysz to w Ustawieniach systemowych → Klawiatura → Skróty klawiszowe → Mission Control.

## Eksplorator i edytor

| Skrót | Działanie |
|---|---|
| `F6`, `Shift+F6` | przejdź do następnej, poprzedniej widocznej części: edytor, terminal, pasek boczny |
| `Ctrl+Shift+E`\* | przejdź do eksploratora i z powrotem; pokaże też ukryty pasek boczny |
| `Ctrl+0`\*, `Ctrl+1`\* | przejdź do paska bocznego, do edytora |
| `Ctrl+Shift+F`\* | pokaż wyszukiwanie w projekcie |
| `Ctrl+B` | pokaż lub ukryj pasek boczny |
| `Ctrl+J` | pokaż lub ukryj panel z terminalem |

W eksploratorze:

| Skrót | Działanie |
|---|---|
| `↑`, `↓`, `Home`, `End`, `PageUp`, `PageDown` | poruszaj się po liście |
| `Enter` | otwórz plik i przejdź do niego; zwiń lub rozwiń katalog |
| `Spacja` | to samo, ale zostań na liście |
| `→`, `←` | rozwiń katalog, zwiń go lub przejdź do nadrzędnego |
| `Shift+Alt+F` | szukaj w wybranym katalogu |

## Terminal

| Skrót | Działanie |
|---|---|
| `Ctrl+J` | pokaż terminal albo ukryj; powłoka działa dalej |
| ``Ctrl+` ``\* | to samo, ale widoczny terminal bez fokusu najpierw go dostaje |
| ``Ctrl+Shift+` ``\* | nowy terminal; bez rozszerzonych klawiszy: `F1` i „Create New Terminal” |
| `Ctrl+]`, `Ctrl+[`\* | następny, poprzedni terminal |
| `Ctrl+Shift+[`\*, `Ctrl+Shift+]`\* albo `Shift+PageUp`, `Shift+PageDown` | przewiń o stronę |
| `Ctrl+Shift+↑`, `Ctrl+Shift+↓` | przewiń o wiersz |
| `Shift+Home`, `Shift+End` | początek, koniec przewiniętej treści |
| `Ctrl+Shift+V`\* | wklej tekst skopiowany w programie; tekst z komputera wkleja skrót terminala |

Z palety (`F1`): „Toggle Maximized Panel” powiększa panel na całą wysokość, „Kill the Active Terminal Instance” kończy powłokę, „Terminal: Clear” czyści treść.

Pozostałe klawisze trafiają do powłoki, np. `Ctrl+C`, `Ctrl+W`, `Ctrl+R` czy `Ctrl+B`. Wyjątki są te same co w VS Code, m.in. `F1`, `F6`, `Ctrl+P`, `Ctrl+E`, `Ctrl+J`, `Ctrl+K` i `Ctrl+Q`.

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

## Szukanie i zamiana w projekcie

| Skrót | Działanie |
|---|---|
| `Ctrl+Shift+F`\* | szukaj; zaczyna od zaznaczenia w edytorze |
| `Ctrl+Shift+H`\* | zamień |
| `F4`, `Shift+F4` | otwórz następne, poprzednie trafienie |
| `Tab`, `Shift+Tab` | przejdź między polami, przyciskami i wynikami |
| `Ctrl+Shift+J`\* albo przycisk `…` | pokaż lub ukryj pola „files to include” i „files to exclude” |
| `Escape` | przerwij długie szukanie; w polu „Replace” schowaj to pole |

Bez rozszerzonych klawiszy wyszukiwanie otworzysz z palety: `F1` i „Find in Files” albo „Replace in Files”.

W polach:

| Skrót | Działanie |
|---|---|
| `Enter` | szukaj od razu, bez czekania na koniec pisania |
| `↓`, `↑` | następne pole lub wyniki, poprzednie pole |
| `Alt+C`, `Alt+W`, `Alt+R` | wielkość liter, całe słowa, wyrażenie regularne |
| `Alt+P` | zachowaj wielkość liter przy zamianie |
| `Ctrl+Alt+Enter`\* albo przycisk `All` | zamień wszystkie, po potwierdzeniu |

Przycisk `⊘` przy „files to exclude” wyłączony przeszukuje także pliki z `.gitignore` i katalogi takie jak `node_modules`.

Na liście wyników:

| Skrót | Działanie |
|---|---|
| `↑`, `↓`, `Home`, `End`, `PageUp`, `PageDown` | poruszaj się po liście; `↑` z pierwszego wiersza wraca do pól |
| `Enter` | otwórz trafienie i przejdź do niego |
| `Spacja` | pokaż trafienie, ale zostań na liście; zwiń lub rozwiń plik |
| `→`, `←` | rozwiń plik, zwiń go lub przejdź do niego z trafienia |
| `Delete`, `Backspace` | usuń trafienie lub plik z listy; zamiana je pominie |
| `Ctrl+Shift+1`\* albo „Search: Replace” z palety | zamień trafienie, a na pliku wszystkie jego trafienia |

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
