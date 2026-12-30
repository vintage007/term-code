/** Limity i czasy w jednym miejscu. */

/** Większych plików nie otwieramy: treść, podziały linii i kolorowanie muszą zmieścić się w pamięci. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** Tyle czekamy na start serwera i na pierwsze połączenie. */
export const SERVER_START_TIMEOUT_MS = 15_000;

/** Tyle serwer czeka na dokończenie zapisów po odłączeniu klienta. */
export const SERVER_SHUTDOWN_TIMEOUT_MS = 5_000;

/** Tyle klient czeka na zachowanie niezapisanych zmian, gdy system kończy program. */
export const PRESERVE_TIMEOUT_MS = 2_000;

/** Większego tekstu nie wysyłamy do schowka terminala; w programie nadal można go wkleić. */
export const MAX_TERMINAL_CLIPBOARD_BYTES = 1024 * 1024;

export const MAX_LOG_FILES = 10;

/** Tyle plików przeszukuje szybkie otwieranie. Lista jest w pamięci serwera, a katalogiem może być nawet `/`. */
export const MAX_LISTED_FILES = 300_000;

/** Po tym czasie szybkie otwieranie korzysta z plików znalezionych do tej pory. */
export const FILE_LISTING_TIMEOUT_MS = 30_000;

/** Druga lista pozwala korzystać z poprzedniej, dopóki nowa się wczytuje. */
export const MAX_FILE_LISTS = 2;

/** Tyle najlepszych wyników pokazuje szybkie otwieranie, jak w VS Code. */
export const MAX_FILE_RESULTS = 512;

export const MAX_FILE_PATTERN_LENGTH = 4096;

/** Tyle trafień obejmuje wyszukiwanie w projekcie, jak w VS Code. */
export const MAX_TEXT_MATCHES = 20_000;

/** Po tym czasie wyszukiwanie w projekcie kończy się z tym, co znalazło. Katalogiem może być nawet `/`. */
export const TEXT_SEARCH_TIMEOUT_MS = 5 * 60_000;

/** Linux nie przyjmuje argumentu programu dłuższego niż 128 KB, a znak UTF-8 zajmuje do 4 bajtów. */
export const MAX_TEXT_PATTERN_LENGTH = 30_000;

/** Tyle wzorców włączających lub wykluczających może mieć jedno zapytanie. */
export const MAX_SEARCH_GLOBS = 1_000;

/** Tyle wzorców może mieć jedno ustawienie w jednym pliku. Cztery takie zbiory mieszczą się w jednym zapytaniu. */
export const MAX_SETTING_GLOBS = 200;

/** Więcej gwiazdek w jednej części wzorca z ustawień projektu mogłoby zatrzymać program na długo. */
export const MAX_SETTING_GLOB_WILDCARDS = 3;

/** Większego pliku ustawień lub skrótów nie czytamy; plik projektu mógł przygotować ktoś obcy. */
export const MAX_SETTINGS_FILE_BYTES = 1024 * 1024;

/** Dłuższy podgląd wiersza tylko zajmowałby pamięć. Tyle samo wysyła VS Code, gdy zamiana używa grup wyrażenia. */
export const MAX_PREVIEW_CHARS = 10_000;

/** Tyle terminali naraz może otworzyć jeden klient. */
export const MAX_TERMINALS = 20;

/** Dłuższe wklejenie klient dzieli na części. */
export const MAX_TERMINAL_INPUT_LENGTH = 64 * 1024;

export const MAX_TERMINAL_SIDE = 1_000;

/** Tyle zmienionych plików obejmuje lista Gita, jak domyślne `git.statusLimit` w VS Code. */
export const MAX_GIT_CHANGES = 10_000;

/** Tyle ścieżek może mieć jedno polecenie: plik o zmienionej nazwie ma dwie. */
export const MAX_GIT_PATHS = 2 * MAX_GIT_CHANGES;

export const MAX_PATH_LENGTH = 4096;

export const MAX_COMMIT_MESSAGE_LENGTH = 100_000;

/** Tyle gałęzi i tagów obejmuje lista do wyboru. Kolejność jest od ostatnio zmienionych, więc brakuje najstarszych. */
export const MAX_GIT_REFS = 10_000;

export const MAX_GIT_REF_LENGTH = 1_000;

/** Tyle commitów historia pokazuje na początku, jak w VS Code. */
export const GIT_HISTORY_PAGE = 50;

/** Dalej historia nie sięga. Tory grafu trzeba po każdym wczytaniu policzyć od początku. */
export const MAX_GIT_COMMITS = 5_000;

/** Dłuższy opis w historii tylko zajmowałby pamięć. */
export const MAX_HISTORY_MESSAGE_LENGTH = 10_000;

/** Dłuższe pytanie od Gita lub SSH odrzucamy. */
export const MAX_GIT_PROMPT_LENGTH = 10_000;

/** Token dostępu bywa długi, ale nie aż tak. */
export const MAX_GIT_ANSWER_LENGTH = 10_000;

/** Program, który pyta w imieniu Gita, wysyła pytanie od razu. Na nic innego nie czekamy. */
export const GIT_PROMPT_TIMEOUT_MS = 5_000;

/** Po tym czasie przerywamy odczyt z repozytorium, np. na zawieszonym dysku sieciowym. */
export const GIT_READ_TIMEOUT_MS = 60_000;

/** Commit może uruchamiać testy ustawione w repozytorium, więc na zmiany czekamy dłużej. */
export const GIT_WRITE_TIMEOUT_MS = 30 * 60_000;

/** Dowiązanie do gniazda musi zmieścić się w `sockaddr_un`; mniejszy limit ma macOS. */
export const MAX_SOCKET_PATH_BYTES = 103;
