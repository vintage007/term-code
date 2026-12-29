# Bezpieczeństwo

Bezpieczeństwo ma pierwszeństwo przed wygodą i szybkością. Program działa na bastionach, więc jego przejęcie otwiera drogę do innych systemów. Punkty odniesienia: OWASP ASVS, OWASP Top 10, CWE Top 25.

## Projektowanie
- Przy każdej zmianie dotykającej protokołu, plików, procesów, terminala, rozszerzeń lub uprawnień ustal: co jest niezaufane, co może zrobić atakujący i co go zatrzymuje.
- Domyślnie odmawiaj. Błąd sprawdzenia tokenu, podpisu lub uprawnień przerywa operację.
- Nie osłabiaj zabezpieczeń, żeby kod lub test zadziałał. Jeśli wymaganie tego żąda, powiedz to wprost i zapytaj.
- Nie twórz własnych algorytmów ani protokołów kryptograficznych.

## Klient i serwer
- W trybie lokalnym serwer słucha tylko na gnieździe Unix, w katalogu `0700` należącym do użytkownika. Bez portów TCP.
- Token połączenia jest zawsze wymagany. Przekazuj go plikiem `0600`, nie argumentem, bo argumenty widać w `ps`. Zakaz `--without-connection-token`.
- Serwer działa z uprawnieniami użytkownika, bez roota i bez setuid. Kończy pracę po odłączeniu klienta, chyba że użytkownik wybierze inaczej.
- Wiadomości protokołu są niezaufane po obu stronach: sprawdź rozmiar i format przed użyciem.

## Terminal
- Treść plików, nazwy, wyniki poleceń, dane z Gita i teksty rozszerzeń mogą zawierać sekwencje sterujące. Przed wyświetleniem poza panelem terminala zamień je na widoczne znaki.
- Panel terminala interpretuje sekwencje we własnym emulatorze. Nie przepuszczaj ich wprost do terminala użytkownika.
- Schowek przez OSC 52 tylko do zapisu i tylko po poleceniu użytkownika.

## Pliki, procesy i sieć
- Nie loguj treści plików, wejścia z klawiatury, tokenów ani zmiennych środowiskowych.
- Dane programu są w jego własnym katalogu: pliki `0600`, katalogi `0700`. Dotyczy to też kopii niezapisanych plików. Nie czytaj ani nie zmieniaj danych zainstalowanego VS Code.
- Zapis pliku nie może go uszkodzić przy przerwaniu i zachowuje właściciela oraz uprawnienia. Uwzględnij dowiązania symboliczne.
- Procesy uruchamiaj z tablicą argumentów, bez sklejania poleceń powłoki.
- Bez telemetrii. Połączenia wychodzące tylko do skonfigurowanej galerii rozszerzeń albo na polecenie użytkownika. Program działa w pełni bez internetu.

## Rozszerzenia i obszar roboczy
- Rozszerzenie to obcy kod z uprawnieniami użytkownika. Instalacja wymaga jego decyzji; pokaż wydawcę i źródło.
- Galeria tylko przez HTTPS. Sprawdź sumę kontrolną lub podpis, jeśli źródło je udostępnia.
- Zachowaj mechanizm Workspace Trust: w niezaufanym katalogu nie uruchamiaj zadań, debugowania ani rozszerzeń, które tego nie wspierają.

## Testy bezpieczeństwa
Zmiana w obszarze z sekcji „Projektowanie” obejmuje testy ścieżek odmowy:
- połączenie bez tokenu, z błędnym tokenem i z innej wersji programu;
- wiadomości ucięte, puste i większe od limitu;
- sekwencje sterujące w nazwie pliku, treści, gałęzi Gita i komunikacie rozszerzenia;
- ścieżki z `..`, dowiązania symboliczne i pliki bez prawa odczytu lub zapisu;
- niezaufany katalog próbujący uruchomić kod.

Znaleziona luka dostaje test regresji.

## Analiza statyczna i podatności
- Po każdej zmianie kodu lub zależności: `make lint` i `make audit`. W CI dodatkowo skan sekretów w całej historii Git i skan obrazu kontenera.
- Zmiana nie dodaje nowych ostrzeżeń. Zastane zgłoś, nie naprawiaj ich po cichu.
- Fałszywy alarm wyciszaj punktowo, z powodem w komentarzu. Nie wyłączaj reguł globalnie.
- Podatność z dostępną poprawką usuń od razu. Jeśli jest w kodzie VS Code, sprawdź nowsze wydanie. Bez poprawki opisz ryzyko i obejście.
- Jeśli narzędzia brakuje lub nie działa, powiedz, że sprawdzenie zostało pominięte.
