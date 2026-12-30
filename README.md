# term-code

Edytor kodu działający w całości w terminalu, w wyglądzie i obsłudze możliwie najbliższy VS Code. Powstaje na kodzie [Code - OSS](https://github.com/microsoft/vscode). Jest przeznaczony na serwery bez interfejsu graficznego i przeglądarki, np. bastion hosty.

Projekt nie jest produktem Microsoftu ani nie jest przez niego wspierany.

## Stan

Działa pierwsza część wersji lokalnej: menu File, Edit i Selection, eksplorator z tworzeniem, kopiowaniem, przenoszeniem, zmianą nazwy i usuwaniem plików, karty, edycja z kolorowaniem i poleceniami VS Code, zapis z ochroną przed utratą danych, paleta poleceń, szybkie otwieranie plików, szukanie i zamiana w pliku oraz w całym projekcie, terminal, ustawienia użytkownika i projektu z motywami kolorów i automatycznym zapisem, własne skróty klawiszowe, mysz oraz Git: lista zmian, porównanie obok siebie, commit (także z poprawieniem ostatniego i od razu z wysłaniem), historia z odwracaniem i kopiowaniem commitów, gałęzie, `pull` i `push`.

## Uruchomienie

Na serwerze najwygodniej użyć samodzielnej paczki, która działa po rozpakowaniu: bez roota, internetu i instalowania Node. Jest też obraz Docker. Oba sposoby krok po kroku: [docs/install.md](docs/install.md).

Ze źródeł:

```sh
make setup                 # raz: submoduł VS Code, Node i zależności
make run ARGS=~/projekt    # katalog albo plik; bez ARGS bieżący katalog
```

Bez `make`, po zbudowaniu: `.tools/node/bin/node out/cli.mjs ~/projekt`.

Wspierane systemy: Linux x64 i arm64 z glibc 2.28 lub nowszym oraz macOS 13.5 lub nowszy na Apple Silicon.

## Skróty

Obowiązują skróty VS Code dla Linuksa, także na Macu, bo terminal nie przekazuje `Cmd`. Najważniejsze są poniżej, pełna lista w [docs/keymap.md](docs/keymap.md), a różnice w [docs/differences.md](docs/differences.md).

| Skrót | Działanie |
|---|---|
| `F1` | paleta poleceń |
| `F10`, `Alt+F` | menu File: wszystkie działania na plikach i katalogach |
| `F10` i `→`, `Alt+E` | menu Edit: cofanie, schowek, szukanie i komentarze |
| `F10` i dwa razy `→`, `Alt+S` | menu Selection: zaznaczanie, powielanie i przesuwanie wierszy, kilka kursorów naraz |
| `Ctrl+O` | otwórz katalog, repozytorium albo plik |
| `Ctrl+N`, `Ctrl+K N`, `Ctrl+K Shift+N` | nowy plik bez nazwy, nowy plik w katalogu, nowy katalog |
| `F2`, `Delete` w eksploratorze | zmień nazwę, usuń na stałe po potwierdzeniu |
| `Ctrl+C`, `Ctrl+X`, `Ctrl+V` w eksploratorze | skopiuj, wytnij, wklej do zaznaczonego katalogu |
| `Ctrl+P` | otwórz plik po nazwie; `nazwa:12` przechodzi do wiersza |
| `Ctrl+F`, `Ctrl+H` | szukaj, zamień; `F3` i `Shift+F3` przechodzą między trafieniami |
| `Ctrl+Shift+F`, `Ctrl+Shift+H` | szukaj, zamień w projekcie; bez rozszerzonych klawiszy: `F1` i „Find in Files” |
| `F4`, `Shift+F4` | następne, poprzednie trafienie w projekcie |
| `Ctrl+K G` | Git: zmienione pliki; `+` wybiera do commita, `-` wycofuje, `Spacja` pokazuje zmiany; [jak zrobić commit](docs/keymap.md#jak-zrobić-commit), [poprawić go lub od razu wysłać](docs/keymap.md#inne-rodzaje-commita), [zmienić gałąź](docs/keymap.md#gałęzie), [pobrać i wysłać zmiany](docs/keymap.md#pobieranie-i-wysyłanie-pull-i-push) |
| `Ctrl+K H` | historia commitów; `Enter` pokazuje, co zmienił commit, a `Spacja`, [co można z nim zrobić](docs/keymap.md#co-można-zrobić-z-commitem): revert, cherry-pick, reset… |
| `F7`, `Shift+F7` | następna, poprzednia zmiana w porównaniu |
| `Tab`, `Spacja` przy szukaniu | przejdź do opcji, włącz lub wyłącz |
| `Ctrl+S`, `Ctrl+K S` | zapisz, zapisz wszystko |
| `Ctrl+W`, `Ctrl+Q` | zamknij kartę, zakończ |
| `Ctrl+]`, `Ctrl+[`, `Alt+1`…`Alt+9` | następna karta, poprzednia, karta o numerze |
| `Ctrl+K Shift+←`, `Ctrl+K Shift+→` | przesuń kartę w lewo, w prawo |
| `Ctrl+K Ctrl+S` | skróty klawiszowe: zmień, dodaj kolejny do tego samego polecenia, przywróć domyślny |
| `Ctrl+K Ctrl+T` | motyw kolorów |
| `F1` i „Open User Settings” | [ustawienia](docs/settings.md): wcięcia, automatyczny zapis, ukryte pliki i inne |
| `F6` | przejdź do następnej części okna: edytor, terminal, pasek boczny |
| `Ctrl+Shift+E` | przejdź do eksploratora i z powrotem |
| `Ctrl+B` | pokaż lub ukryj pasek boczny; ukryty otworzy też najechanie na ikonę po lewej |
| `Ctrl+J`, `Ctrl+Shift+J`, `Ctrl+Shift+W` | terminal: otwórz, wróć do niego lub ukryj; otwórz kolejny; zamknij |
| `Ctrl+D` | usuń wiersz w pliku |
| `Ctrl+K D` | zaznacz słowo, a potem kolejne takie same, żeby zmienić je naraz |
| `Ctrl+Shift+[`, `Ctrl+Shift+]` | strona w górę, strona w dół |
| `Enter`, `Spacja`, `←`, `→` w eksploratorze | otwórz, podejrzyj, zwiń, rozwiń |

W edytorze działają polecenia VS Code dotyczące kursora, słów, wierszy, wcięć i komentarzy.

Mysz działa jak w VS Code: klikanie, zaznaczanie, przeciąganie plików i kart, kółko i menu pod prawym przyciskiem, także w terminalu. W iTerm2 prawy przycisk trzeba raz [włączyć w ustawieniach](docs/keymap.md#menu-pod-prawym-przyciskiem). Szczegóły: [docs/keymap.md](docs/keymap.md#mysz), a osobno [jak zaznaczyć i skopiować tekst](docs/keymap.md#jak-zaznaczyć-i-skopiować-tekst) i [jak przenieść plik, katalog lub kartę](docs/keymap.md#jak-przenieść-plik-katalog-lub-kartę). To samo da się zrobić z klawiatury; wyjątkiem jest fragment tekstu w terminalu, bo tam klawiatura zaznacza tylko całość („Terminal: Select All”).

## Budowa

Klient (interfejs) i serwer (pliki, wyszukiwanie, terminal, Git) to dwa procesy połączone gniazdem Unix. Rozmawiają protokołem VS Code, dzięki czemu później klient połączy się też z serwerem na innym komputerze.

| Katalog | Zawartość |
|---|---|
| `src/cli` | uruchamianie programu i serwera |
| `src/client` | interfejs: terminal, edytor, okno |
| `src/server` | serwer VS Code ograniczony do potrzebnych usług |
| `src/shared` | umowa między klientem a serwerem, limity |
| `src/upstream` | jedyne miejsce, które importuje moduły VS Code |
| `lib/vscode` | źródła VS Code przypięte do wydania |
| `licenses` | licencje dołączanych programów, których nie ma w ich pakietach |
| `scripts` | instalacja Node, składanie paczek i ich testy |
| `.github` | zadania GitHub Actions |

Paczka to program z `out/`, Node, części natywne jednej platformy i licencje. Paczki dla wszystkich platform powstają z jednego buildu, a obraz Docker z tych samych paczek.

Na serwerze plików i tekstu w projekcie szuka `ripgrep`, ten sam co w VS Code. Pomija pliki z `.gitignore` i katalogi takie jak `node_modules`. W otwartych plikach szuka klient, więc wyniki obejmują też niezapisane zmiany.

Git to program `git` zainstalowany na serwerze. Uruchamia go warstwa poleceń z rozszerzenia Git z VS Code, a widok i działania są nasze.

## Bezpieczeństwo i dane

- Serwer słucha tylko na gnieździe Unix w prywatnym katalogu i wymaga jednorazowego tokenu. Nie otwiera portów i kończy się razem z klientem.
- Powłoka działa na serwerze, a jej sekwencje sterujące wykonuje emulator wewnątrz programu. Nie trafiają do Twojego terminala, więc program w panelu nie zmieni np. zawartości schowka. Zdarzenia myszy dostaje tylko wtedy, gdy sam o nie poprosi, i tylko z obszaru panelu.
- Treść plików trafia na ekran tylko po zamianie znaków sterujących na widoczne. Komunikaty bibliotek są wyciszone, dopóki program zajmuje ekran.
- Gita program uruchamia dopiero wtedy, gdy zaufasz repozytorium, bo jego ustawienia mogą wskazywać programy do wykonania. Zgody są w `~/.term-code/trusted-folders.json`. Git nie ma dostępu do Twojego terminala, więc ani on, ani skrypt uruchomiony przy commicie nie zapyta o nic wprost na ekranie.
- O hasła do serwerów Git i SSH pytają w oknie programu, przez gniazdo Unix w tym samym prywatnym katalogu. Pytać może tylko trwające polecenie Gita, które zna jednorazowy token. Haseł program nie pokazuje, nie zapisuje i nie umieszcza w dzienniku; zapamiętać je może sam Git, jeśli ma ustawiony `credential.helper`.
- Odrzucenie zmian w Gicie jest trwałe i zawsze wymaga potwierdzenia.
- Program nie zbiera telemetrii i sam nie łączy się z siecią. Z serwerem Gita łączy się tylko na Twoje polecenie.
- Usuwanie jest trwałe, bo serwer nie ma kosza, i zawsze wymaga potwierdzenia. Pliki znikają od razu, bez kopii w `/tmp`, a z dowiązania znika tylko ono.
- Kopiowanie niczego nie zastępuje, a kopia pojawia się dopiero w całości i bez bitów `setuid` i `setgid`. Przeniesienie nie zastępuje niczego bez pytania. Na inny dysk trafia najpierw pełna kopia, a dopiero potem znika źródło, także bez śladu w `/tmp`.
- Zapis zachowuje właściciela, uprawnienia i dowiązania. Pliku zmienionego przez kogoś innego nie nadpisuje bez pytania.
- Gdy zapis zostanie przerwany albo połączenie SSH się zerwie, niezapisana treść trafia do `~/.term-code/recovery`. Następne uruchomienie poda jej położenie.
- Ustawienia projektu (`.vscode/settings.json`) mogą pochodzić od kogoś obcego, więc nie wyłączą pytań o zgodę, a wzorce plików mają w nich limit. Szczegóły: [docs/settings.md](docs/settings.md#ustawienia-projektu).
- Własne ustawienia i skróty (`User/settings.json`, `User/keybindings.json`), dzienniki i kopie są w `~/.term-code` i może je czytać tylko użytkownik. Program nie czyta ustawień zainstalowanego VS Code. Inny katalog ustawia `TERM_CODE_DATA_DIR`.

## Rozwój

`make check` uruchamia format, lint, typy i testy, a `make audit` sprawdza znane podatności. GitHub Actions powtarza to dla każdego pull requesta (testy na Linuksie x64 i arm64 oraz na macOS) i szuka sekretów w historii Git; dla zmian w samej dokumentacji szuka tylko sekretów. To samo szukanie uruchomisz u siebie przez `make secrets`, jeśli masz Dockera.

| Polecenie | Działanie |
|---|---|
| `make package` | składa paczki dla wszystkich platform do `dist/`, z sumami kontrolnymi |
| `make test-package` | uruchamia je bez internetu i roota w Debianie 10 i 13, AlmaLinux 8 i Fedorze 45, a na Macu także w macOS; wymaga Dockera |
| `make image` | buduje obraz Docker z paczek |
| `make test-image` | sprawdza obraz, także z systemem plików tylko do odczytu i po `docker stop` |
| `make audit-image` | szuka w obrazie podatności, które mają już poprawkę |

Node ma wersję i sumy kontrolne z `scripts/node.txt`. Plik wyjaśnia, dlaczego chwilowo jest nowszy niż w VS Code.

CI buduje i sprawdza paczki oraz obraz tylko po utworzeniu tagu, więc po zmianie w nich uruchom te polecenia u siebie albo zrób wydanie próbne. Paczkę dla Maca CI sprawdza na macOS 15 i 26.

### Nowe wydanie

1. Zmień `version` w `package.json` w pull requeście i scal go. Wpisz samą wersję, bez dopisku `rc`.
2. Utwórz tag na aktualnym `main` i wyślij go:

   ```sh
   git fetch origin
   git tag v0.1.0-rc1 origin/main
   git push origin v0.1.0-rc1
   ```

   Nazwa tagu decyduje o rodzaju wydania:
   - `v0.1.0-rc1`, żeby zrobić wydanie próbne. Następne to `rc2`, `rc3` i tak do `rc99`, już bez zmiany `package.json`;
   - `v0.1.0`, żeby zrobić właściwe wydanie.
3. CI po kolei powtórzy wszystkie kontrole, zbuduje i sprawdzi paczki, a potem zbuduje z nich obraz i też go sprawdzi. Gdy któryś etap się nie uda, następny nie ruszy.
4. Paczki z sumami kontrolnymi trafią na stronę [Releases](https://github.com/vintage007/term-code/releases), a obraz dla obu architektur do rejestru `ghcr.io/vintage007/term-code`. Są to te same pliki, które przeszły testy. Dopisek `rc1` mają w nazwie i w `term-code --version`.

Gdy numer w tagu nie zgadza się z `package.json`, wydanie nie powstanie. Tag w innej postaci, np. `v0.1.0-RC1`, niczego nie uruchomi. Nie twórz wydania ręcznie na stronie Releases, bo CI nie doda wtedy do niego paczek.

## Licencja

[MIT](LICENSE), © 2026 Robert Wasilewski. Zawiera kod Code - OSS, © Microsoft Corporation, na licencji MIT. Teksty licencji i informacje o składnikach obcych trafiają przy budowaniu do `out/licenses`.
