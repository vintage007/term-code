# Skróty klawiszowe

Obowiązują skróty VS Code dla Linuksa, także na Macu, bo terminal nie przekazuje `Cmd`. Odstępstwa i ich powody opisuje [differences.md](differences.md).

- **Gwiazdka \*** oznacza skrót, który działa tylko w terminalu z rozszerzonymi klawiszami, np. iTerm2, kitty, Ghostty, WezTerm lub foot. W Terminal.app go nie ma, a w `tmux` trzeba [włączyć tę obsługę](differences.md#kiedy-działa-ctrlshift).
- Każde polecenie z nazwą znajdziesz też w palecie (`F1`). Paleta pokazuje jego skrót.
- Każdy skrót można zmienić, a do polecenia dodać kolejny: [Własne skróty](#własne-skróty). Tabele poniżej opisują skróty domyślne.

## Klawiatura Apple

| Klawisz w tabelach | Na klawiaturze Apple |
|---|---|
| `F1`, `F2`, `F3`, `F4`, `F6`, `F7`, `F10` | `Fn` z tym samym klawiszem, np. `Fn+F10` |
| `Home`, `End` | `Fn+←`, `Fn+→` |
| `PageUp`, `PageDown` | `Fn+↑`, `Fn+↓` albo `Ctrl+Shift+[`\*, `Ctrl+Shift+]`\* |
| `Delete` | `Fn+Backspace` |
| `Alt` | `Option` |

- **`Option` wpisuje znaki**, np. `Option+C` daje „ć”. Żeby działały skróty z `Alt`, ustaw w iTerm2: Settings → Profiles → Keys → Left Option key → `Esc+`. Polskie znaki wpiszesz wtedy prawym `Option`.
- **`Ctrl` ze strzałkami** domyślnie przechwytuje macOS (Mission Control). Wyłączysz to w Ustawieniach systemowych → Klawiatura → Skróty klawiszowe → Mission Control.

## Mysz

Działa w każdym terminalu, który ją przekazuje, także przez SSH i w `tmux`.

| Miejsce | Działanie |
|---|---|
| Eksplorator | kliknięcie otwiera plik albo rozwija katalog, podwójne przechodzi do edytora; puste miejsce zaznacza cały katalog; przeciąganie [przenosi](#jak-przenieść-plik-katalog-lub-kartę) |
| Edytor | kliknięcie ustawia kursor, podwójne zaznacza słowo, potrójne wiersz, poczwórne wszystko; przeciąganie zaznacza, a za krawędzią przewija |
| Numer wiersza | zaznacza wiersz, przeciąganie kilka |
| `Shift` i `Alt` z kliknięciem w edytorze | rozciągnij zaznaczenie, [dodaj kursor](#kilka-kursorów-naraz); o ile terminal je przekazuje |
| Karta | kliknięcie ją pokazuje, `×` albo środkowy przycisk zamyka; przeciąganie zmienia jej miejsce na pasku |
| Ikony po lewej | pokaż widok; ikona widocznego widoku chowa pasek boczny, a gdy jest schowany, wystarczy na nią [najechać](#więcej-miejsca-na-porównanie) |
| Lista zmian Gita | kliknięcie pokazuje zmiany w pliku, podwójne do nich przechodzi; `+` wybiera do commita, `-` wycofuje, `↶` odrzuca zmiany |
| Historia commitów Gita | kliknięcie rozwija commit, a w pliku pokazuje zmiany; `…` w wybranym wierszu otwiera [menu commita](#co-można-zrobić-z-commitem) |
| Gałąź i `↻` na pasku stanu | kliknięcie [zmienia gałąź](#gałęzie), [pobiera i wysyła commity](#pobieranie-i-wysyłanie-pull-i-push) |
| Listy, pola, przyciski, menu na pasku, pytania | kliknięcie wybiera; w liście wyboru i menu kliknięcie obok zamyka, a kliknięcie nazwy innego menu od razu je otwiera |
| Wyniki szukania w projekcie | kliknięcie pokazuje trafienie, podwójne przechodzi do niego |
| Lista skrótów | podwójne kliknięcie zmienia skrót |
| Terminal | przeciąganie zaznacza, podwójne kliknięcie słowo, potrójne wiersz; `Ctrl+C` kopiuje |
| Powiadomienie | kliknięcie zamyka |
| Kółko | przewija to, co pod wskaźnikiem; z `Shift` edytor w bok |
| Prawy przycisk | [menu](#menu-pod-prawym-przyciskiem) tego, co kliknięto; w iTerm2 trzeba je raz włączyć |

- **Program w terminalu, który sam obsługuje mysz** (np. `vim` z `mouse=a`, `htop`, `mc`), dostaje kliknięcia i kółko zamiast zaznaczania. `Shift` pozwala mimo to zaznaczać.

### Menu pod prawym przyciskiem

Kliknij prawym przyciskiem, a na gładziku dwoma palcami. Pozycję wybierz kliknięciem albo strzałkami i `Enter`. `Escape` i kliknięcie obok zamykają menu.

**iTerm2 domyślnie otwiera w tym miejscu własne menu.** Żeby prawy przycisk trafiał do programu, wystarczy raz:

1. Otwórz Settings (`Cmd+,`) → Pointer → General.
2. Zaznacz „Right click reported to apps, does not open menu” (po polsku: „Kliknięcie prawym przyciskiem jest zgłaszane aplikacjom i nie otwiera menu”).

Opcja dotyczy tylko programów, które obsługują mysz, więc w zwykłej powłoce menu iTerm2 zostaje. Bez niej działa `Ctrl` z prawym przyciskiem.

| Miejsce | Co jest w menu |
|---|---|
| Plik lub katalog w eksploratorze | utwórz plik lub katalog, otwórz terminal w tym katalogu, szukaj w nim, pokaż [historię pliku](#historia-jednego-pliku), wytnij, kopiuj, wklej, kopiuj ścieżkę, zmień nazwę, usuń |
| Karta | zamknij ją, pozostałe, te po prawej, zapisane albo wszystkie; zapisz; kopiuj ścieżkę; pokaż plik w eksploratorze |
| Edytor | zaznacz wszystkie wystąpienia słowa („Change All Occurrences”), wytnij, kopiuj, wklej, paleta poleceń |
| Pole tekstowe | cofnij, ponów, wytnij, kopiuj, wklej, zaznacz wszystko |
| Zmiana na liście Gita | pokaż zmiany, otwórz plik, wybierz do commita lub wycofaj, odrzuć zmiany |
| Commit w historii | [wszystkie działania na commicie](#co-można-zrobić-z-commitem) |
| Wynik szukania w projekcie | zamień, usuń z listy, kopiuj ten wiersz, ścieżkę albo wszystkie wyniki; pokaż plik w eksploratorze |
| Terminal | kopiuj, wklej, zaznacz wszystko, wyczyść, zakończ; na jego karcie „Kill Terminal”, a obok kart „New Terminal” |
| Lista skrótów | wszystkie działania na skrócie |
| Pasek obok kart, okno bez kart | nowy plik, otwórz plik |

- **Menu karty dotyczy klikniętej karty**, nawet gdy widać inną.
- **Przy zamykaniu kilku kart** program pyta po kolei o niezapisane pliki. `Cancel` przerywa i zostawia pozostałe karty.
- Każdą pozycję uruchomisz też skrótem, który widać obok niej, albo z palety (`F1`).

### Jak zaznaczyć i skopiować tekst

1. Ustaw wskaźnik na początku tekstu.
2. Naciśnij lewy przycisk myszy albo gładzik i **nie puszczaj**.
3. Przesuń wskaźnik na koniec tekstu. Zaznaczenie rośnie razem z nim.
4. Puść przycisk i naciśnij `Ctrl+C`.

Tak zaznaczasz w edytorze, w polach tekstowych i w terminalu na dole okna. `Cmd+C` tu nie zadziała, bo terminal nie przekazuje programowi klawisza `Cmd`.

**Tekst, którego program nie zaznacza**, np. nazwy plików w eksploratorze albo pasek stanu, zaznaczy sam terminal:

| Terminal | Jak zaznaczyć |
|---|---|
| iTerm2 | trzymaj `Option` przez cały czas zaznaczania, a potem naciśnij `Cmd+C` |
| Terminal.app | wyłącz View → Allow Mouse Reporting, zaznacz, naciśnij `Cmd+C` i włącz tę opcję z powrotem |
| wiele terminali na Linuksie | trzymaj `Shift` przez cały czas zaznaczania, a potem użyj skrótu kopiowania tego terminala |

**Gdy po `Ctrl+C` nie możesz wkleić tekstu w innej aplikacji**, terminal nie wpuszcza programu do schowka (OSC 52). W samym programie wklejanie działa wtedy nadal.

- iTerm2: zezwól na dostęp do schowka w ustawieniach. Do tego czasu kopiuj przez `Option` i `Cmd+C`, jak wyżej.
- `tmux`: dopisz do `~/.tmux.conf` wiersz `set -g set-clipboard on`.

### Jak skopiować plik lub katalog

1. W eksploratorze zaznacz plik albo katalog i naciśnij `Ctrl+C`.
2. Przejdź na katalog docelowy i naciśnij `Ctrl+V`.

- **Kopia obok pierwowzoru:** naciśnij `Ctrl+C`, a zaraz potem `Ctrl+V`. Powstanie np. `plan copy.md`, a następna to `plan copy 2.md`. Kopiowanie nigdy niczego nie zastępuje.
- Wklejać można wiele razy, także po otwarciu innego katalogu przez `Ctrl+O`.
- Kopiuje się to, co jest na dysku. Niezapisane zmiany (`●` na karcie) najpierw zapisz przez `Ctrl+S`.
- Myszą: [prawy przycisk](#menu-pod-prawym-przyciskiem) i „Copy”, a na katalogu docelowym „Paste”.

### Jak przenieść plik, katalog lub kartę

**Plik albo katalog myszą**, w eksploratorze:

1. Naciśnij lewy przycisk na pliku i **nie puszczaj**.
2. Przesuń wskaźnik na katalog docelowy. Podświetli się, a pasek stanu na dole napisze, co się stanie, np. `Move 'plan.md' into 'docs'`.
3. Puść przycisk i potwierdź `Enter`.

- Zwinięty katalog rozwinie się, gdy zatrzymasz nad nim wskaźnik na pół sekundy. Przy górnej i dolnej krawędzi lista sama się przewija.
- Żeby przenieść do głównego katalogu, upuść na jego nazwę albo na puste miejsce pod listą.
- `Escape` przed puszczeniem przycisku rezygnuje.

**To samo z klawiatury:** zaznacz plik, naciśnij `Ctrl+X`, przejdź na katalog docelowy i naciśnij `Ctrl+V`. Wycięty plik jest przyciemniony, a na dysku nic się nie zmienia aż do wklejenia. `Escape` rezygnuje. Główny katalog zaznaczysz strzałką `↑` z pierwszej pozycji.

**Gdy w katalogu docelowym jest już taka nazwa**, program zapyta. `Replace` usuwa na stałe to, co tam było. Przy dwóch katalogach `Merge` łączy ich zawartość i zastępuje tylko pliki o tych samych nazwach.

Otwarte pliki zostają na swoich kartach razem z niezapisanymi zmianami. Przeniesienia nie da się cofnąć przez `Ctrl+Z`; przenieś plik z powrotem.

**Karta:** przeciągnij ją na miejsce innej karty; `┃` pokazuje, gdzie stanie. Z klawiatury `Ctrl+K Shift+←` i `Ctrl+K Shift+→` przesuwają aktywną kartę o jedno miejsce.

## Własne skróty

`Ctrl+K Ctrl+S` albo `F1` i „Open Keyboard Shortcuts” otwiera listę wszystkich poleceń i skrótów. Zmiana działa od razu.

1. Wpisz nazwę polecenia, np. `delete line`, i przejdź na listę: `Enter` albo `↓`.
2. Wybierz wiersz i naciśnij:
   - `Enter`, żeby **zmienić** skrót albo nadać pierwszy,
   - `Ctrl+K Ctrl+A`, żeby **dodać kolejny** i zostawić dotychczasowe.
3. Naciśnij nowy skrót, najwyżej dwuczęściowy, np. `Ctrl+K` i `U`. Okno pokaże polecenia, które już go mają. `Enter` zapisuje, `Escape` czyści, a naciśnięty drugi raz rezygnuje.

| Skrót | Działanie |
|---|---|
| `Ctrl+K Ctrl+S` | otwórz listę skrótów |
| `Spacja` albo prawy przycisk myszy na liście | wszystkie działania, także te bez skrótu, np. „Reset Keybinding” (przywróć domyślne) i „Show Same Keybindings” (kto jeszcze ma ten skrót) |
| `Enter` na liście | zmień skrót |
| `Ctrl+K Ctrl+A` | dodaj kolejny skrót do tego samego polecenia |
| `Delete`, `Backspace` | usuń skrót |
| `Ctrl+K Ctrl+E` | zmień warunek „when”, czyli miejsce, w którym skrót działa |
| `Ctrl+C` | kopiuj wpis w formacie `keybindings.json` |
| `Ctrl+F`, `↑` z pierwszego wiersza | wróć do pola szukania |
| `Alt+K` w polu albo przycisk `Record` | szukaj po naciśniętym skrócie zamiast po nazwie; `Escape` kończy |
| `Alt+P` albo przycisk `Sort` | układaj według pierwszeństwa |

W polu szukania `@source:user` pokazuje tylko Twoje skróty, a `"ctrl+d"` w cudzysłowie dokładnie ten skrót.

- **Plik:** skróty są w `~/.term-code/User/keybindings.json`, w formacie VS Code. Otwiera go `F1` i „Open Keyboard Shortcuts (JSON)”. Możesz skopiować tu własny plik z VS Code; skróty z `cmd` zwykle nie zadziałają, bo terminal nie przekazuje tego klawisza.
- **Okno nagrywania pokazuje to, co przysłał terminal.** Jeśli po `Ctrl+Shift+L` widzisz `ctrl+l`, Twój terminal ich nie rozróżnia. Wybierz inny skrót albo zobacz [kiedy działa `Ctrl+Shift`](differences.md#kiedy-działa-ctrlshift).
- **W terminalu** pojedynczy skrót działa tylko dla poleceń z listy VS Code, np. palety; pozostałe klawisze dostaje powłoka. Skrót dwuczęściowy działa zawsze.
- **Samego `Enter` i `Escape`** nie da się nagrać, bo sterują oknem; wpisz je w pliku jako `enter` i `escape`. `Tab` w oknach szukania jest stały.

## Ustawienia i motyw

| Skrót | Działanie |
|---|---|
| `Ctrl+,`\* | otwórz plik z ustawieniami; zawsze działa `F1` i „Open User Settings (JSON)” |
| `Ctrl+K Ctrl+T` | wybierz motyw kolorów; strzałki pokazują go od razu, `Enter` wybiera, `Escape` rezygnuje |

Ustawienia projektu otwiera `F1` i „Open Workspace Settings (JSON)”. Wszystkie ustawienia i przykłady: [Ustawienia](settings.md).

## Menu File

`F10` albo `Alt+F` otwiera menu z działaniami na plikach i katalogach, razem ze skrótami. Z terminala otworzysz je przez `F1` i „Focus Application Menu”, bo `F10` i `Alt+F` dostaje tam powłoka.

| Klawisz w menu | Działanie |
|---|---|
| `↑`, `↓`, `Enter` | wybierz i uruchom |
| podkreślona litera, np. `N`, `O`, `S` | uruchom od razu; `F` przechodzi między „Open Folder” i „Close Folder”, a uruchamia `Enter` |
| `←`, `→` | przejdź do menu obok: [Edit](#menu-edit), [Selection](#menu-selection) |
| `Escape`, `F10` | zamknij |

Te skróty działają też bez otwierania menu:

| Skrót | Działanie |
|---|---|
| `Ctrl+O` | otwórz: wybrany katalog lub repozytorium zastąpi bieżący, a plik otworzy się na karcie |
| `Ctrl+K Ctrl+O` | otwórz katalog; na liście są same katalogi, a brakujący można utworzyć |
| `Ctrl+N` | nowy plik bez nazwy; nazwę podasz przy zapisie |
| `Ctrl+K N` | nowy plik w zaznaczonym katalogu albo obok otwartego pliku |
| `Ctrl+K Shift+N` | nowy katalog w tym samym miejscu |
| `Ctrl+S`, `Ctrl+K S` | zapisz, zapisz wszystko; „Auto Save” w menu włącza [automatyczny zapis](settings.md#pliki) |
| `Ctrl+Shift+S`\* | zapisz pod inną nazwą; bez rozszerzonych klawiszy: `F10`, `A` |
| `F2` w eksploratorze | zmień nazwę; ścieżka, np. `docs/a.md`, przenosi plik |
| `Ctrl+C`, `Ctrl+V` w eksploratorze | [skopiuj](#jak-skopiować-plik-lub-katalog) do zaznaczonego katalogu; w menu są w „Edit” |
| `Ctrl+X`, `Ctrl+V` w eksploratorze | wytnij i [przenieś](#jak-przenieść-plik-katalog-lub-kartę) do zaznaczonego katalogu |
| `Delete`, `Backspace` w eksploratorze | usuń na stałe, po potwierdzeniu |
| `Ctrl+W` | zamknij kartę |
| `Ctrl+K F` | zamknij katalog |
| `Ctrl+Q` | zakończ |

- **Nazwa nowego pliku** może zawierać katalogi: `docs/plan.md` utworzy także `docs`. Ukośnik na końcu, np. `docs/`, tworzy sam katalog. `Enter` zatwierdza, `Escape` rezygnuje.
- **Nowy plik w głównym katalogu:** w eksploratorze naciśnij `↑` na pierwszej pozycji. Zaznaczy się nazwa katalogu i nowy plik powstanie w nim.
- **„Rename” i „Delete Permanently” z menu** dotyczą pozycji zaznaczonej w eksploratorze, a gdy piszesz w pliku, właśnie tego pliku.

### Menu Edit

Stoi obok „File”. Otwiera je kliknięcie, `Alt+E` albo `F10` i `→`. Klawisze w menu są te same co w „File”.

| Pozycja | Skrót | Działanie |
|---|---|---|
| Undo, Redo | `Ctrl+Z`, `Ctrl+Y` | cofnij, ponów |
| Cut, Copy, Paste | `Ctrl+X`, `Ctrl+C`, `Ctrl+V` | wytnij, kopiuj, wklej |
| Find, Replace | `Ctrl+F`, `Ctrl+H` | [szukaj, zamień w pliku](#szukanie-i-zamiana-w-pliku) |
| Find in Files, Replace in Files | `Ctrl+Shift+F`\*, `Ctrl+Shift+H`\* | [szukaj, zamień w projekcie](#szukanie-i-zamiana-w-projekcie) |
| Toggle Line Comment | `Ctrl+/` | zamień wiersz w komentarz i z powrotem |
| Toggle Block Comment | `Ctrl+Shift+A`\* | to samo z zaznaczonym fragmentem |

- **„Cut”, „Copy” i „Paste” dotyczą miejsca, w którym jesteś:** tekstu w edytorze, plików w eksploratorze, zaznaczenia w terminalu. Pozycja jest wyszarzona, gdy nie da się jej tam użyć, np. „Cut” w terminalu.
- **Menu działa też bez rozszerzonych klawiszy**, więc stąd uruchomisz polecenia oznaczone gwiazdką.

### Menu Selection

Stoi obok „Edit”. Otwiera je kliknięcie, `Alt+S` albo `F10` i dwa razy `→`.

| Pozycja | Skrót | Działanie |
|---|---|---|
| Select All | `Ctrl+A` | zaznacz wszystko; w terminalu z menu, bo `Ctrl+A` dostaje tam powłoka |
| Expand Selection, Shrink Selection | `Shift+Alt+→`, `Shift+Alt+←` | rozszerz zaznaczenie: słowo, zawartość nawiasu, nawias, wiersz i dalej; zmniejsz z powrotem |
| Copy Line Up, Copy Line Down | `Ctrl+Shift+Alt+↑`, `Ctrl+Shift+Alt+↓` | powiel wiersz; kursor jest potem w górnym albo dolnym |
| Move Line Up, Move Line Down | `Alt+↑`, `Alt+↓` | przesuń wiersz |
| Duplicate Selection | brak | powiel zaznaczony tekst, a bez zaznaczenia cały wiersz |
| Add Cursor Above, Add Cursor Below | `Shift+Alt+↑`, `Shift+Alt+↓` | dodaj kursor wiersz wyżej, niżej |
| Add Cursors to Line Ends | `Shift+Alt+I` | postaw kursor na końcu każdego zaznaczonego wiersza |
| Add Next Occurrence | `Ctrl+K D` | zaznacz też następne takie samo słowo |
| Add Previous Occurrence | brak | zaznacz też poprzednie takie samo słowo |
| Select All Occurrences | `Ctrl+Shift+L`\* | zaznacz wszystkie takie same słowa |
| Switch to Ctrl+Click for Multi-Cursor | brak | dodawaj kursor kliknięciem z `Ctrl` zamiast z `Alt`; potem ta pozycja przywraca `Alt` |
| Column Selection Mode | brak | zaznaczaj prostokąt zamiast całych wierszy; `✓` oznacza, że tryb jest włączony |

- **Polecenia na wierszach i kursorach dotyczą otwartego pliku**, także gdy piszesz w polu szukania.
- **Dwie ostatnie pozycje** działają na wszystkich kartach do końca programu.

### Kilka kursorów naraz

Piszesz wtedy w kilku miejscach jednocześnie. Pasek stanu pokazuje ich liczbę, np. `3 selections`, a `Escape` zostawia jeden kursor.

**Zmiana słowa w kilku miejscach:**

1. Ustaw kursor na słowie.
2. Naciśnij `Ctrl+K`, puść i naciśnij samo `D`: zaznaczy to słowo. Każde następne `Ctrl+K D` dodaje kolejne wystąpienie. „Select All Occurrences” zaznacza od razu wszystkie.
3. Zacznij pisać. Nowy tekst pojawi się wszędzie.

Żeby pominąć ostatnio zaznaczone wystąpienie i przejść do następnego, naciśnij `Ctrl+K Ctrl+D`, czyli nie puszczaj `Ctrl`.

**Kolumna tekstu:** włącz „Column Selection Mode”, przeciągnij myszą albo użyj `Shift` ze strzałkami i zacznij pisać. Na koniec wyłącz ten tryb tą samą pozycją.

**Kliknięciem:** przytrzymaj `Alt` i kliknij kolejne miejsca. W iTerm2 `Option` z kliknięciem zatrzymuje dla siebie sam terminal. Zamiast tego:

1. W iTerm2 otwórz Settings (`Cmd+,`) → Pointer → General i zaznacz „^-Click reported to apps, does not open menu”.
2. W programie wybierz „Switch to Ctrl+Click for Multi-Cursor” i klikaj z `Ctrl`.

### Okno wyboru pliku lub katalogu

W polu jest ścieżka, a pod nią zawartość katalogu.

| Klawisz | Działanie |
|---|---|
| pisanie | zmienia ścieżkę i podpowiada pasującą nazwę; `~` prowadzi do katalogu domowego |
| `↓`, `↑` | wybierz pozycję; `..` to katalog nadrzędny |
| `Enter` na katalogu z listy | wejdź do niego |
| `Enter`, gdy nic nie jest zaznaczone | otwórz lub zapisz to, co jest w polu |
| `Escape` | zrezygnuj |

Żeby otworzyć inne repozytorium, naciśnij `Ctrl+O` i wpisz początek nazwy: lista zaczyna się od katalogów leżących obok otwartego. Pierwszy `Enter` wchodzi do katalogu, a drugi go otwiera. Żeby otworzyć plik, wybierz go z listy zamiast drugiego `Enter`.

## Eksplorator i edytor

| Skrót | Działanie |
|---|---|
| `F6`, `Shift+F6` | przejdź do następnej, poprzedniej widocznej części: edytor, terminal, pasek boczny |
| `Ctrl+Shift+E`\* | przejdź do eksploratora i z powrotem; pokaże też ukryty pasek boczny |
| `Ctrl+0`\*, `Ctrl+1`\* | przejdź do paska bocznego, do edytora |
| `Ctrl+Shift+F`\* | pokaż wyszukiwanie w projekcie |
| `Ctrl+K G`, `Ctrl+Shift+G`\* | pokaż [Git](#git) |
| `Ctrl+K H` | pokaż [historię commitów](#historia-commitów) |
| `Ctrl+B` | pokaż lub ukryj pasek boczny |
| `Ctrl+J` | otwórz terminal lub przejdź do niego; z terminala: ukryj go |

W eksploratorze:

| Skrót | Działanie |
|---|---|
| `↑`, `↓`, `Home`, `End`, `PageUp`, `PageDown` | poruszaj się po liście |
| `Enter` | otwórz plik i przejdź do niego; zwiń lub rozwiń katalog |
| `Spacja` | to samo, ale zostań na liście |
| `→`, `←` | rozwiń katalog, zwiń go lub przejdź do nadrzędnego |
| `Ctrl+K N`, `Ctrl+K Shift+N` | nowy plik, nowy katalog |
| `F2` | zmień nazwę lub przenieś |
| `Ctrl+C`, `Ctrl+V` | skopiuj do zaznaczonego katalogu; w tym samym powstaje `nazwa copy` |
| `Ctrl+X`, `Ctrl+V` | wytnij, przenieś do zaznaczonego katalogu; `Escape` rezygnuje z wycięcia |
| `Delete`, `Backspace` | usuń na stałe, po potwierdzeniu |
| `Shift+Alt+F` | szukaj w wybranym katalogu |
| `Ctrl+Alt+C`, `Ctrl+Shift+Alt+C`\* | kopiuj pełną ścieżkę, ścieżkę względem otwartego katalogu |

Z palety (`F1`): „Open in Integrated Terminal” otwiera terminal w wybranym katalogu, a „Reveal Active File in Explorer View” zaznacza na liście otwarty plik.

## Git

`Ctrl+K G`, czyli `Ctrl+K`, puść i samo `G`, albo ikona `⎇` po lewej otwiera widok „Source Control”. Działa w katalogu z repozytorium i w jego podkatalogach.

**Za pierwszym razem program zapyta, czy ufasz autorom repozytorium.** Ustawienia zapisane w repozytorium mogą kazać Gitowi uruchamiać programy na tym komputerze, więc bez Twojej zgody program nie uruchamia Gita wcale. Własnemu lub firmowemu repozytorium zwykle możesz zaufać: naciśnij `Enter`. Zgodę program pamięta.

### Jak zrobić commit

1. Otwórz widok: `Ctrl+K G`. Lista „Changes” pokazuje zmienione pliki. Litera na końcu to rodzaj zmiany: `M` zmieniony, `U` nowy, `D` usunięty, `R` o nowej nazwie, `!` konflikt.
2. Strzałkami wybierz plik i naciśnij `Spację`, żeby [zobaczyć, co się w nim zmieniło](#co-się-zmieniło).
3. Naciśnij `+`, żeby wybrać plik do commita. Przejdzie do „Staged Changes”, a zaznaczy się następny. Na nagłówku „Changes” `+` wybiera wszystkie pliki naraz.
4. Naciśnij `Tab` i wpisz opis. `Enter` dodaje w opisie nowy wiersz.
5. Naciśnij `Tab`, a na przycisku `✓ Commit` klawisz `Enter`.

Gdy niczego nie wybierzesz, program zapyta, czy zatwierdzić wszystkie zmiany.

Commit możesz też [od razu wysłać, poprawić albo zrobić na nowej gałęzi](#inne-rodzaje-commita).

Na liście zmian:

| Skrót | Działanie |
|---|---|
| `Enter` | pokaż zmiany i przejdź do nich; na nagłówku: zwiń lub rozwiń grupę |
| `Spacja` | to samo, ale zostań na liście |
| `+` albo `=` | wybierz do commita |
| `-` | wycofaj z commita; plik na dysku się nie zmienia |
| `Delete`, `Backspace` | odrzuć zmiany, po potwierdzeniu; nowy plik znika z dysku |
| `Tab`, `Shift+Tab` | przejdź między opisem, przyciskiem i listą |
| `↓` z ostatniego pliku | przejdź do [historii commitów](#historia-commitów) |
| `Ctrl+Enter`\* w opisie | zrób commit |

- **Odrzuconych zmian nie da się odzyskać.** Plik wraca do wersji wybranej do commita, a gdy jej nie ma, do ostatniego commita.
- **Commit obejmuje to, co jest na dysku.** O niezapisane pliki program zapyta.
- **Zmiany zrobione w terminalu**, np. przez `git add`, lista pokaże po kilku sekundach. `F1` i „Git: Refresh” odświeża ją od razu.
- **Konflikt** (`!`) otwiera się jako zwykły plik. [Jak go rozwiązać](#gdy-jest-konflikt).
- Z palety (`F1`) działają też polecenia dla otwartego pliku, np. „Git: Open Changes” i „Git: Stage Changes”.

### Inne rodzaje commita

Przycisk `✓ Commit` ma na końcu strzałkę `⌄`. Żeby otworzyć listę, przejdź na przycisk (`Tab`) i naciśnij `→` albo kliknij strzałkę.

| Pozycja | Co się stanie |
|---|---|
| `Commit & Push` | powstanie commit i od razu trafi na serwer |
| `Commit (Amend)` | wybrane zmiany dołączą do ostatniego commita, a wpisany opis zastąpi jego opis; puste pole zostawia dotychczasowy |
| `Create New Branch & Commit` | program zapyta o nazwę, utworzy gałąź i na niej zrobi commit; poprzednia gałąź się nie zmieni |
| `Commit & Force Push` | powstanie commit, a gałąź na serwerze zostanie zastąpiona Twoją |
| `Amend & Force Push` | ostatni commit zostanie poprawiony i zastąpi na serwerze poprzednią wersję |

- **Którą opcją poprawić commit?** Jeszcze niewysłany: `Commit (Amend)`. Już wysłany: `Amend & Force Push`, bo na serwerze jest jego poprzednia wersja.
- **Poprawienie samego opisu:** wpisz nowy i wybierz `Commit (Amend)`. Gdy masz niewybrane zmiany, program zapyta, czy je dołączyć (`Yes`), czy zmienić tylko opis (`Change Message Only`).
- **`Force Push` zmienia historię na serwerze.** Program za każdym razem pyta o zgodę i podaje gałąź, którą zastąpi. Na gałęzi, na której pracują też inni, użyj zwykłego `Commit & Push`.
- **„Can't force push”:** ktoś wysłał na tę gałąź commity, których nie masz. Program ich nie skasuje. Commit został u Ciebie; najpierw [pobierz zmiany](#pobieranie-i-wysyłanie-pull-i-push).
- **Wyszarzona pozycja** nie ma teraz zastosowania, np. nie ma zmian albo repozytorium nie ma serwera. W trakcie scalania nie da się poprawić commita ani utworzyć gałęzi.
- `Commit (Amend)` jest też w palecie (`F1`), a pozostałe tylko na tej liście.

### Co się zmieniło

Zmiany widać w dwóch kolumnach: po lewej poprzednia wersja, po prawej nowa. Usunięte wiersze mają czerwone tło i znak `-`, a dodane zielone i `+`. Ukośniki `╱╱╱` wypełniają miejsce, w którym druga strona ma dodatkowe wiersze.

| Skrót | Działanie |
|---|---|
| `F7`, `Shift+F7` | następna, poprzednia zmiana; także `Alt+F5`, `Shift+Alt+F5` |
| `Ctrl+B` | schowaj lub pokaż pasek boczny |
| `Ctrl+F` | szukaj po stronie, na której jest kursor |
| `Ctrl+W` | zamknij porównanie |

- **Po prawej możesz od razu poprawiać plik** i zapisać go przez `Ctrl+S`. Lewa strona jest tylko do odczytu, tak samo jak obie strony pliku wybranego już do commita.
- Na drugą stronę przejdziesz kliknięciem albo przez `F1` i „Focus Other Side of Comparison”.
- `F1` i „Git: Open File” otwiera sam plik w tym samym miejscu.

### Historia commitów

Naciśnij `Ctrl+K H`, czyli `Ctrl+K`, puść i samo `H`. Pod listą zmian jest sekcja „Graph” z commitami od najnowszego. Kreski po lewej pokazują gałęzie i miejsca, w których się łączą, `◉` to miejsce, w którym teraz jesteś, a kolorowe etykiety to gałęzie i tagi.

**Żeby zobaczyć, co zmienił commit:**

1. Strzałkami wybierz commit i naciśnij `Enter`. Pod nim pojawią się identyfikator, autor, data, opis i lista plików.
2. Strzałką w dół przejdź na plik i naciśnij `Spację`. Po prawej zobaczysz [zmiany w dwóch kolumnach](#co-się-zmieniło).

| Skrót | Działanie |
|---|---|
| `Enter` | commit: rozwiń lub zwiń; plik: pokaż zmiany i przejdź do nich |
| `Spacja` | commit: pokaż, [co można z nim zrobić](#co-można-zrobić-z-commitem); plik: pokaż zmiany i zostań na liście |
| `→`, `←` | rozwiń; zwiń lub wróć do commita |
| `Home`, `End` | najnowszy, najstarszy wczytany commit; starsze wczytują się same |

**Commity z innej gałęzi:** wybierz nagłówek „Graph” (`Home`) i naciśnij `Spację` albo kliknij napis „Auto” obok niego. „Auto” to bieżąca gałąź razem z jej odpowiednikiem na serwerze, a „All” wszystkie gałęzie i tagi. Możesz też wybrać jedną gałąź z listy. `Enter` na nagłówku zwija całą sekcję.

### Co można zrobić z commitem

Wybierz commit w historii i naciśnij `Spację`. Myszą: prawy przycisk albo `…` w wybranym wierszu.

| Pozycja | Co się stanie |
|---|---|
| `Checkout (Detached)` | pliki wrócą do stanu z tego commita; żeby wrócić, [przełącz się na gałąź](#gałęzie) |
| `Create Branch...` | powstanie gałąź, która zaczyna się w tym commicie |
| `Create Tag...` | powstanie tag; opis można pominąć klawiszem `Enter` |
| `Cherry Pick` | zmiany z tego commita zostaną powtórzone na bieżącej gałęzi jako nowy commit |
| `Revert Commit` | powstanie nowy commit, który odwraca zmiany z tego; historia zostaje bez zmian |
| `Undo Last Commit` | tylko najnowszy: commit zniknie, jego zmiany zostaną w plikach, a opis wróci do pola |
| `Reset to Commit...` | gałąź wróci do tego commita, a nowsze z niej znikną; program zapyta, co z ich zmianami |
| `Compare with Remote`, `Compare with...` | nad historią pojawi się lista plików, którymi ten commit różni się od gałęzi na serwerze albo od wybranej gałęzi lub tagu; `Delete` lub `Backspace` ją zamyka |
| `Copy Commit ID`, `Copy Commit Message` | identyfikator albo opis trafi do schowka |

- **Jak skopiować commit z innej gałęzi (cherry-pick):** przełącz się na gałąź, do której ma trafić, w historii wybierz „All” albo tamtą gałąź, zaznacz commit, naciśnij `Spację` i wybierz „Cherry Pick”.
- **`Revert` czy `Reset`?** Gdy commit jest już na serwerze, użyj „Revert Commit”. „Undo Last Commit” i „Reset to Commit...” zmieniają historię, więc nadają się do commitów, których jeszcze nie wysłano. Wysłane wrócą przy następnym pobraniu.
- **Pytanie przy resecie:** `Keep Changes` zostawia zmiany z nowszych commitów w plikach, wybrane do commita. `Discard Changes` je usuwa. Twoich niezatwierdzonych zmian program w żadnym przypadku nie nadpisze.
- **Commit, który łączy gałęzie (merge):** przy `Revert` i `Cherry Pick` program zapyta o zgodę, bo obejmują wtedy wszystko, co wniosło scalenie.
- **Konflikt** rozwiązujesz [tak samo jak przy pobieraniu](#gdy-jest-konflikt).
- Z palety (`F1`) działają też „Git: Revert Commit...”, „Git: Cherry Pick...”, „Git: Reset to Commit...”, „Git: Undo Last Commit” i „Git: Create Tag...”. Gdy w historii nie jest wybrany żaden commit, trzy pierwsze pytają o jego identyfikator.

### Historia jednego pliku

Pod drzewem plików w eksploratorze jest zwinięta sekcja „Timeline”. Pokazuje commity, które zmieniły otwarty plik, także sprzed zmiany jego nazwy.

1. Otwórz plik, naciśnij `F1`, wpisz `timeline` i naciśnij `Enter`. Dla pliku, który nie jest otwarty: prawy przycisk w eksploratorze i „Open Timeline”.
2. Strzałkami wybierz commit i naciśnij `Spację`, żeby zobaczyć, co zmienił w tym pliku. `Enter` przechodzi do zmian.

Do sekcji prowadzi też strzałka w dół z ostatniego pliku w drzewie. `Enter` na nagłówku ją zwija i rozwija.

### Gałęzie

Bieżącą gałąź widać na dole okna, na pasku stanu, przy znaku `⎇`. Żeby ją zmienić:

1. Naciśnij `F1`, wpisz `checkout` i naciśnij `Enter`. Myszą wystarczy kliknąć nazwę gałęzi na dole.
2. Wpisz początek nazwy albo wybierz gałąź strzałkami. Na liście są gałęzie z tego komputera, z serwera („remote branches”) i tagi, od ostatnio zmienionych.
3. Naciśnij `Enter`. Otwarte pliki pokażą treść z tej gałęzi.

Żeby **utworzyć nową gałąź**, na tej samej liście wpisz jej nazwę i wybierz „+ Create new branch...”. Powstaje w bieżącym miejscu. „+ Create new branch from...” pyta najpierw, od której gałęzi zacząć.

Żeby **usunąć gałąź**, naciśnij `F1` i wybierz „Git: Delete Branch...”. Gdy zniknęłyby z nią commity, których nie ma nigdzie indziej, program zapyta.

**Masz niezatwierdzone zmiany w plikach, które różnią się na drugiej gałęzi?** Program zapyta, co z nimi zrobić:

| Przycisk | Co się stanie |
|---|---|
| `Stash & Checkout` | zmiany zostaną schowane na później; przywraca je `F1` i „Git: Pop Latest Stash” |
| `Migrate` | zmiany przejdą na drugą gałąź |
| `Force Checkout` | zmiany znikną **na stałe**; program zapyta jeszcze raz |
| `Cancel` | nic się nie zmieni |

### Pobieranie i wysyłanie (pull i push)

Obok gałęzi na pasku stanu widać połączenie z serwerem, np. GitLabem:

| Znak | Znaczenie |
|---|---|
| `↻` | tu i na serwerze jest to samo |
| `↻ 1↓ 2↑` | 1 commit czeka do pobrania, 2 do wysłania |
| `⇡ Publish` | gałęzi nie ma jeszcze na serwerze |

Najprościej jest **pobrać i wysłać naraz**: kliknij ten znak albo naciśnij `F1`, wpisz `git sync` i naciśnij `Enter`. Po commicie to samo robi przycisk nad listą zmian: „↻ Sync Changes”, a dla nowej gałęzi „⇡ Publish Branch”.

Osobno działają, też z palety (`F1`):

| Polecenie | Działanie |
|---|---|
| „Git: Fetch” | sprawdź, co nowego na serwerze; pliki się nie zmieniają |
| „Git: Pull” | pobierz commity |
| „Git: Pull (Rebase)” | pobierz commity, a swoje umieść za nimi |
| „Git: Push” | wyślij swoje commity |
| „Git: Publish Branch...” | wyślij nową gałąź |

- **Liczba do pobrania pochodzi z ostatniego sprawdzenia.** Program sam nie łączy się z serwerem, więc najpierw użyj „Git: Fetch”.
- **Pobieranie i wysyłanie trwa w tle.** Na dole widać wtedy „Syncing...”, a Ty możesz dalej pisać.
- **„have new commits”**: commity są i u Ciebie, i na serwerze. `Merge` łączy je dodatkowym commitem, a `Rebase` umieszcza Twoje za tymi z serwera.

### Hasło, token i klucz SSH

Gdy serwer o coś zapyta, u góry okna pojawi się pole. Wpisz odpowiedź i naciśnij `Enter`. `Escape` przerywa pobieranie lub wysyłanie.

- **Hasła i tokenu nie widać**: zamiast znaków są kropki. Nie da się ich też skopiować.
- **GitLab i GitHub** zwykle nie przyjmują hasła do konta. W pole hasła wklej token dostępu.
- **Program niczego nie zapamiętuje.** Żeby nie wpisywać hasła za każdym razem, użyj `ssh-agent` albo ustawienia Gita `credential.helper`. Na Macu Git zwykle sam zapisuje hasło w pęku kluczy.
- **Pierwsze połączenie przez SSH** wymaga zgody: porównaj odcisk („fingerprint”) z podanym przez administratora serwera, strzałką wybierz „yes” i naciśnij `Enter`. Sam `Enter` oznacza „no”.

### Gdy jest konflikt

Ten sam fragment zmieniono w dwóch miejscach, np. u Ciebie i na serwerze. Program powie „There are merge conflicts”, a przy gałęzi pojawi się „(Merging)”, „(Rebasing)”, „(Cherry-picking)” albo „(Reverting)”.

1. Otwórz widok Gita: `Ctrl+K G`. Pliki z konfliktem są w grupie „Merge Changes” i mają `!`.
2. Otwórz plik przez `Enter`. Twoja wersja i ta druga są między znakami `<<<<<<<`, `=======` i `>>>>>>>`. Zostaw właściwą treść, a te znaki usuń.
3. Zapisz plik (`Ctrl+S`), wróć na listę i naciśnij `+`.
4. Gdy wszystkie pliki są gotowe:
   - przy „(Merging)” wpisz opis i zrób commit,
   - w pozostałych przypadkach naciśnij przycisk „✓ Continue”. Opis jest już gotowy. Przy „(Rebasing)” następny commit też może mieć konflikt.

Żeby zrezygnować i wrócić do poprzedniego stanu, naciśnij `F1`, wpisz `git abort` i naciśnij `Enter`. Paleta pokazuje tylko to polecenie, które przerywa trwające działanie, np. „Git: Abort Merge”.

### Więcej miejsca na porównanie

Naciśnij `Ctrl+B` albo kliknij ikonę `⎇`: pasek boczny się schowa, a obie kolumny się poszerzą. Pasek wróci, gdy:

- naciśniesz `Ctrl+B`,
- **najedziesz myszą na jedną z ikon po lewej** i zatrzymasz na niej wskaźnik na chwilę. Kursor zostaje w porównaniu, więc możesz dalej pisać,
- klikniesz ikonę.

## Terminal

| Skrót | Działanie |
|---|---|
| `Ctrl+J`, ``Ctrl+` ``\* | otwórz terminal lub wróć do niego, np. po otwarciu pliku; z terminala: ukryj go, powłoka działa dalej |
| `Ctrl+Shift+J`\*, ``Ctrl+Shift+` ``\* | kolejny terminal; bez rozszerzonych klawiszy: `F1` i „Create New Terminal” |
| `Ctrl+Shift+W`\* | zakończ powłokę razem z działającym programem i zamknij jej kartę; po ostatniej znika panel. Bez rozszerzonych klawiszy: `exit` albo `F1` i „Kill the Active Terminal Instance” |
| `Ctrl+]`, `Ctrl+[`\* | następny, poprzedni terminal |
| `Ctrl+Shift+[`\*, `Ctrl+Shift+]`\* albo `Shift+PageUp`, `Shift+PageDown` | przewiń o stronę |
| `Ctrl+Shift+↑`, `Ctrl+Shift+↓` | przewiń o wiersz |
| `Shift+Home`, `Shift+End` | początek, koniec przewiniętej treści |
| `Ctrl+C`, `Ctrl+Shift+C`\* | kopiuj zaznaczony tekst; bez zaznaczenia `Ctrl+C` przerywa program |
| `Escape` | usuń zaznaczenie |
| `Ctrl+Shift+V`\* | wklej tekst skopiowany w programie; tekst z komputera wkleja skrót terminala |

Z palety (`F1`): „Toggle Maximized Panel” powiększa panel na całą wysokość, „Terminal: Clear” czyści treść, a „Terminal: Select All” zaznacza całą.

Pozostałe klawisze trafiają do powłoki, np. `Ctrl+C`, `Ctrl+D` (koniec wejścia), `Ctrl+W` (usuń słowo) czy `Ctrl+R`. Wyjątki są te same co w VS Code, m.in. `F1`, `F6`, `Ctrl+P`, `Ctrl+E`, `Ctrl+J`, `Ctrl+K` i `Ctrl+Q`. Skrót zaczęty od `Ctrl+K` trafia do programu w całości.

## Pliki i karty

| Skrót | Działanie |
|---|---|
| `Ctrl+P`, `Ctrl+E` | otwórz plik po nazwie |
| `Ctrl+N`, `Ctrl+O` | nowy plik, otwórz plik lub katalog ([menu File](#menu-file)) |
| `Ctrl+S`, `Ctrl+K S` | zapisz, zapisz wszystko |
| `Ctrl+W` | zamknij kartę pliku; nie działa z terminala |
| `Ctrl+K W` | zamknij wszystkie karty; o niezapisane pliki program zapyta |
| `Ctrl+K U` | zamknij karty bez niezapisanych zmian |
| `Ctrl+K P` | kopiuj pełną ścieżkę otwartego pliku |
| `Ctrl+]`, `Ctrl+PageDown` | następna karta |
| `Ctrl+[`\*, `Ctrl+PageUp` | poprzednia karta |
| `Alt+1`…`Alt+9` | karta o tym numerze |
| `Ctrl+K Shift+←`, `Ctrl+K Shift+→` | przesuń kartę w lewo, w prawo; także `Ctrl+Shift+PageUp`, `Ctrl+Shift+PageDown` |
| `Ctrl+Q` | zakończ |

Z palety (`F1`): „Close Other Editors in Group” zostawia tylko aktywną kartę, a „Close Editors to the Right in Group” zamyka karty na prawo od niej.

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
| `Ctrl+Shift+J`\* w tym widoku albo przycisk `…` | pokaż lub ukryj pola „files to include” i „files to exclude” |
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
| `Ctrl+C` | kopiuj trafienie, a na pliku wszystkie jego trafienia; całą listę kopiuje „Search: Copy All” z palety |
| `Ctrl+Alt+C` na pliku | kopiuj jego ścieżkę |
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
| `Ctrl+Z` | cofnij; wraca też zaznaczenie, a widok przewija się do miejsca zmiany |
| `Ctrl+Y`, `Ctrl+Shift+Z`\* | ponów |
| `Ctrl+Backspace`\*, `Ctrl+Delete` | usuń słowo przed kursorem, za kursorem |
| `Alt+↑`, `Alt+↓` | przesuń wiersz |
| `Ctrl+Shift+Alt+↑`, `Ctrl+Shift+Alt+↓` | powiel wiersz |
| `Shift+Alt+→`, `Shift+Alt+←` | rozszerz, zmniejsz zaznaczenie |
| `Shift+Alt+↑`, `Shift+Alt+↓` | dodaj [kursor](#kilka-kursorów-naraz) wyżej, niżej |
| `Shift+Alt+I` | kursor na końcu każdego zaznaczonego wiersza |
| `Ctrl+K D` | zaznacz słowo, a potem [kolejne takie same](#kilka-kursorów-naraz) |
| `Ctrl+K Ctrl+D` | pomiń ostatnio zaznaczone słowo i zaznacz następne |
| `Ctrl+Shift+L`\* | zaznacz wszystkie takie same słowa |
| `Ctrl+D`, `Ctrl+Shift+K`\* | usuń wiersz z kursorem albo wszystkie zaznaczone; `Ctrl+D` działa tylko w pliku, nie w polach tekstowych |
| `Ctrl+Enter`\*, `Ctrl+Shift+Enter`\* | nowy wiersz poniżej, powyżej |
| `Tab`, `Shift+Tab` | zwiększ, zmniejsz wcięcie zaznaczonych wierszy |
| `Ctrl+/` | dodaj lub usuń komentarz wiersza |
| `Ctrl+Shift+A`\* | komentarz blokowy |
| `Ctrl+K Ctrl+C`, `Ctrl+K Ctrl+U` | dodaj komentarz, usuń komentarz |
| `Ctrl+K Ctrl+X` | usuń spacje z końców wierszy |
