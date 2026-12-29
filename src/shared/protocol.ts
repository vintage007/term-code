/** Umowa między klientem a serwerem. Kanał plików pochodzi z VS Code, ten opisuje tylko to, czego VS Code nie ma. */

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
