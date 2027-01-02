import { logEntry } from '../shared/log.js';
import { isCancellationError } from '../upstream/editor.js';
import type { ILogService } from '../upstream/log.js';
import type { InputEvent } from './terminal/input.js';
import type { Severity } from './workbench/views.js';

/** Moving around and deleting characters. In the ordinary log they would hide everything else. */
const ROUTINE_COMMAND = /^(cursor|scroll|delete(Left|Right|Word)|list\.(focus|select)|quickInput\.(?!accept)|tab$|outdent$)/;

/**
 * Writes what the user does to the log. What the user types is only at the `trace` level, which has to be turned on, because it may
 * contain secrets; a password for Git or SSH is not even there. File operations and Git are in the log of the server.
 */
export class ActionLog {
	private isQuitting = false;

	constructor(private readonly log: ILogService) {}

	/**
	 * Call before closing the connection. That cancels what is still being read, and a file service wraps it in an ordinary error. From now on
	 * failures are not errors: the log only says what quitting interrupted.
	 */
	quitting(): void {
		this.isQuitting = true;
	}

	/** Something happened in the window. */
	event(name: string, details?: object): void {
		this.log.info(logEntry(name, details));
	}

	/** Runs a command. The start is separate, so that the log also shows a command that never ended. */
	async command(id: string, file: string | undefined, run: () => unknown): Promise<void> {
		const level = ROUTINE_COMMAND.test(id) ? 'debug' : 'info',
			start = performance.now(),
			end = (name: string, details?: object): string => logEntry(name, { id, ms: Math.round(performance.now() - start), ...details });
		this.log[level](logEntry('command', { id, file }));
		try {
			await run();
			this.log[level](end('command done'));
		} catch (error) {
			if (this.isQuitting || isCancellationError(error)) {
				this.log[level](end('command cancelled'));
			} else {
				this.log.warn(end('command failed', { error: error.message }));
			}
			throw error;
		}
	}

	/** A message that the user sees, unless the window is already gone. */
	notification(severity: Severity, message: string): void {
		if (this.isQuitting) {
			this.event('interrupted by quitting', { message });
		} else {
			this.log[severity](logEntry('notification', { message }));
		}
	}

	/** A key, text or the mouse. */
	input(event: InputEvent, isPassword: boolean): void {
		this.log.trace(logEntry('input', isPassword && !('x' in event) ? { type: event.type, isPassword } : event));
	}
}
