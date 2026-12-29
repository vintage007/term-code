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

export interface SearchChannelCommands {
	files: { args: FileSearchQuery; result: FileSearchResult };
	/** Zwalnia listę plików o podanym kluczu. */
	forgetFiles: { args: string; result: void };
}
