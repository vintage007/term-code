import * as path from 'node:path';
import { MAX_COMMIT_MESSAGE_LENGTH, MAX_GIT_PATHS, MAX_GIT_REF_LENGTH, MAX_PATH_LENGTH } from '../shared/limits.js';
import type { GitChannelCommands, GitLocalChanges, GitPull, GitRefName, GitVersion } from '../shared/protocol.js';
import { CancellationToken, VSBuffer, type Event, type ILogService, type IServerChannel } from '../upstream/git.js';
import { isAnswer, type Askpass } from './askpass.js';
import { GitRepositories } from './git.js';
import type { TrustStore } from './trust.js';

type Handlers = {
	[K in keyof GitChannelCommands]: (argument: Fields, token: CancellationToken) => Promise<GitChannelCommands[K]['result']>;
};
type Fields = Readonly<Record<string, unknown>>;

const VERSIONS: readonly GitVersion[] = ['head', 'index'],
	REF_TYPES: readonly GitRefName['type'][] = ['branch', 'remoteBranch', 'tag'],
	LOCAL_CHANGES: readonly GitLocalChanges[] = ['keep', 'stash', 'migrate', 'discard'],
	PULL_MODES: readonly GitPull['mode'][] = ['default', 'merge', 'rebase'];

/** Sprawdza polecenia klienta i przekazuje je do Gita. */
export class GitChannel implements IServerChannel<unknown> {
	private readonly handlers: Handlers;

	constructor(
		trust: TrustStore,
		private readonly askpass: Askpass,
		log: ILogService,
	) {
		const git = new GitRepositories(trust, askpass, log);
		this.handlers = {
			status: ({ folder }, token) => git.status(parseFolder(folder), token),
			head: ({ folder }) => git.head(parseFolder(folder)),
			trust: ({ folder, root }) => git.trust(parseFolder(folder), parseFolder(root)),
			content: async ({ folder, path: file, version }) => {
				const bytes = await git.content(parseFolder(folder), parsePath(file), parseChoice(version, VERSIONS));
				return bytes && VSBuffer.wrap(bytes);
			},
			stage: ({ folder, paths }) => git.stage(parseFolder(folder), parsePaths(paths)),
			unstage: ({ folder, paths }) => git.unstage(parseFolder(folder), parsePaths(paths)),
			remove: ({ folder, paths }) => git.remove(parseFolder(folder), parsePaths(paths)),
			restore: ({ folder, paths }) => git.restore(parseFolder(folder), parsePaths(paths)),
			clean: ({ folder, paths }) => git.clean(parseFolder(folder), parsePaths(paths)),
			commit: ({ folder, message, all }) => git.commit(parseFolder(folder), parseMessage(message), all === true),
			refs: ({ folder }) => git.refs(parseFolder(folder)),
			checkout: ({ folder, ref, newBranch, localChanges }) =>
				git.checkout({
					folder: parseFolder(folder),
					ref: ref === undefined ? undefined : parseRef(ref),
					newBranch: newBranch === undefined ? undefined : parseRefName(newBranch),
					localChanges: parseChoice(localChanges, LOCAL_CHANGES),
				}),
			deleteBranch: ({ folder, name, force }) => git.deleteBranch(parseFolder(folder), parseRefName(name), force === true),
			popStash: ({ folder }) => git.popStash(parseFolder(folder)),
			fetch: ({ folder, remote, all }) =>
				git.fetch(parseFolder(folder), remote === undefined ? undefined : parseRefName(remote), all === true),
			pull: ({ folder, mode, evenIfRebased }) =>
				git.pull({ folder: parseFolder(folder), mode: parseChoice(mode, PULL_MODES), evenIfRebased: evenIfRebased === true }),
			push: ({ folder }) => git.push(parseFolder(folder)),
			publish: ({ folder, remote }) => git.publish(parseFolder(folder), parseRefName(remote)),
			continueRebase: ({ folder }) => git.continueRebase(parseFolder(folder)),
			abort: ({ folder }) => git.abort(parseFolder(folder)),
			answer: async ({ id, answer }) => {
				if (typeof id !== 'number' || (answer !== undefined && !isAnswer(answer))) {
					throw new Error('Niepoprawna odpowiedź na pytanie Gita');
				}
				askpass.answer(id, answer);
			},
		};
	}

	async call<T>(_context: unknown, command: string, argument?: unknown, token = CancellationToken.None): Promise<T> {
		if (!Object.hasOwn(this.handlers, command)) {
			throw new Error(`Nieznane polecenie ${command}`);
		}
		return (await this.handlers[command as keyof GitChannelCommands]((argument ?? {}) as Fields, token)) as T;
	}

	listen<T>(_context: unknown, event: string): Event<T> {
		if (event !== 'prompt') {
			throw new Error(`Nieznane zdarzenie ${event}`);
		}
		return this.askpass.onDidChange as Event<unknown> as Event<T>;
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

function parseChoice<T>(value: unknown, choices: readonly T[]): T {
	if (!choices.includes(value as T)) {
		throw new Error('Niepoprawna wartość');
	}
	return value as T;
}

function parseRef(value: unknown): GitRefName {
	const { type, name } = (value ?? {}) as Fields;
	return { type: parseChoice(type, REF_TYPES), name: parseRefName(name) };
}
/** Resztę zasad nazewnictwa sprawdza Git. Nazwa z minusem na początku byłaby dla niego opcją. */
function parseRefName(value: unknown): string {
	if (typeof value !== 'string' || !value || value.length > MAX_GIT_REF_LENGTH || value.startsWith('-') || value.includes('\0')) {
		throw new Error('Niepoprawna nazwa gałęzi');
	}
	return value;
}

function parseMessage(value: unknown): string {
	if (typeof value !== 'string' || !value.trim() || value.length > MAX_COMMIT_MESSAGE_LENGTH) {
		throw new Error('Niepoprawny opis commita');
	}
	return value;
}
