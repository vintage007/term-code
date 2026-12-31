import * as fs from 'node:fs';
import * as path from 'node:path';
import { MAX_LOG_FILES } from '../shared/limits.js';
import { AbstractLogger, LogLevel } from '../upstream/server.js';

/** A log in a file accessible only to the user. Writing is synchronous, so that it survives a crash of the process. */
export class FileLogger extends AbstractLogger {
	private readonly descriptor: number;

	constructor(directory: string, name: string) {
		super();
		this.setLevel(LogLevel.Info);
		fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
		removeOldLogs(directory);
		this.descriptor = fs.openSync(path.join(directory, `${timestamp()}-${process.pid}-${name}.log`), 'a', 0o600);
	}

	override trace(message: string): void {
		this.write(LogLevel.Trace, 'trace', message);
	}
	override debug(message: string): void {
		this.write(LogLevel.Debug, 'debug', message);
	}
	override info(message: string): void {
		this.write(LogLevel.Info, 'info', message);
	}
	override warn(message: string): void {
		this.write(LogLevel.Warning, 'warn', message);
	}
	override error(message: string | Error): void {
		this.write(LogLevel.Error, 'error', message instanceof Error ? (message.stack ?? message.message) : message);
	}
	override flush(): void {}

	/** We do not log arguments: VS Code may pass the environment or content in them. */
	private write(level: LogLevel, label: string, message: string): void {
		if (this.canLog(level)) {
			fs.writeSync(this.descriptor, `${new Date().toISOString()} [${label}] ${message}\n`);
		}
	}
}

const timestamp = () => new Date().toISOString().replace(/[:.]/g, '-');

function removeOldLogs(directory: string): void {
	const logs = fs
		.readdirSync(directory)
		.filter(name => name.endsWith('.log'))
		.sort();
	for (const name of logs.slice(0, Math.max(0, logs.length - MAX_LOG_FILES + 1))) {
		fs.rmSync(path.join(directory, name), { force: true });
	}
}
