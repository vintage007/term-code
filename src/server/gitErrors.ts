import { GitError, GitErrorCodes } from '../upstream/git.js';

const MAX_ERROR_LENGTH = 500;
const FORCE_PUSH_REJECTED =
	'Can\'t force push refs to remote. The tip of the remote-tracking branch has been updated since the last checkout. Try running "Pull" first to pull the latest changes from the remote branch first.';
/** Hasło w adresie, np. `https://ja:tajne@serwer`. Nie ma go po co pokazywać na ekranie. */
const URL_PASSWORD = /(\/\/[^/:@\s]*):[^/@\s]*@/g;

export const withoutPassword = (text: string): string => text.replace(URL_PASSWORD, '$1@');

/** Komunikaty z `commands.ts` z rozszerzenia Git w VS Code. */
const MESSAGES: Readonly<Record<string, string>> = {
	[GitErrorCodes.NoUserNameConfigured]: 'Make sure you configure your "user.name" and "user.email" in git.',
	[GitErrorCodes.NoUserEmailConfigured]: 'Make sure you configure your "user.name" and "user.email" in git.',
	[GitErrorCodes.Conflict]: 'There are merge conflicts. Please resolve them before committing your changes.',
	[GitErrorCodes.StashConflict]: 'There are merge conflicts while applying the stash. Please resolve them before committing your changes.',
	[GitErrorCodes.ForcePushWithLeaseRejected]: FORCE_PUSH_REJECTED,
	[GitErrorCodes.ForcePushWithLeaseIfIncludesRejected]: FORCE_PUSH_REJECTED,
};
const PUSH_REJECTED = 'Can\'t push refs to remote. Try running "Pull" first to integrate your changes.';

/** Protokół przekazuje klientowi tylko komunikat, a powód jest w tym, co wypisał Git. */
export function readableError(error: unknown): unknown {
	if (!(error instanceof GitError)) {
		return error;
	}
	const { stdout = '', stderr = '' } = error;
	// Następny konflikt w trakcie rebase nie ma w VS Code własnego kodu.
	const code = error.gitErrorCode ?? (/^CONFLICT \(/m.test(stdout) ? GitErrorCodes.Conflict : ''),
		message = MESSAGES[code];
	if (message) {
		return new Error(message, { cause: error });
	}
	// `[remote rejected]` to odmowa serwera, np. chronionej gałęzi. Pobranie zmian by nie pomogło, a powód podaje serwer.
	if (code === GitErrorCodes.PushRejected && /! \[rejected\]/.test(stderr)) {
		return new Error(PUSH_REJECTED, { cause: error });
	}
	const lines = `${stderr}\n${stdout}`
		.split(/[\r\n]+/)
		.map(line => line.trim().replace(/^(error|fatal): /, ''))
		.filter(line => line && !line.startsWith('hint:'));
	return new Error(`Git: ${withoutPassword(lines.join(' ')).slice(0, MAX_ERROR_LENGTH) || error.message}`, { cause: error });
}
