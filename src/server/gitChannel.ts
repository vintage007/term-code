import * as path from 'node:path';
import { MAX_COMMIT_MESSAGE_LENGTH, MAX_GIT_PATHS, MAX_PATH_LENGTH } from '../shared/limits.js';
import type { GitChannelCommands, GitVersion } from '../shared/protocol.js';
import { CancellationToken, VSBuffer, type Event, type ILogService, type IServerChannel } from '../upstream/git.js';
import { GitRepositories } from './git.js';
import type { TrustStore } from './trust.js';

type Handlers = {
	[K in keyof GitChannelCommands]: (argument: Fields, token: CancellationToken) => Promise<GitChannelCommands[K]['result']>;
};
type Fields = Readonly<Record<string, unknown>>;

const VERSIONS: readonly GitVersion[] = ['head', 'index'];

/** Sprawdza polecenia klienta i przekazuje je do Gita. */
export class GitChannel implements IServerChannel<unknown> {
	private readonly handlers: Handlers;

	constructor(trust: TrustStore, log: ILogService) {
		const git = new GitRepositories(trust, log);
		this.handlers = {
			status: ({ folder }, token) => git.status(parseFolder(folder), token),
			trust: ({ folder, root }) => git.trust(parseFolder(folder), parseFolder(root)),
			content: async ({ folder, path: file, version }) => {
				const bytes = await git.content(parseFolder(folder), parsePath(file), parseVersion(version));
				return bytes && VSBuffer.wrap(bytes);
			},
			stage: ({ folder, paths }) => git.stage(parseFolder(folder), parsePaths(paths)),
			unstage: ({ folder, paths }) => git.unstage(parseFolder(folder), parsePaths(paths)),
			remove: ({ folder, paths }) => git.remove(parseFolder(folder), parsePaths(paths)),
			restore: ({ folder, paths }) => git.restore(parseFolder(folder), parsePaths(paths)),
			clean: ({ folder, paths }) => git.clean(parseFolder(folder), parsePaths(paths)),
			commit: ({ folder, message, all }) => git.commit(parseFolder(folder), parseMessage(message), all === true),
		};
	}

	async call<T>(_context: unknown, command: string, argument?: unknown, token = CancellationToken.None): Promise<T> {
		if (!Object.hasOwn(this.handlers, command)) {
			throw new Error(`Nieznane polecenie ${command}`);
		}
		return (await this.handlers[command as keyof GitChannelCommands]((argument ?? {}) as Fields, token)) as T;
	}

	listen<T>(): Event<T> {
		throw new Error('Kanał nie ma zdarzeń');
	}
}

function parseFolder(value: unknown): string {
	if (!isPath(value) || !path.isAbsolute(value)) {
		throw new Error('Niepoprawny katalog repozytorium');
	}
	return value;
}

/**
 * Pusta lista oznaczałaby dla Gita wszystkie pliki. Ukośnik wsteczny VS Code zamienia na zwykły, więc polecenie trafiłoby
 * w inny plik, niż wybrał użytkownik.
 */
function parsePaths(value: unknown): string[] {
	if (!Array.isArray(value) || !value.length || value.length > MAX_GIT_PATHS) {
		throw new Error('Niepoprawna lista plików');
	}
	return value.map(parsePath);
}
function parsePath(value: unknown): string {
	// Katalogów nie przyjmujemy, bo Git nie podaje ich na liście zmian, a polecenie objęłoby całą ich zawartość.
	const isFile = isPath(value) && path.normalize(value) === value && value !== '.' && !value.endsWith('/');
	if (!isFile || path.isAbsolute(value) || value.split('/')[0] === '..') {
		throw new Error('Niepoprawna ścieżka w repozytorium');
	}
	if (value.includes('\\')) {
		throw new Error(`Files with a backslash in the name are not supported: '${value}'`);
	}
	return value;
}
const isPath = (value: unknown): value is string =>
	typeof value === 'string' && value !== '' && value.length <= MAX_PATH_LENGTH && !value.includes('\0');

function parseVersion(value: unknown): GitVersion {
	const version = VERSIONS.find(candidate => candidate === value);
	if (!version) {
		throw new Error('Niepoprawna wersja pliku');
	}
	return version;
}

function parseMessage(value: unknown): string {
	if (typeof value !== 'string' || !value.trim() || value.length > MAX_COMMIT_MESSAGE_LENGTH) {
		throw new Error('Niepoprawny opis commita');
	}
	return value;
}
