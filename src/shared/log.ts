/** Log files of the client and the server: how they are named, what an entry looks like and how long they stay. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { LOG_RETENTION_MS, MAX_LOG_ENTRY_LENGTH, MAX_LOG_FILE_BYTES, MAX_LOG_FOLDER_BYTES } from './limits.js';

export type LogName = 'client' | 'server';

/** Also the names from version 0.1.0. The user may choose a folder with other files, and those are not ours to delete. */
const LOG_FILE = /^\d{4}-\d\d-\d\d[T_][\dTZ-]+-(client|server)(-\d+)?\.log$/;
/** Programs started in the same second. */
const MAX_NAME_ATTEMPTS = 100;
/** `https://user:token@host`: Git repeats the address of a server in its messages. */
const URL_CREDENTIALS = /(\b[a-z][a-z\d+.-]{0,20}:\/\/)[^\s/]+@/gi;
/** All control characters except the end of a line. An entry could otherwise change the terminal in which someone reads the file. */
const CONTROL_CHARACTERS = /[\x00-\x09\x0b-\x1f\x7f-\x9f\u2028\u2029]/g;

/**
 * A log that only the user can read. Every start and every day has its own file. Writing is synchronous, so that the last entries survive
 * a crash of the process.
 */
export class LogFile {
	/** Why the last entry could not be saved, e.g. a full disk. */
	failure: string | undefined;
	private descriptor: number | undefined;
	private day = '';
	private size = 0;

	constructor(
		private readonly directory: string,
		private readonly name: LogName,
		private readonly now: () => Date = () => new Date(),
	) {}

	write(level: string, message: string): void {
		const time = localTime(this.now()),
			entry = `${time} [${level}] ${clean(message)}\n`;
		try {
			fs.writeSync(this.fileFor(time, Buffer.byteLength(entry)), entry);
			this.failure = undefined;
		} catch (error) {
			// The log must not stop the editor: with a full disk the user still has to save or delete something.
			this.failure = error.message;
		}
	}

	close(): void {
		if (this.descriptor !== undefined) {
			fs.closeSync(this.descriptor);
			this.descriptor = undefined;
		}
	}

	private fileFor(time: string, bytes: number): number {
		const day = time.slice(0, 'YYYY-MM-DD'.length);
		if (this.descriptor === undefined || day !== this.day || this.size + bytes > MAX_LOG_FILE_BYTES) {
			this.close();
			fs.mkdirSync(this.directory, { recursive: true, mode: 0o700 });
			removeOldLogs(this.directory, this.now().getTime());
			this.descriptor = createFile(this.directory, time, this.name);
			this.day = day;
			this.size = 0;
		}
		this.size += bytes;
		return this.descriptor;
	}
}

/** An event with details as JSON, so that the file can be both read and searched by a program. */
export const logEntry = (event: string, details?: object): string => (details ? `${event} ${JSON.stringify(details)}` : event);

/** The user's local time with its offset from UTC, e.g. `2026-12-31T20:30:05.123+01:00`. */
function localTime(date: Date): string {
	const offset = -date.getTimezoneOffset(),
		pad = (value: number): string => String(Math.trunc(value)).padStart(2, '0'),
		local = new Date(date.getTime() + offset * 60_000).toISOString().slice(0, -1);
	return `${local}${offset < 0 ? '-' : '+'}${pad(Math.abs(offset) / 60)}:${pad(Math.abs(offset) % 60)}`;
}

function clean(message: string): string {
	const hidden = message.length - MAX_LOG_ENTRY_LENGTH,
		text = hidden > 0 ? `${message.slice(0, MAX_LOG_ENTRY_LENGTH)}… (${hidden} more characters)` : message;
	return (
		text
			.replace(URL_CREDENTIALS, '$1***@')
			.replace(CONTROL_CHARACTERS, character => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`)
			// Text from outside must not look like a separate entry.
			.replace(/\n/g, '\n\t')
	);
}

/** A new file every time: an existing one, or a link placed under this name, could belong to someone else. */
function createFile(directory: string, time: string, name: LogName): number {
	const start = time.slice(0, 'YYYY-MM-DDTHH:MM:SS'.length).replace('T', '_').replaceAll(':', '-');
	for (let attempt = 1; ; attempt++) {
		const file = path.join(directory, `${start}-${name}${attempt > 1 ? `-${attempt}` : ''}.log`);
		try {
			return fs.openSync(file, 'ax', 0o600);
		} catch (error) {
			if (error.code !== 'EEXIST' || attempt === MAX_NAME_ATTEMPTS) {
				throw error;
			}
		}
	}
}

/** For a start without a log: one that was turned on only once must not stay longer than the others. */
export function cleanLogs(directory: string): void {
	try {
		removeOldLogs(directory, Date.now());
	} catch {
		// Usually there is no such folder. Nobody asked for a log, so another reason is not worth a message either.
	}
}

/** The time of the last entry decides, so the file of a program that has been running for a long time stays. */
function removeOldLogs(directory: string, now: number): void {
	const logs = fs
		.readdirSync(directory)
		.filter(name => LOG_FILE.test(name))
		.flatMap(name => {
			const file = path.join(directory, name),
				// Another term-code may be deleting the same files.
				stat = fs.lstatSync(file, { throwIfNoEntry: false });
			return stat ? [{ file, size: stat.size, changed: stat.mtimeMs }] : [];
		})
		.sort((a, b) => b.changed - a.changed);
	let total = 0;
	for (const { file, size, changed } of logs) {
		total += size;
		if (now - changed > LOG_RETENTION_MS || total > MAX_LOG_FOLDER_BYTES) {
			fs.rmSync(file, { force: true });
		}
	}
}
