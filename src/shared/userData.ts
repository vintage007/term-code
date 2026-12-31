import * as path from 'node:path';

/** The user's settings folder in the program's data folder. The layout and names are the same as in VS Code. */
export const userDirectory = (dataDirectory: string): string => path.join(dataDirectory, 'User');

export const keybindingsFile = (dataDirectory: string): string => path.join(userDirectory(dataDirectory), 'keybindings.json');

export const settingsFile = (dataDirectory: string): string => path.join(userDirectory(dataDirectory), 'settings.json');

export const logDirectory = (dataDirectory: string): string => path.join(dataDirectory, 'logs');

/** Repositories that the user trusts. Only the server reads and writes them. */
export const trustedFoldersFile = (dataDirectory: string): string => path.join(dataDirectory, 'trusted-folders.json');
