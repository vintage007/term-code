import { GitError, GitErrorCodes } from '../upstream/git.js';

const MAX_ERROR_LENGTH = 500;
const FORCE_PUSH_REJECTED =
	'Can\'t force push refs to remote. The tip of the remote-tracking branch has been updated since the last checkout. Try running "Pull" first to pull the latest changes from the remote branch first.';
/** A password in an address, e.g. `https://me:secret@server`. There is no reason to show it on the screen. */
const URL_PASSWORD = /(\/\/[^/:@\s]*):[^/@\s]*@/g;

export const withoutPassword = (text: string): string => text.replace(URL_PASSWORD, '$1@');

/** Messages from `commands.ts` from the Git extension in VS Code. */
const MESSAGES: Readonly<Record<string, string>> = {
	[GitErrorCodes.NoUserNameConfigured]: 'Make sure you configure your "user.name" and "user.email" in git.',
	[GitErrorCodes.NoUserEmailConfigured]: 'Make sure you configure your "user.name" and "user.email" in git.',
	[GitErrorCodes.Conflict]: 'There are merge conflicts. Please resolve them before committing your changes.',
	[GitErrorCodes.StashConflict]: 'There are merge conflicts while applying the stash. Please resolve them before committing your changes.',
	[GitErrorCodes.ForcePushWithLeaseRejected]: FORCE_PUSH_REJECTED,
	[GitErrorCodes.ForcePushWithLeaseIfIncludesRejected]: FORCE_PUSH_REJECTED,
};
/** Errors that Git describes in words that do not say what to do. */
const EXPLANATIONS: readonly (readonly [pattern: RegExp, message: string])[] = [
	[
		// GPG asks with its own program, which has no screen here. An older Git does not pass the reason on.
		/^gpg: signing failed: (Inappropriate ioctl for device|No pinentry)|^error: gpg failed to sign the data$/m,
		"Git can't sign. If your key has a passphrase, sign anything in a terminal first, so that GPG remembers it.",
	],
	[/^fatal: no tag message\?/m, 'Your Git settings sign every tag, and a signed tag needs a message.'],
];
const PUSH_REJECTED = 'Can\'t push refs to remote. Try running "Pull" first to integrate your changes.';

/** The protocol passes only the message on to the client, and the reason is in what Git printed. */
export function readableError(error: unknown): unknown {
	if (!(error instanceof GitError)) {
		return error;
	}
	const { stdout = '', stderr = '' } = error;
	// The next conflict during a rebase has no code of its own in VS Code.
	const code = error.gitErrorCode ?? (/^CONFLICT \(/m.test(stdout) ? GitErrorCodes.Conflict : ''),
		message = MESSAGES[code] ?? EXPLANATIONS.find(([pattern]) => pattern.test(stderr))?.[1];
	if (message) {
		return new Error(message, { cause: error });
	}
	// `[remote rejected]` is a refusal by the server, e.g. for a protected branch. Pulling changes would not help, and the server gives the
	// reason.
	if (code === GitErrorCodes.PushRejected && /! \[rejected\]/.test(stderr)) {
		return new Error(PUSH_REJECTED, { cause: error });
	}
	const lines = `${stderr}\n${stdout}`
		.split(/[\r\n]+/)
		.map(line => line.trim().replace(/^(error|fatal): /, ''))
		.filter(line => line && !/^(hint:|\[GNUPG:\])/.test(line));
	return new Error(`Git: ${withoutPassword(lines.join(' ')).slice(0, MAX_ERROR_LENGTH) || error.message}`, { cause: error });
}
