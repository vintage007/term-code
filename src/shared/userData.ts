import * as path from 'node:path';

/** Katalog ustawień użytkownika w katalogu danych programu. Układ i nazwy są takie jak w VS Code. */
export const userDirectory = (dataDirectory: string): string => path.join(dataDirectory, 'User');

export const keybindingsFile = (dataDirectory: string): string => path.join(userDirectory(dataDirectory), 'keybindings.json');
