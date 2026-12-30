# Różnice względem VS Code

Świadome odstępstwa i ich powody.

## Skróty

Na każdym systemie obowiązują skróty z Linuksa, bo terminal nie przekazuje klawisza `Cmd`. Każdy z nich można zmienić: [Własne skróty](keymap.md#własne-skróty).

| Skrót | VS Code | term-code | Powód |
|---|---|---|---|
| `Ctrl+Shift+[`, `Ctrl+Shift+]` | zwinięcie i rozwinięcie kodu | strona w górę, strona w dół | klawiatura Apple nie ma osobnych PageUp i PageDown |
| `Ctrl+]`, `Ctrl+[` | zwiększenie i zmniejszenie wcięcia wiersza | następna i poprzednia karta | `Ctrl+PageDown` i `Ctrl+PageUp` wymagają brakujących klawiszy; wcięcie zmieniają `Tab` i `Shift+Tab` |
| `Ctrl+J` | pokazuje lub ukrywa panel | otwiera terminal, wraca do niego, a z terminala ukrywa panel | jeden skrót, który działa w każdym terminalu, wystarcza do pracy z terminalem i plikami |
| `Ctrl+Shift+J` poza wyszukiwaniem | brak | kolejny terminal | leży obok `Ctrl+J`; ``Ctrl+Shift+` `` też działa |
| `Ctrl+D` w pliku | zaznacza następne wystąpienie | usuwa wiersz | życzenie autora; `Ctrl+Shift+K` nie dociera z klasycznych terminali, a następne wystąpienie zaznacza `Ctrl+K D` |
| `Ctrl+K D` | porównuje plik z zapisaną wersją | zaznacza następne wystąpienie | życzenie autora; `Ctrl+D` usuwa wiersz, a porównywania z zapisaną wersją jeszcze nie ma |
| `Ctrl+Shift+W` w terminalu | zamyka okno programu | kończy powłokę i zamyka jej kartę | życzenie autora; `Ctrl+W` w powłoce usuwa słowo |
| `Ctrl+C` w terminalu z zaznaczonym tekstem | na Linuksie przerywa program, na Windows kopiuje | kopiuje i usuwa zaznaczenie; następny przerywa program | klasyczny terminal nie odróżnia `Ctrl+Shift+C` od `Ctrl+C` |
| `Ctrl+]`, `Ctrl+[` w terminalu | trafiają do powłoki | następny i poprzedni terminal | tak samo jak karty edytora; `Ctrl+PageDown` wymaga brakującego klawisza |
| `Ctrl+K N`, `Ctrl+K Shift+N` | brak | nowy plik i nowy katalog w eksploratorze | VS Code ma te polecenia tylko pod myszą |
| `Ctrl+K H` | brak | pokazuje historię commitów | VS Code nie ma do niej skrótu; ten działa w każdym terminalu |
| `Ctrl+K G` | brak | pokazuje „Source Control” | skrót z VS Code, `Ctrl+Shift+G`, też działa, ale klasyczny terminal go nie przekazuje |
| `+`, `=`, `-`, `Delete` i `Backspace` na liście zmian Gita | brak | wybierają do commita, wycofują i odrzucają zmiany | VS Code ma te działania tylko pod myszą |
| `F7`, `Shift+F7` w porównaniu | otwierają podgląd zmian dla czytników ekranu | następna i poprzednia zmiana | skrót z VS Code, `Alt+F5`, też działa, ale na klawiaturze Apple wymaga kilku klawiszy naraz |
| `Ctrl+K Shift+←`, `Ctrl+K Shift+→` | brak | przesuwają kartę | skrót z VS Code, `Ctrl+Shift+PageUp` i `Ctrl+Shift+PageDown`, też działa, ale wymaga brakujących klawiszy, a część terminali go przejmuje |
| `Ctrl+O` | na Linuksie otwiera tylko plik, a na macOS plik lub katalog | plik lub katalog | życzenie autora; jeden skrót wystarcza |
| `F10` | krok przy debugowaniu; menu otwiera sam `Alt` | menu File, a z niego strzałkami w bok Edit i Selection | terminal nie przekazuje samego `Alt`, a `Alt+F` na Macu często wpisuje znak |
| `Backspace` w eksploratorze | brak | usuwa plik, po potwierdzeniu | klawiatura Apple nie ma osobnego Delete |
| `Ctrl+P` na otwartej liście plików | wybiera, a puszczenie `Ctrl` otwiera | wybiera następny, a otwiera `Enter` | terminal nie przekazuje puszczenia klawisza |

``Ctrl+` `` klasyczny terminal wysyła tak samo jak `Ctrl+Spacja`, dlatego terminal otwiera zawsze działający `Ctrl+J`.

`Ctrl+Shift+P`, `Ctrl+Shift+F`, `Ctrl+Shift+H` i `Shift+Enter` w oknie szukania docierają tylko z terminali z rozszerzonymi klawiszami (niżej). Zawsze działają `F1`, a w nim „Find in Files” i „Replace in Files”, oraz `Shift+F3`.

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
| Menu | tylko „File”, „Edit” i „Selection”; w „File” są też „New Folder”, „Rename” i „Delete Permanently” | pozostałe menu jeszcze niezrobione; te trzy pozycje VS Code ma tylko pod prawym przyciskiem myszy |
| Menu „Edit”: „Cut”, „Copy” i „Paste” | dotyczą tego, co ma fokus, także plików w eksploratorze; bez niczego do skopiowania są niedostępne | w VS Code są zawsze dostępne, ale „Cut” i „Copy” nie działają na plikach z eksploratora |
| Menu „Edit”: „Emmet: Expand Abbreviation” | brak | Emmet to rozszerzenie wbudowane w VS Code, a program jeszcze nie uruchamia rozszerzeń |
| Menu „Selection”: klawisz do dodawania kursora | na każdym systemie `Alt` albo `Ctrl` | na Macu VS Code proponuje `Cmd`, którego terminal nie przekazuje |
| Menu „Selection”: „Select All” w terminalu | zaznacza treść terminala | dotyczy miejsca z fokusem, tak jak „Copy” i „Paste” z menu „Edit” |
| Menu pod prawym przyciskiem | tylko pozycje, które program już obsługuje; paski aktywności, tytułu i stanu nie mają menu | w VS Code wybiera się tam głównie, co ma być widać, a tego jeszcze nie ma |
| „Copy Relative Path” na głównym katalogu | niedostępne | VS Code kopiuje wtedy pusty tekst |
| „Open in Integrated Terminal” | także w palecie | każde polecenie ma działać bez myszy; VS Code ma je tylko w menu |
| Zamykanie kilku kart naraz | karta znika od razu po odpowiedzi na pytanie o jej zmiany | VS Code zamyka karty dopiero po ostatniej odpowiedzi, a po „Don't Save” i późniejszym „Cancel” odrzuca zmiany w karcie, która zostaje |
| Mysz: wskazywanie bez klikania | otwiera tylko schowany pasek boczny, po zatrzymaniu na ikonie; poza tym nic nie podświetla i nie pokazuje dymków | życzenie autora; każdy ruch myszy obciążałby łącze SSH, więc program prosi o nie terminal tylko przy schowanym pasku |
| Mysz: przeciąganie | zaznacza tekst oraz przenosi pliki w eksploratorze i karty na pasku; nie przenosi tekstu, nie otwiera plików upuszczonych na edytor i nie zmienia rozmiaru paneli | jeszcze niezrobione |
| Przeciąganie pliku | dokąd trafi, mówi też pasek stanu | terminal nie pokaże nazwy przy wskaźniku, a przy małej liczbie kolorów podświetlenie słabo widać |
| Pytanie po upuszczeniu pliku | „Move, Don't Ask Again” jako osobny przycisk | w oknie terminala nie ma pola wyboru, które VS Code pokazuje obok przycisków |
| Przeciąganie karty | karta zajmuje miejsce tej, na którą ją upuszczono | VS Code patrzy, na którą połowę karty; w terminalu karta ma tylko kilka znaków |
| Kopiowanie i przenoszenie plików | jedna pozycja naraz, bez cofania; wklejony plik się nie otwiera | zaznaczania wielu pozycji i cofania jeszcze nie ma; bez kart podglądu każdy wklejony plik zostawiałby otwartą kartę |
| Wklejenie wyciętego pliku, gdy nazwa jest zajęta | pyta, czy zastąpić albo połączyć katalogi, tak samo jak po przeciągnięciu | VS Code pokazuje wtedy tylko błąd |
| Kopiowanie plików przeciąganiem z `Ctrl` | brak; `Ctrl+C` i `Ctrl+V` działają | w iTerm2 `Ctrl` z kliknięciem to prawy przycisk |
| Kopia pliku lub katalogu | pojawia się dopiero w całości; katalogu z potokiem lub gniazdem nie kopiuje | VS Code po błędzie zostawia niepełną kopię, a na potoku zawiesiłby serwer |
| Kopia programu z bitem `setuid` lub `setgid` | traci ten bit | kopia należy do Ciebie, więc inni uruchamialiby ją z Twoimi uprawnieniami |
| Przenoszenie na inny dysk | kopiuje dowiązania jako dowiązania, a źródło usuwa w miejscu | VS Code kopiuje to, na co wskazują, gubi zerwane, a źródło przenosi do wspólnego `/tmp` |
| Mysz: kliknięcie pliku w eksploratorze | otwiera go na stałej karcie | nie ma jeszcze kart podglądu, które VS Code zastępuje następnym plikiem |
| Mysz: kliknięcie znaku w edytorze | kursor staje przed tym znakiem | terminal podaje komórkę, a nie jej połowę |
| „Open Recent” i praca z kilkoma katalogami naraz | brak | jeszcze niezrobione |
| Okna „Open” i „Save As” | ścieżka w polu, a pod nią lista | to okno VS Code do pracy zdalnej; systemowe wymaga środowiska graficznego |
| Katalog, od którego zaczyna okno „Open” | nadrzędny wobec otwartego | tam zwykle leżą inne repozytoria; VS Code zaczyna od ostatniego pliku, ale pliki z projektu szybciej otwiera `Ctrl+P` |
| Usuwanie plików | na stałe, bez kosza i cofania, zawsze po pytaniu | serwer nie ma kosza; tak samo robi VS Code przy pracy zdalnej |
| Usuwanie katalogu | od razu, w miejscu | VS Code przenosi go do `/tmp` i kasuje w tle: na wspólnym serwerze treść byłaby tam widoczna, a po zakończeniu programu zostałaby na dysku |
| Zmiana katalogu | terminale działają dalej, a nowe startują w nowym katalogu | zamknięcie przerwałoby uruchomione w nich programy |
| Zmiana nazwy lub przeniesienie otwartego pliku | zachowuje niezapisane zmiany, ale czyści historię cofania | VS Code łączy tę historię z położeniem pliku |
| Wpisywanie nazwy w eksploratorze | przejście w inne miejsce rezygnuje ze zmiany | VS Code zatwierdza wtedy nazwę, a skrótem klawiszowym łatwo wyjść z pola przypadkiem |
| `↑` z pierwszej pozycji eksploratora | zaznacza cały katalog, tak jak kliknięcie pustego miejsca | w VS Code działa tylko kliknięcie |
| Karta pliku bez nazwy | zawsze „Untitled-1” | VS Code pokazuje na niej początek treści; jeszcze niezrobione |
| Schowek | `Ctrl+V` wkleja tekst skopiowany w programie; tekst z komputera wkleja skrót terminala | program nie odczytuje schowka użytkownika |
| Okno szukania | zajmuje wiersz nad treścią, zamiast ją przykrywać | w wąskim terminalu zasłaniałoby trafienia |
| Pole szukania | jeden wiersz, bez historii pod strzałkami | jeszcze niezrobione; nowy wiersz znajdzie `\n` w wyrażeniu regularnym |
| Terminal | karty terminali są w nagłówku panelu; bez podziału na okna, linków i integracji z powłoką | jeszcze niezrobione |
| Zaznaczanie w terminalu | obejmuje też komórkę pod wskaźnikiem | bez tego nie dałoby się zaznaczyć ostatniej kolumny |
| Powłoka w terminalu | nie widzi zmiennych Twojego terminala, np. `TMUX` | działa w innym terminalu, więc programy dostałyby błędne informacje |
| Koniec programu | kończy też powłoki i to, co w nich działa; zadania w tle (`&`) zależą od powłoki, jak przy zamknięciu każdego terminala | serwer kończy się razem z klientem |
| Szukanie w projekcie | wyniki jako lista plików, bez drzewa katalogów, edytora wyników i szukania tylko w otwartych plikach | jeszcze niezrobione |
| Strzałki w polach szukania w projekcie | przechodzą do następnego pola i do wyników | pola mają jeden wiersz, a `Ctrl` ze strzałkami przechwytuje macOS |
| Podgląd zamiany w projekcie | na liście wyników, bez porównania plików obok siebie | jeszcze niezrobione |
| Zamiana w plikach, które nie są otwarte | nie można jej cofnąć; program o tym uprzedza | VS Code cofa ją dla wielu plików naraz, a u nas cofanie działa w karcie |
| Zamiana po zmianie pliku na dysku | pomija miejsca, których treść się zmieniła, i podaje ich liczbę | bezpieczeństwo: na serwerze pliki zmieniają też inni |
| Zaufanie do katalogu (Workspace Trust) | program pyta dopiero przy otwarciu widoku Gita lub poleceniu Gita, a bez zgody nie działa tylko Git | nic innego nie uruchamia dziś programów z otwartego katalogu; zgodę cofa usunięcie wpisu z `~/.term-code/trusted-folders.json` |
| Git: zakres | zmiany, commit, historia, gałęzie, `fetch`, `pull` i `push`; bez listy `stash`, scalania i zmiany nazwy gałęzi, usuwania ich na serwerze, usuwania tagów, dodawania serwerów, zakładania repozytorium i kilku repozytoriów naraz | jeszcze niezrobione; te rzeczy zrobisz w terminalu |
| Git: lista przy przycisku „Commit” | „Commit & Push”, „Commit (Amend)”, „Create New Branch & Commit”, „Commit & Force Push” i „Amend & Force Push”; bez „Commit & Sync” | zestaw wybrał autor; trzech z tych pozycji VS Code nie ma |
| Git: lista przy „Sync Changes” i „Publish Branch” | taka sama jak przy „Commit” | zaraz po commicie najłatwiej zauważyć, że trzeba go poprawić |
| Git: „Commit (Amend)” bez wybranych zmian | program pyta, czy dołączyć wszystkie; gdy nie ma żadnych, prosi o nowy opis | VS Code bez pytania pomija niewybrane zmiany, więc commit zostałby taki sam |
| Git: wymuszone wysłanie | zawsze za zgodą, z nazwą zastępowanej gałęzi; bez „Don't Ask Again” | VS Code domyślnie je blokuje, a włącza się je w ustawieniach, których program nie obsługuje |
| Git: gałąź na pasku stanu | bez `*` i `+`, które oznaczają zmiany w plikach | wymagałoby to sprawdzania całego repozytorium co kilka sekund, także gdy listy zmian nie widać |
| Git: lista gałęzi | ostatni commit w tym samym wierszu, a dokładnie wpisana nazwa jest od razu wybrana | wiersz listy ma jedną linię; w VS Code pierwsza bywa gałąź o podobnej nazwie |
| Git: przełączenie, które nadpisałoby zmiany | pyta także o pliki, których Git nie śledzi; `Force Checkout` odrzuca tylko to, co przeszkadza | VS Code pokazuje wtedy błąd Gita, a `Force Checkout` odrzuca wszystkie zmiany w repozytorium |
| Git: chowanie zmian przy przełączaniu | bez pytania o opis; gdy przełączyć się nie da, zmiany od razu wracają | mniej kroków; w VS Code zostałyby schowane |
| Git: commity po obu stronach | program pyta, czy scalić, czy zrobić rebase | VS Code pokazuje błąd Gita, który każe zmienić ustawienia |
| Git: tagi przy `pull` | tylko te, które dotyczą pobranych commitów, jak w samym Gicie | VS Code pobiera wszystkie i przerywa, gdy któryś przesunięto na serwerze |
| Git: menu „…” w widoku | brak; polecenia są w palecie (`F1`) | jeszcze niezrobione |
| Git: odświeżanie listy | co kilka sekund, i tylko gdy ją lub porównanie widać; w dużym repozytorium rzadziej | VS Code śledzi wszystkie katalogi, co na serwerze zajmuje dużo zasobów systemu |
| Git: zgoda na połączenie z nowym serwerem SSH | na początku zaznaczone jest „no”, a pytanie zawiera cały tekst z SSH | pytanie pojawia się w trakcie pracy, więc przypadkowy `Enter` nie może oznaczać zgody |
| Git: hasło klucza GPG | Git nie zapyta o nie; commit podpisywany takim kluczem udaje się wtedy, gdy hasło pamięta agent | GPG pyta własnym programem na ekranie zajętym przez edytor |
| Git: nazwy plików z ukośnikiem wstecznym | działania na takim pliku są odrzucane | VS Code zamienia ten znak na `/` i zmieniłby inny plik |
| Git: wycofanie z commita pliku o nowej nazwie | wycofuje też usunięcie starej | w VS Code stara nazwa zostaje na liście jako usunięta |
| Git: odwracanie commita i reset | „Revert Commit” i „Reset to Commit...” w menu commita i w palecie | życzenie autora; VS Code ich nie ma |
| Git: menu commita | otwiera je też `Spacja` i `…` w wierszu; jest w nim także „Undo Last Commit” | menu nie może zależeć od prawego przycisku myszy |
| Git: pliki commita | pod commitem na liście, a każdy otwiera się osobno | VS Code pokazuje wszystkie naraz w jednym edytorze, którego jeszcze nie ma |
| Git: opis commita | pod rozwiniętym commitem, do 8 wierszy; cały kopiuje „Copy Commit Message” | VS Code pokazuje go w dymku pod wskaźnikiem myszy |
| Git: wynik „Compare with...” | lista plików nad historią | jak wyżej: VS Code otwiera edytor wielu plików |
| Git: zakres historii | „Auto”, „All” albo jedna gałąź; bez wierszy „Incoming Changes” i „Outgoing Changes” oraz „Compare with Merge Base” | jeszcze niezrobione; liczbę commitów do pobrania i wysłania pokazuje pasek stanu |
| Git: długość historii | do 5000 commitów | układ grafu liczy się po każdej zmianie od początku |
| Git: etykiety w historii | wszystkie gałęzie i tagi: pierwsza z nazwą, pozostałe jako liczba | VS Code domyślnie ukrywa te spoza wybranego zakresu, więc nie byłoby widać np. nowego tagu |
| Git: cherry-pick commita scalającego | program pyta i bierze wszystkie zmiany, które wniósł | VS Code pokazuje błąd Gita |
| Git: „Undo Last Commit” | opis wraca do pola tylko wtedy, gdy jest ono puste | VS Code zastępuje to, co już wpisano |
| Git: „Open File” na pliku z historii | otwiera plik z dysku | karta z samą dawną wersją jest jeszcze niezrobiona; dawną wersję pokazuje porównanie |
| Historia pliku („Timeline”) | tylko commity otwartego pliku; bez zmian niezatwierdzonych, historii katalogu i kopii lokalnych; widać ją, gdy ufasz repozytorium | jeszcze niezrobione; zmiany niezatwierdzone pokazuje „Git: Open Changes” |
| Konflikty Gita | plik otwiera się ze znacznikami, bez edytora scalania | jeszcze niezrobione |
| Porównanie plików | zawsze obok siebie | życzenie autora; VS Code w wąskim oknie pokazuje zmiany jedna pod drugą |
| Porównanie: zmiany samych odstępów | widoczne | VS Code je domyślnie pomija i ma do tego przycisk, którego jeszcze nie ma |
| Porównanie: bardzo różne pliki | po 0,3 s kończy z mniej dokładnym wynikiem | VS Code liczy w osobnym wątku do 5 s; u nas wstrzymałoby to klawiaturę |
| Zmiany Gita w eksploratorze i przy numerach wierszy | brak | jeszcze niezrobione |
| Pliki większe niż 50 MB | szukanie w projekcie je pomija | program ich nie otwiera, a długi wiersz musiałby zmieścić się w pamięci |
| Czas szukania w projekcie | najwyżej 5 minut; potem wyniki są niepełne i program to mówi | katalogiem może być nawet `/` |
| Szybkie otwieranie | tylko pliki, bez symboli (`@`, `#`) i samego `:` | symbole wymagają rozszerzeń językowych, czyli kolejnego etapu |
| Bardzo duże katalogi | szybkie otwieranie przeszukuje do 300 tys. plików i mówi, gdy lista jest niepełna; pełna ścieżka działa zawsze | lista jest w pamięci serwera, a katalogiem może być nawet `/` |
| Edytor skrótów: działania | spacja i prawy przycisk otwierają tę samą listę zamiast menu | jedno miejsce dla klawiatury i myszy |
| Edytor skrótów: `↓`, `↑` i `Enter` w polu szukania | przechodzą na listę i z powrotem | `Ctrl+↓` przechwytuje macOS |
| Edytor skrótów: warunek „when” | osobne pole, bez podpowiadania nazw | podpowiedzi czekają na kolejny etap |
| Edytor skrótów: okno nagrywania | wymienia nazwy poleceń z tym samym skrótem, a nie tylko ich liczbę | liczby nie da się kliknąć, żeby je zobaczyć |
| Błędy w `keybindings.json` | opisuje je powiadomienie po zapisaniu; poprawne wpisy działają | nie ma jeszcze podkreślania błędów w JSON |
| Skrót z samego modyfikatora, np. `shift shift` | niedostępny | terminal nie przekazuje naciśnięcia samego `Shift` |
| Historia poleceń i opcje szukania | pamiętane do końca programu | jeszcze niezrobione |
| Kodowanie plików | tylko UTF-8; innych plików nie otwiera | zapis zmieniłby ich treść |
| Ustawienia | tylko plik `settings.json`, bez ekranu z listą ustawień i bez podpowiadania nazw; `Ctrl+,` otwiera plik | jeszcze niezrobione; listę ma [Ustawienia](settings.md) |
| Ustawienia: błędy | powiadomienie z nazwą ustawienia i dozwolonymi wartościami; błędna wartość nie działa | nie ma jeszcze podkreślania błędów w JSON; VS Code część błędnych wartości po cichu poprawia |
| Ustawienia projektu | `git.confirmSync` i `explorer.confirmDragAndDrop` działają tylko z pliku użytkownika, a wzorce plików mają najwyżej 3 gwiazdki w jednej części ścieżki | bezpieczeństwo: cudze repozytorium nie może wyłączyć pytań o zgodę ani zatrzymać programu |
| Automatyczny zapis po konflikcie lub błędzie | czeka, aż zapiszesz plik sam | okno z pytaniem przerwałoby pisanie |
| Motywy | 10 wbudowanych; bez motywów z rozszerzeń, ikon plików i dopasowania do systemu | rozszerzenia to kolejny etap |
| Motywy o wysokim kontraście | zaznaczenie ma tło w kolorze ramki | VS Code rysuje ramkę, na którą w komórce terminala nie ma miejsca |
| Zaznaczony tekst w motywie, w którym byłby nieczytelny | biały albo czarny | w terminalu wiersz ma więcej kolorów niż w VS Code, a motyw nie dobiera ich do zaznaczenia |
| Terminal: `terminal.integrated.scrollback` | najwyżej 50000 wierszy | każdy terminal trzyma je w pamięci, a VS Code nie ma limitu |
