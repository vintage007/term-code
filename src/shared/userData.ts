import * as path from 'node:path';

/** Katalog ustawień użytkownika w katalogu danych programu. Układ i nazwy są takie jak w VS Code. */
export const userDirectory = (dataDirectory: string): string => path.join(dataDirectory, 'User');

export const keybindingsFile = (dataDirectory: string): string => path.join(userDirectory(dataDirectory), 'keybindings.json');

/** Repozytoria, którym użytkownik ufa. Czyta je i zapisuje tylko serwer. */
export const trustedFoldersFile = (dataDirectory: string): string => path.join(dataDirectory, 'trusted-folders.json');
