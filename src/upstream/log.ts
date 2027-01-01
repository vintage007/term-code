/** The VS Code log service that writes to our files. */
import { LogFile, type LogName } from '../shared/log.js';
import { AbstractLogger, LogLevel, LogLevelToString, parseLogLevel as parse } from 'vs/platform/log/common/log.js';
import { LogService } from 'vs/platform/log/common/logService.js';

export { LogLevel, LogLevelToString, NullLogService, type ILogService } from 'vs/platform/log/common/log.js';

class FileLogger extends AbstractLogger {
	constructor(
		private readonly file: LogFile,
		level: LogLevel,
	) {
		super();
		this.setLevel(level);
	}

	override trace(message: string): void {
		this.write(LogLevel.Trace, message);
	}
	override debug(message: string): void {
		this.write(LogLevel.Debug, message);
	}
	override info(message: string): void {
		this.write(LogLevel.Info, message);
	}
	override warn(message: string): void {
		this.write(LogLevel.Warning, message);
	}
	override error(message: string | Error): void {
		this.write(LogLevel.Error, message);
	}
	override flush(): void {}

	/** We do not log arguments: VS Code may pass the environment or content in them. */
	private write(level: LogLevel, message: unknown): void {
		if (this.canLog(level)) {
			// VS Code passes an error also where the type promises a text, e.g. `trace(err)` after a lost connection.
			this.file.write(LogLevelToString(level), message instanceof Error ? (message.stack ?? message.message) : String(message));
		}
	}
}

/** The level from the command line, with the names from VS Code. */
export function parseLogLevel(name: string): LogLevel {
	const level = parse(name);
	if (level === undefined) {
		throw new Error(`Unknown log level '${name}'. Use error, warn, info, debug, trace or off.`);
	}
	return level;
}

export class FileLogService extends LogService {
	private readonly file: LogFile;

	constructor(directory: string, name: LogName, level: LogLevel) {
		const file = new LogFile(directory, name);
		super(new FileLogger(file, level));
		this.file = file;
	}

	/** Why the last entry could not be saved. */
	get failure(): string | undefined {
		return this.file.failure;
	}
}
