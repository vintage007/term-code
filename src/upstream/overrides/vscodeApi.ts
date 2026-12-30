/**
 * Zastępuje moduł `vscode`, który w VS Code dostarcza host rozszerzeń. Jest tu tylko to, czego używa warstwa poleceń Gita
 * (`extensions/git/src/git.ts` i `util.ts`). Wpis w `alias` w `build.mjs` i w `paths` w `tsconfig.json`.
 */
import type { IDisposable } from 'vs/base/common/lifecycle.js';
import type { ILogService } from 'vs/platform/log/common/log.js';

export type { CancellationToken } from 'vs/base/common/cancellation.js';
export { CancellationError } from 'vs/base/common/errors.js';
export { Emitter as EventEmitter, type Event } from 'vs/base/common/event.js';
export type { IDisposable as Disposable } from 'vs/base/common/lifecycle.js';
export { URI as Uri } from 'vs/base/common/uri.js';

export type LogOutputChannel = Pick<ILogService, 'trace' | 'info' | 'warn'>;
export interface Progress<T> {
	report(value: T): void;
}

export const env = { remoteName: undefined };

/**
 * Warstwa poleceń Gita czyta tu tylko `git.commandsToLog` i `git.commitShortHashLength`, a tych program nie obsługuje.
 * Obsługiwane ustawienia `git.*` czyta klient (`src/client/settings`).
 */
export const workspace = {
	getConfiguration: (): { get<T>(name: string, defaultValue?: T): T | undefined } => ({ get: (_name, defaultValue) => defaultValue }),
	onDidChangeConfiguration: (): IDisposable => ({ dispose: () => undefined }),
};

export const l10n = {
	t: (message: string, ...args: readonly (string | number)[]): string =>
		message.replace(/\{(\d+)\}/g, (placeholder, index: string) => String(args[Number(index)] ?? placeholder)),
};

export const DiagnosticSeverity = { Error: 0, Warning: 1, Information: 2, Hint: 3 } as const;
