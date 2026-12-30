# Instalacja

Program możesz uruchomić na dwa sposoby:

- **z paczki**: jeden plik, który wystarczy rozpakować. Nie potrzebuje roota, internetu ani zainstalowanego Node;
- **z obrazu Docker**, jeśli na serwerze jest Docker.

Do funkcji Gita potrzebny jest program `git`. W obrazie już jest, a przy paczce musi być na serwerze. Bez niego reszta działa normalnie.

## Skąd wziąć paczki

Są w GitLabie na stronie „Deploy”, „Releases”. Dopóki nie ma tam pierwszego wydania, zbuduj je na swoim komputerze; trafią do katalogu `dist/`:

```sh
make setup      # raz
make package    # paczki dla wszystkich systemów
```

| Plik | Dla kogo |
|---|---|
| `term-code-<wersja>-linux-x64.tar.gz` | Linux na procesorze Intel lub AMD |
| `term-code-<wersja>-linux-arm64.tar.gz` | Linux na procesorze ARM |
| `term-code-<wersja>-darwin-arm64.tar.gz` | Mac z Apple Silicon, macOS 13.5 lub nowszy |
| `SHA256SUMS` | sumy kontrolne |

Wersja z dopiskiem `rc` i numerem, np. `0.1.0-rc1`, to wydanie próbne przed właściwym `0.1.0`.

Na Linuksie potrzebna jest biblioteka glibc 2.28 lub nowsza, czyli Debian 10, Ubuntu 20.04, RHEL 8 albo nowszy. Procesor serwera pokaże `uname -m`: `x86_64` to x64, a `aarch64` to arm64.

## Paczka na serwerze

1. Skopiuj paczkę i sumy kontrolne na serwer:

   ```sh
   scp term-code-0.1.0-linux-x64.tar.gz SHA256SUMS serwer:
   ```

2. Na serwerze sprawdź, czy plik jest cały. Przy nazwie paczki ma pojawić się `OK`:

   ```sh
   sha256sum --check --ignore-missing SHA256SUMS
   ```

3. Rozpakuj ją:

   ```sh
   mkdir -p ~/.local/opt ~/.local/bin
   tar -xzf term-code-0.1.0-linux-x64.tar.gz -C ~/.local/opt
   ```

4. Utwórz skrót do programu:

   ```sh
   ln -sfn ~/.local/opt/term-code-0.1.0-linux-x64/bin/term-code ~/.local/bin/term-code
   ```

5. Uruchom:

   ```sh
   ~/.local/bin/term-code ~/projekt
   ```

   Jeśli `~/.local/bin` jest w Twojej zmiennej `PATH`, wystarczy `term-code ~/projekt`.

**Aktualizacja:** rozpakuj nową paczkę i powtórz krok 4 z jej nazwą. Ustawienia zostają, bo są w `~/.term-code`.

**Usunięcie:** skasuj katalog programu i skrót. Ustawienia, dzienniki i kopie niezapisanych plików usuniesz osobno, kasując `~/.term-code`.

### Na Macu

Rozpakuj paczkę poleceniem `tar`, tak jak wyżej. Paczka pobrana przeglądarką może zostać zablokowana, bo macOS nie zna jej autora. Blokadę zdejmuje, przed rozpakowaniem:

```sh
xattr -d com.apple.quarantine term-code-0.1.0-darwin-arm64.tar.gz
```

## Obraz Docker

Obraz wydanej wersji pobierzesz z rejestru projektu, a nazwę `term-code:0.1.0` w poleceniach poniżej zamień na pełną:

```sh
docker login registry.gitlab.com
docker pull registry.gitlab.com/vintage-group/term-code:0.1.0
```

Możesz też zbudować go sam z paczek w `dist/`:

```sh
make image      # powstanie term-code:0.1.0
```

Na serwer bez dostępu do rejestru przeniesiesz go plikiem: `docker save term-code:0.1.0 | ssh serwer docker load`. Obraz musi mieć architekturę serwera. Obie naraz zbuduje `make image PLATFORMS=linux/amd64,linux/arm64`.

Otwórz bieżący katalog:

```sh
docker run -it --rm \
  --user "$(id -u):$(id -g)" \
  -e TERM -e COLORTERM \
  -v "$PWD":/work \
  -v term-code:/data \
  term-code:0.1.0
```

| Część polecenia | Po co |
|---|---|
| `--user …` | zapisane pliki należą do Ciebie |
| `-e TERM -e COLORTERM` | pełne kolory |
| `-v "$PWD":/work` | katalog, który otwierasz; tylko do niego program ma dostęp |
| `-v term-code:/data` | ustawienia i kopie niezapisanych plików zostają na następny raz |

Żeby otworzyć od razu plik, dopisz jego nazwę na końcu, np. `term-code:0.1.0 README.md`.

Wolumen `term-code` należy do użytkownika, który uruchomił program jako pierwszy. Inna osoba na tym samym serwerze powinna podać inną nazwę, np. `-v term-code-ania:/data`.

Obraz działa też z ostrzejszymi ograniczeniami. Możesz dodać dowolne z nich:

```sh
--network none --read-only --cap-drop ALL --security-opt no-new-privileges
```

Terminal w programie działa wewnątrz kontenera, więc widzi tylko `/work` i programy z obrazu.

### Git w kontenerze

- **Imię i e-mail do commitów**: dodaj `-v ~/.gitconfig:/data/.gitconfig:ro`.
- **`pull` i `push` przez HTTPS**: działają od razu, program zapyta o hasło lub token.
- **`pull` i `push` przez SSH**: kontener musi znać Twojego użytkownika i klucze. Na Linuksie dodaj:

  ```sh
  -v /etc/passwd:/etc/passwd:ro -v ~/.ssh:"$HOME/.ssh":ro
  ```
