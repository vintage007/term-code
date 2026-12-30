/** Umowa między klientem a serwerem. Kanał plików pochodzi z VS Code, tu jest tylko to, czego VS Code nie ma. */

/** Nazwa serwera w adresach `vscode-remote://`. Klient używa ich także lokalnie, żeby tryb zdalny nie wymagał zmian. */
export const REMOTE_AUTHORITY = 'local';

export const RECOVERY_CHANNEL = 'termCodeRecovery';

/** Kopia treści, która nie trafiła do pliku: przerwany zapis albo zmiany niezapisane przed nagłym końcem programu. */
export interface RecoveredFile {
	readonly file: string;
	readonly copy: string;
}

export interface RecoveryChannelCommands {
	/** Zwraca kopie z poprzednich uruchomień i oznacza je jako pokazane. */
	take: { args: undefined; result: RecoveredFile[] };
	/** Zachowuje niezapisaną treść pliku. */
	preserve: { args: { readonly file: string; readonly content: string }; result: void };
}

export const ENVIRONMENT_CHANNEL = 'termCodeEnvironment';

export interface EnvironmentChannelCommands {
	/** Katalog domowy użytkownika na serwerze. */
	userHome: { args: undefined; result: string };
}

export const SEARCH_CHANNEL = 'termCodeSearch';

export interface FileSearchQuery {
	/** Bezwzględna ścieżka przeszukiwanego katalogu. */
	readonly folder: string;
	/** Przybliżona nazwa lub ścieżka. Pusta tylko wczytuje listę plików. */
	readonly pattern: string;
	/** Zapytania z tym samym kluczem korzystają z raz wczytanej listy plików. */
	readonly cacheKey: string;
}

export interface FileSearchResult {
	/** Ścieżki względem katalogu, od najlepiej pasującej. */
	readonly paths: string[];
	/** Katalog ma więcej plików, niż obejmuje lista. */
	readonly isIncomplete: boolean;
}

/** Przeszukiwany katalog i ograniczenia, które dotyczą tylko jego. Wzorce mają składnię `glob` z VS Code. */
export interface TextSearchFolder {
	/** Bezwzględna ścieżka katalogu. */
	readonly path: string;
	/** Brak oznacza wszystkie pliki. */
	readonly includes?: readonly string[];
	readonly excludes: readonly string[];
}

export interface TextSearchQuery {
	readonly pattern: string;
	readonly isRegExp: boolean;
	readonly isCaseSensitive: boolean;
	readonly isWordMatch: boolean;
	readonly isMultiline: boolean;
	readonly folders: readonly TextSearchFolder[];
	/** Brak oznacza wszystkie pliki. */
	readonly includes?: readonly string[];
	readonly excludes: readonly string[];
	readonly ignoreGlobCase: boolean;
	/** Pomija pliki wymienione w `.gitignore` i `.ignore`. */
	readonly useIgnoreFiles: boolean;
	/** Tyle znaków za początkiem trafienia zawiera podgląd wiersza. */
	readonly charsPerLine: number;
}

export interface TextRange {
	/** Wiersze i kolumny liczone od zera. */
	readonly startLineNumber: number;
	readonly startColumn: number;
	readonly endLineNumber: number;
	readonly endColumn: number;
}

/** Trafienia w jednym fragmencie pliku: `source` to miejsce w pliku, a `preview` w tekście podglądu. */
export interface TextSearchMatches {
	readonly previewText: string;
	readonly rangeLocations: { readonly source: TextRange; readonly preview: TextRange }[];
}

export interface TextSearchFile {
	/** Bezwzględna ścieżka pliku. */
	readonly path: string;
	readonly results: TextSearchMatches[];
}

/** Ostatnim zdarzeniem jest zawsze `done` albo `error`. */
export type TextSearchEvent =
	| { readonly type: 'files'; readonly files: readonly TextSearchFile[] }
	| {
			readonly type: 'done';
			/** Jest więcej trafień, niż obejmuje limit. */
			readonly limitHit: boolean;
			readonly timedOut: boolean;
			/** Ostrzeżenia, np. o zapętlonych dowiązaniach. */
			readonly warnings: readonly string[];
	  }
	| { readonly type: 'error'; readonly message: string };

export interface SearchChannelEvents {
	/** Szuka w treści plików. Szukanie trwa, dopóki klient nasłuchuje; wyrejestrowanie je przerywa. */
	text: { args: TextSearchQuery; event: TextSearchEvent };
}

export interface SearchChannelCommands {
	files: { args: FileSearchQuery; result: FileSearchResult };
	/** Zwalnia listę plików o podanym kluczu. */
	forgetFiles: { args: string; result: void };
}

export const TERMINAL_CHANNEL = 'termCodeTerminal';

export interface TerminalLaunch {
	/** Numer nadany przez klienta, niepowtarzalny w tym połączeniu. */
	readonly id: number;
	/** Bezwzględna ścieżka; bez niej powłoka startuje w katalogu domowym. */
	readonly cwd: string | undefined;
	readonly columns: number;
	readonly rows: number;
}

/** Ostatnim zdarzeniem jest zawsze `exit` albo `error`. */
export type TerminalEvent =
	| { readonly type: 'data'; readonly data: string }
	/** Nazwa programu na pierwszym planie. */
	| { readonly type: 'title'; readonly title: string }
	| { readonly type: 'exit'; readonly code: number }
	/** Powłoki nie udało się uruchomić. */
	| { readonly type: 'error'; readonly message: string };

export interface TerminalChannelEvents {
	/** Uruchamia powłokę. Działa ona, dopóki klient nasłuchuje. */
	run: { args: TerminalLaunch; event: TerminalEvent };
}

export interface TerminalChannelCommands {
	input: { args: { readonly id: number; readonly data: string }; result: void };
	resize: { args: { readonly id: number; readonly columns: number; readonly rows: number }; result: void };
	/** Klient przetworzył tyle znaków. Bez potwierdzeń serwer wstrzymuje program, który pisze za szybko. */
	acknowledge: { args: { readonly id: number; readonly characters: number }; result: void };
}

export const GIT_CHANNEL = 'termCodeGit';

/** Grupa na liście zmian: konflikty, zmiany wybrane do commita i pozostałe. */
export type GitChangeGroup = 'merge' | 'index' | 'workingTree';

/** Rodzaj zmiany. Odpowiada wyliczeniu `Status` z rozszerzenia Git w VS Code, bez powtarzania w nim grupy. */
export type GitChangeType =
	| 'modified'
	| 'added'
	| 'deleted'
	| 'renamed'
	| 'copied'
	| 'typeChanged'
	| 'untracked'
	| 'intentToAdd'
	| 'intentToRename'
	| 'bothDeleted'
	| 'addedByUs'
	| 'deletedByThem'
	| 'addedByThem'
	| 'deletedByUs'
	| 'bothAdded'
	| 'bothModified';

export interface GitChange {
	readonly group: GitChangeGroup;
	readonly type: GitChangeType;
	/** Ścieżka względem katalogu repozytorium. */
	readonly path: string;
	/** Poprzednia ścieżka pliku o zmienionej nazwie albo ścieżka pierwowzoru kopii. */
	readonly originalPath: string | undefined;
}

export interface GitRepositoryStatus {
	readonly kind: 'ready';
	/** Bezwzględna ścieżka katalogu repozytorium. Może być nadrzędny wobec otwartego. */
	readonly root: string;
	/** Nie ma jej, gdy zamiast gałęzi wybrano konkretny commit. */
	readonly branch: string | undefined;
	/** Nie ma go w repozytorium bez commitów. */
	readonly commit: string | undefined;
	/** Trwa scalanie, więc commit jest potrzebny także bez zmian. */
	readonly isMerging: boolean;
	readonly changes: readonly GitChange[];
	/** Zmian jest więcej, niż obejmuje lista. */
	readonly isIncomplete: boolean;
	/** Inna wartość oznacza, że zmienił się commit albo wybrane do niego zmiany. */
	readonly version: string;
}

export type GitState =
	/** Na serwerze nie ma programu `git`. */
	| { readonly kind: 'missing' }
	/** Katalog nie należy do żadnego repozytorium. */
	| { readonly kind: 'none' }
	/** Konfiguracja repozytorium może uruchamiać programy, więc Git czeka na zgodę użytkownika. */
	| { readonly kind: 'untrusted'; readonly root: string }
	| GitRepositoryStatus;

/** Wersja pliku z ostatniego commita albo wybrana do następnego. */
export type GitVersion = 'head' | 'index';

export interface GitPaths {
	/** Katalog otwarty w programie. */
	readonly folder: string;
	/** Ścieżki względem katalogu repozytorium. */
	readonly paths: readonly string[];
}

export interface GitChannelCommands {
	status: { args: { readonly folder: string }; result: GitState };
	/** Użytkownik ufa repozytorium, do którego należy katalog. `root` pochodzi z odpowiedzi, którą widział. */
	trust: { args: { readonly folder: string; readonly root: string }; result: void };
	/** Treść pliku w podanej wersji. Bez wyniku, gdy w tej wersji go nie ma. */
	content: {
		args: { readonly folder: string; readonly path: string; readonly version: GitVersion };
		result: { readonly buffer: Uint8Array } | undefined;
	};
	/** Wybiera zmiany do następnego commita. */
	stage: { args: GitPaths; result: void };
	/** Przeciwieństwo `stage`; pliki na dysku zostają bez zmian. */
	unstage: { args: GitPaths; result: void };
	/** Usuwa pliki z dysku i z repozytorium. Dotyczy konfliktu, w którym jedna strona usunęła plik. */
	remove: { args: GitPaths; result: void };
	/** Przywraca pliki do wersji wybranej do commita. */
	restore: { args: GitPaths; result: void };
	/** Usuwa z dysku pliki, których Git nie śledzi. */
	clean: { args: GitPaths; result: void };
	/** `all` dodaje przedtem wszystkie zmiany. */
	commit: { args: { readonly folder: string; readonly message: string; readonly all: boolean }; result: void };
}
