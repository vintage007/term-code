# Jakość kodu

Nadrzędne kryterium: kod ma być łatwy w utrzymaniu i rozbudowie. Przy wyborze między sprytnym a czytelnym rozwiązaniem wybierz czytelne.

## Clean code
- Nazwy mówią o intencji. Funkcja robi jedną rzecz na jednym poziomie abstrakcji; wczesny `return` zamiast zagnieżdżeń.
- Komentarz wyjaśnia „dlaczego”, nie „co”. Nie zostawiaj martwego ani zakomentowanego kodu.
- Bez magicznych liczb i napisów: limity, timeouty i identyfikatory protokołu mają nazwane stałe w jednym miejscu.
- Błędów nie wolno po cichu ignorować. Świadome pominięcie wymaga komentarza z powodem.

## DRY
- Przed napisaniem nowej funkcji poszukaj istniejącej w repo i w `lib/vscode`. Użyj jej, zamiast pisać drugą.
- Każda wiedza (reguła, stała, format danych) ma jedno źródło prawdy.
- Nie łącz kodu, który tylko wygląda podobnie, ale zmienia się z różnych powodów. Abstrakcję wydzielaj przy realnym powtórzeniu, zwykle trzecim.

## Skalowanie i utrzymanie
- Moduły mają jedną odpowiedzialność i małe publiczne API. Zależności przekazuj jawnie, bez globalnego stanu.
- Nie buduj na zapas: żadnych warstw, opcji ani interfejsów bez obecnego użycia.
- Kolejki, bufory, cache i liczba procesów potomnych muszą mieć górny limit.
- Formaty plików VS Code (ustawienia, skróty, motywy) zachowuj bez zmian. Własny format na dysku lub w protokole ma numer wersji, a jego zmiana wymaga świadomej decyzji o zgodności wstecz.

## Zakres zmian
- Zmieniaj tylko to, czego wymaga zadanie. Zauważone przy okazji problemy zgłoś, zamiast po cichu refaktoryzować.
- Zmiana zachowania obejmuje testy oraz aktualizację `README.md`, jeśli dotyczy flag, skrótów, architektury lub bezpieczeństwa.
