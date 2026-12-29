---
paths:
  - "src/client/**"
  - "test/client/**"
---

# Interfejs terminalowy

## Tylko terminal
- Nic nie otwiera okna, przeglądarki ani systemowego okna dialogowego. Adres URL pokaż jako tekst do skopiowania. Logowanie wymagające przeglądarki musi mieć wariant z kodem lub tokenem.
- Gdy rozszerzenie wymaga webview, pokaż jasny komunikat zamiast pustego panelu.

## Zgodność z VS Code
- Układ jak w VS Code: pasek aktywności, pasek boczny, grupy edytorów z kartami, panel, pasek stanu, paleta poleceń i szybkie otwieranie.
- Identyfikatory i nazwy poleceń, domyślne skróty, format `settings.json`, `keybindings.json` i motywów pochodzą z VS Code. Nie wymyślaj własnych odpowiedników.
- Przed budową widoku sprawdź w `lib/vscode`, jak działa oryginał. Świadome odstępstwa zapisuj w `docs/differences.md` z powodem.

- Teksty interfejsu są po angielsku, jak w VS Code. Polecenia i skróty rejestruj w rejestrach VS Code (`src/client/workbench/commands.ts`).

## Ograniczenia terminala
- Zakładaj pracę przez SSH i w `tmux`. Interfejs działa od 80×24 i reaguje na zmianę rozmiaru.
- Każda funkcja jest dostępna z klawiatury; mysz jest dodatkiem.
- Terminal nie przekazuje wszystkich skrótów (np. `Ctrl+Shift+P`, `Ctrl+Tab`). Używaj rozszerzonego protokołu klawiatury, gdy jest dostępny, i zawsze zapewnij drogę zastępczą, np. `F1` dla palety.
- Każda funkcja musi być dostępna na klawiaturze Apple: bez osobnych PageUp, PageDown, Home i End oraz bez `Cmd`, którego terminal nie przekazuje.
- Kolory degraduj: truecolor, 256, 16. Szanuj `NO_COLOR`. Ikony mają zamiennik bez specjalnej czcionki.
- Szerokość tekstu licz w komórkach i grafemach, z obsługą znaków szerokich, łączących i emoji.
- Po wyjściu, błędzie i sygnale przywróć terminal: tryb raw, ekran alternatywny, kursor i mysz.

## Budowa
- Klient tylko prezentuje i obsługuje wejście. Stan i reguły pochodzą z modeli VS Code lub z serwera.
- Rysuj tylko zmienione komórki i widoczne linie. Pisanie nie może czekać na serwer.
- Tekst z zewnątrz przechodzi przez filtr znaków sterujących (`security.md`).
- Rysowanie to własna siatka komórek. Nie dodawaj biblioteki TUI.
- Po znaku innym niż prosty, jednokomórkowy ustaw kursor jawnie, bo terminale różnie liczą szerokość emoji. Nie używaj `isEmojiImprecise` z VS Code do liczenia szerokości.
- Kod klawisza może przyjść w kilku porcjach. Niepełny zatrzymaj, a po upływie limitu najpierw odczytaj czekające dane. Reszta kodu nigdy nie może trafić do dokumentu.
- Wygląd testuj na wirtualnym terminalu (`@xterm/headless`), porównując zawartość ekranu, także dla 80×24.
