import { logEntry } from '../shared/log.js';
import { isCancellationError, type CancellationToken, type Event, type IServerChannel } from '../upstream/server.js';
import type { ILogService } from '../upstream/log.js';

/** `info` is for what the user notices, `debug` for reading, and `trace` for what happens all the time. */
type Level = 'info' | 'debug' | 'trace';
type Fields = Readonly<Record<string, unknown>>;

export interface ChannelLog {
	readonly name: string;
	/** The other commands are at the `trace` level. */
	readonly levels: Readonly<Record<string, Level>>;
	/** What the command concerns, without content, passwords and typed text. The argument has not been checked yet. */
	readonly describe: (argument: unknown) => object;
}

/** How many paths of one command go to the log. */
const MAX_LISTED = 20;
const isObject = (value: unknown): value is Fields => typeof value === 'object' && value !== null;
const list = (value: unknown): unknown =>
	Array.isArray(value) && value.length > MAX_LISTED ? [...value.slice(0, MAX_LISTED), `… (${value.length} in total)`] : value;
/** Only the listed fields, so that a new one does not reach the log before someone decides that it may. */
const only =
	(...names: string[]) =>
	(argument: unknown): object =>
		isObject(argument) ? Object.fromEntries(names.map(name => [name, list(argument[name])])) : {};

export const FILES_LOG: ChannelLog = {
	name: 'files',
	levels: {
		writeFile: 'info',
		rename: 'info',
		renameFileAtomic: 'info',
		copy: 'info',
		cloneFile: 'info',
		mkdir: 'info',
		delete: 'info',
		readFile: 'debug',
		readFileStream: 'debug',
	},
	describe: argument => {
		const values = Array.isArray(argument) ? argument.filter(isObject) : [],
			paths = values.map(({ path }) => path).filter(path => typeof path === 'string'),
			content = values.find(({ byteLength }) => typeof byteLength === 'number');
		return { path: paths[0], to: paths[1], bytes: content?.['byteLength'] };
	},
};

export const GIT_LOG: ChannelLog = {
	name: 'git',
	levels: {
		...Object.fromEntries(
			[
				...['trust', 'stage', 'unstage', 'remove', 'restore', 'clean', 'commit', 'checkout', 'deleteBranch', 'popStash', 'fetch', 'pull'],
				...['push', 'publish', 'revert', 'cherryPick', 'reset', 'undoCommit', 'createTag', 'continueOperation', 'abort', 'answer'],
			].map(command => [command, 'info' as const]),
		),
		content: 'debug',
		refs: 'debug',
		history: 'debug',
		fileHistory: 'debug',
		compare: 'debug',
	},
	describe: only(
		...['folder', 'root', 'path', 'paths', 'version', 'all', 'amend', 'ref', 'newBranch', 'localChanges', 'name', 'force', 'remote'],
		...['mode', 'evenIfRebased', 'overwriteBranch', 'scope', 'limit', 'original', 'modified', 'commit', 'evenIfMerge', 'keepChanges', 'id'],
	),
};

export const SEARCH_LOG: ChannelLog = { name: 'search', levels: { files: 'debug' }, describe: only('folder', 'cacheKey') };

export const TERMINAL_LOG: ChannelLog = { name: 'terminal', levels: {}, describe: only('id', 'cwd', 'columns', 'rows', 'characters') };

export const RECOVERY_LOG: ChannelLog = { name: 'recovery', levels: { take: 'debug', preserve: 'info' }, describe: only('file') };

/** Writes the client's commands to the log: what they concerned, how long they took and how they ended. */
export class LoggedChannel<T> implements IServerChannel<T> {
	constructor(
		private readonly channel: IServerChannel<T>,
		private readonly log: ILogService,
		private readonly options: ChannelLog,
	) {}

	async call<R>(context: T, command: string, argument?: unknown, token?: CancellationToken): Promise<R> {
		const level = this.levelOf(command),
			event = `${this.options.name}.${command}`,
			details = this.options.describe(argument),
			start = performance.now(),
			elapsed = (): number => Math.round(performance.now() - start);
		if (level === 'info') {
			// If the command never ends, this is the only trace of it.
			this.log.debug(logEntry(`${event} started`, details));
		}
		try {
			const result = await this.channel.call<R>(context, command, argument, token);
			this.log[level](logEntry(event, { ...details, ms: elapsed() }));
			return result;
		} catch (error) {
			const isFailure = level === 'info' && !isCancellationError(error);
			this.log[isFailure ? 'warn' : level](logEntry(`${event} failed`, { ...details, ms: elapsed(), error: error.message }));
			throw error;
		}
	}

	listen<R>(context: T, event: string, argument?: unknown): Event<R> {
		this.log[this.levelOf(event)](logEntry(`${this.options.name}.${event}`, this.options.describe(argument)));
		return this.channel.listen<R>(context, event, argument);
	}

	private levelOf(command: string): Level {
		return Object.hasOwn(this.options.levels, command) ? this.options.levels[command]! : 'trace';
	}
}
