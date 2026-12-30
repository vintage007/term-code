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

/**
 * Wzorce wykluczeń w składni `glob` z VS Code. `when` wyklucza plik tylko wtedy, gdy obok leży inny, a wzorzec
 * z wykrzyknikiem na początku jest wyjątkiem od pozostałych.
 */
export type ExcludeGlobs = Readonly<Record<string, boolean | { readonly when: string }>>;

/** Ustawienia `search.*`, które mówią, co przeszukiwać. */
export interface SearchScope {
	/** Pomija pliki wymienione w `.gitignore` i `.ignore`. */
	readonly useIgnoreFiles: boolean;
	/** Uwzględnia też ustawienia Gita całego konta i pliki z katalogów nadrzędnych. */
	readonly useGlobalIgnoreFiles: boolean;
	readonly useParentIgnoreFiles: boolean;
	readonly followSymlinks: boolean;
}

export interface FileSearchQuery extends SearchScope {
	/** Bezwzględna ścieżka przeszukiwanego katalogu. */
	readonly folder: string;
	/** Przybliżona nazwa lub ścieżka. Pusta tylko wczytuje listę plików. */
	readonly pattern: string;
	/** Zapytania z tym samym kluczem korzystają z raz wczytanej listy plików. */
	readonly cacheKey: string;
	readonly excludes: ExcludeGlobs;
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
	readonly excludes: ExcludeGlobs;
}

export interface TextSearchQuery extends SearchScope {
	readonly pattern: string;
	readonly isRegExp: boolean;
	readonly isCaseSensitive: boolean;
	readonly isWordMatch: boolean;
	readonly isMultiline: boolean;
	readonly folders: readonly TextSearchFolder[];
	/** Brak oznacza wszystkie pliki. */
	readonly includes?: readonly string[];
	readonly excludes: ExcludeGlobs;
	readonly ignoreGlobCase: boolean;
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

export interface GitFileChange {
	readonly type: GitChangeType;
	/** Ścieżka względem katalogu repozytorium. */
	readonly path: string;
	/** Poprzednia ścieżka pliku o zmienionej nazwie albo ścieżka pierwowzoru kopii. */
	readonly originalPath: string | undefined;
}
/** Zmiana, której nie ma jeszcze w żadnym commicie. */
export interface GitChange extends GitFileChange {
	readonly group: GitChangeGroup;
}

/** Gałąź na innym serwerze, z którą połączona jest bieżąca. */
export interface GitUpstream {
	readonly remote: string;
	readonly name: string;
	/** Commity, których nie ma jeszcze na serwerze. */
	readonly ahead: number;
	/** Commity z serwera, których nie ma jeszcze tutaj. Liczba dotyczy stanu z ostatniego pobrania. */
	readonly behind: number;
}

export interface GitRemote {
	readonly name: string;
	readonly url: string | undefined;
	/** Można z niego tylko pobierać. */
	readonly isReadOnly: boolean;
}

/** Działanie, które Git zaczął i nie skończył, bo trafił na konflikt. */
export type GitOperation = 'merge' | 'rebase' | 'cherryPick' | 'revert';

/** Miejsce w historii, na którym pracuje użytkownik. */
export interface GitHead {
	readonly kind: 'ready';
	/** Bezwzględna ścieżka katalogu repozytorium. Może być nadrzędny wobec otwartego. */
	readonly root: string;
	/** Nie ma jej, gdy zamiast gałęzi wybrano konkretny commit. */
	readonly branch: string | undefined;
	/** Wybrany tag, o ile nie wybrano gałęzi. */
	readonly tag: string | undefined;
	/** Nie ma go w repozytorium bez commitów. */
	readonly commit: string | undefined;
	readonly upstream: GitUpstream | undefined;
	readonly remotes: readonly GitRemote[];
	readonly operation: GitOperation | undefined;
}

export interface GitRepositoryStatus extends GitHead {
	readonly changes: readonly GitChange[];
	/** Zmian jest więcej, niż obejmuje lista. */
	readonly isIncomplete: boolean;
	/** Inna wartość oznacza, że zmienił się commit albo wybrane do niego zmiany. */
	readonly version: string;
	/** Inna wartość oznacza, że zmieniły się gałęzie lub tagi, więc historia też mogła. */
	readonly refsVersion: string;
}

/** Powód, dla którego nie ma danych z repozytorium. */
export type GitUnavailable =
	/** Na serwerze nie ma programu `git`. */
	| { readonly kind: 'missing' }
	/** Katalog nie należy do żadnego repozytorium. */
	| { readonly kind: 'none' }
	/** Konfiguracja repozytorium może uruchamiać programy, więc Git czeka na zgodę użytkownika. */
	| { readonly kind: 'untrusted'; readonly root: string };

export type GitState = GitUnavailable | GitRepositoryStatus;

export interface GitRefName {
	readonly type: 'branch' | 'remoteBranch' | 'tag';
	/** Bez przedrostka `refs/…/`. Gałąź z innego serwera ma na początku jego nazwę, np. `origin/main`. */
	readonly name: string;
}

/** Miejsce w historii: gałąź, tag albo sam commit. */
export type GitRevision = GitRefName | { readonly type: 'commit'; readonly name: string };

export interface GitRef extends GitRefName {
	readonly commit: string | undefined;
	/** Ostatni commit: czas w milisekundach i pierwszy wiersz opisu. */
	readonly date: number | undefined;
	readonly message: string | undefined;
	/** Tylko dla gałęzi połączonej z gałęzią na innym serwerze. */
	readonly ahead: number | undefined;
	readonly behind: number | undefined;
}

/**
 * Co zrobić z niezatwierdzonymi zmianami, które przełączenie nadpisałoby: nic (wtedy się nie uda), schować, przenieść na
 * drugą gałąź albo odrzucić na stałe.
 */
export type GitLocalChanges = 'keep' | 'stash' | 'migrate' | 'discard';

export interface GitCheckout {
	readonly folder: string;
	/** Bez niego obowiązuje bieżące miejsce w historii. */
	readonly ref: GitRevision | undefined;
	/** Nazwa gałęzi do utworzenia w miejscu `ref`. */
	readonly newBranch: string | undefined;
	readonly localChanges: GitLocalChanges;
}

export interface GitCommitRequest {
	readonly folder: string;
	/** Bez niego poprawiany commit zachowuje swój opis, a nowy nie powstanie. */
	readonly message: string | undefined;
	/** Dodaje przedtem wszystkie zmiany. */
	readonly all: boolean;
	/** Poprawia ostatni commit, zamiast tworzyć następny. */
	readonly amend?: boolean;
}

export interface GitPull {
	readonly folder: string;
	/** Jak połączyć commity stąd i z serwera. `default` oznacza ustawienia Gita. */
	readonly mode: 'default' | 'merge' | 'rebase';
	/** Pobiera także wtedy, gdy na serwerze są te same zmiany w innych commitach. */
	readonly evenIfRebased: boolean;
}

/**
 * Pytanie, które zadaje Git albo SSH, np. o hasło. Tekst pochodzi od nich, a częściowo z innego serwera. `end` oznacza, że
 * odpowiedź nie jest już potrzebna.
 */
export type GitPromptEvent =
	{ readonly type: 'ask'; readonly id: number; readonly text: string } | { readonly type: 'end'; readonly id: number };

export interface GitChannelEvents {
	/** Bez nasłuchu na wszystkie pytania odpowiedzią jest odmowa. */
	prompt: { args: undefined; event: GitPromptEvent };
}

/** Wersja pliku z ostatniego commita, wybrana do następnego albo z podanego. */
export type GitVersion = 'head' | 'index' | { readonly commit: string };

export interface GitCommit {
	/** Pełny identyfikator. */
	readonly id: string;
	/** Pierwszy commit w repozytorium nie ma żadnego, a scalający ma co najmniej dwa. */
	readonly parents: readonly string[];
	readonly message: string;
	readonly author: string;
	/** Czas w milisekundach. */
	readonly date: number | undefined;
	/** Gałęzie i tagi, które wskazują ten commit. */
	readonly refs: readonly GitRefName[];
}
/** Commit, który zmienił plik. */
export interface GitFileCommit extends GitCommit {
	/** Ścieżka pliku w tym commicie. Później plik mógł zmienić nazwę. */
	readonly path: string;
}
/** Od najnowszych. */
export interface GitCommits<T extends GitCommit = GitCommit> {
	readonly commits: readonly T[];
	/** Starszych commitów jest więcej. */
	readonly isIncomplete: boolean;
}
/** Czyja historia: bieżącej gałęzi razem z jej odpowiednikiem na serwerze, wszystkich gałęzi i tagów albo jednej wybranej. */
export type GitHistoryScope = 'auto' | 'all' | GitRefName;

/** Commit, na którym wykonuje się działanie. */
export interface GitCommitTarget {
	readonly folder: string;
	/** Identyfikator commita, pełny albo skrócony. */
	readonly commit: string;
}
export interface GitCommitCopy extends GitCommitTarget {
	/** Commit scalający działa tylko z tą zgodą, a liczą się wtedy wszystkie zmiany, które wniósł do gałęzi. */
	readonly evenIfMerge: boolean;
}

export interface GitPaths {
	/** Katalog otwarty w programie. */
	readonly folder: string;
	/** Ścieżki względem katalogu repozytorium. */
	readonly paths: readonly string[];
}

export interface GitChannelCommands {
	status: { args: { readonly folder: string }; result: GitState };
	/** To samo bez listy zmian, więc szybko także w dużym repozytorium. */
	head: { args: { readonly folder: string }; result: GitUnavailable | GitHead };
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
	commit: { args: GitCommitRequest; result: void };
	/** Gałęzie i tagi, od ostatnio zmienionych. */
	refs: { args: { readonly folder: string }; result: { readonly refs: readonly GitRef[]; readonly isIncomplete: boolean } };
	/** `blocked` oznacza, że przełączenie nadpisałoby niezatwierdzone zmiany. */
	checkout: { args: GitCheckout; result: 'done' | 'blocked' };
	/** `notMerged` oznacza, że z gałęzią zniknęłyby commity, których nie ma nigdzie indziej. */
	deleteBranch: { args: { readonly folder: string; readonly name: string; readonly force: boolean }; result: 'done' | 'notMerged' };
	/** Przywraca ostatnio schowane zmiany. */
	popStash: { args: { readonly folder: string }; result: void };
	/** Bez `remote` pobiera z domyślnego serwera, a z `all` ze wszystkich. */
	fetch: { args: { readonly folder: string; readonly remote: string | undefined; readonly all: boolean }; result: void };
	/**
	 * `maybeRebased`: na serwerze są te same zmiany w innych commitach. `diverged`: commity są po obu stronach, a Git nie wie,
	 * jak je połączyć.
	 */
	pull: { args: GitPull; result: 'done' | 'maybeRebased' | 'diverged' };
	/**
	 * Wysyła bieżącą gałąź tam, skąd się ją pobiera. `overwriteBranch` to nazwa bieżącej gałęzi, którą użytkownik zgodził się
	 * zastąpić na serwerze. Bez niej, a także gdy są tam commity, których ta gałąź nie widziała, serwer odmawia.
	 */
	push: { args: { readonly folder: string; readonly overwriteBranch?: string }; result: void };
	/** Tworzy bieżącą gałąź na innym serwerze i ją z nią łączy. */
	publish: { args: { readonly folder: string; readonly remote: string }; result: void };
	history: { args: { readonly folder: string; readonly scope: GitHistoryScope; readonly limit: number }; result: GitCommits };
	/** Commity, które zmieniły plik, także pod wcześniejszą nazwą. */
	fileHistory: { args: { readonly folder: string; readonly path: string; readonly limit: number }; result: GitCommits<GitFileCommit> };
	/** Pliki, którymi różnią się dwa commity. Bez `original` są to wszystkie pliki z `modified`. */
	compare: {
		args: { readonly folder: string; readonly original: string | undefined; readonly modified: string };
		result: { readonly changes: readonly GitFileChange[]; readonly isIncomplete: boolean };
	};
	/** Tworzy commit, który odwraca zmiany z podanego. `merge` oznacza, że to commit scalający i potrzebna jest zgoda. */
	revert: { args: GitCommitCopy; result: 'done' | 'merge' };
	/** Powtarza zmiany z podanego commita na bieżącej gałęzi. */
	cherryPick: { args: GitCommitCopy; result: 'done' | 'merge' };
	/**
	 * Przesuwa bieżącą gałąź na podany commit. Z `keepChanges` zmiany z pominiętych commitów zostają w plikach, wybrane do
	 * następnego. Niezatwierdzonych zmian nie rusza: gdy musiałoby je nadpisać, kończy się błędem.
	 */
	reset: { args: GitCommitTarget & { readonly keepChanges: boolean }; result: void };
	/** Usuwa ostatni commit, a jego zmiany zostawia wybrane do następnego. Zwraca opis usuniętego. */
	undoCommit: { args: { readonly folder: string; readonly evenIfMerge: boolean }; result: { readonly message: string } | 'merge' };
	/** Bez `commit` tag wskazuje bieżące miejsce w historii. */
	createTag: {
		args: { readonly folder: string; readonly name: string; readonly message: string | undefined; readonly commit: string | undefined };
		result: void;
	};
	/** Kontynuuje rebase, cherry-pick albo revert po rozwiązaniu konfliktów. */
	continueOperation: { args: { readonly folder: string }; result: void };
	/** Rezygnuje z działania wstrzymanego przez konflikt i wraca do stanu sprzed niego. */
	abort: { args: { readonly folder: string }; result: void };
	/** Bez `answer` jest to odmowa, która przerywa polecenie. */
	answer: { args: { readonly id: number; readonly answer: string | undefined }; result: void };
}
