import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { MAX_GIT_REFS } from '../shared/limits.js';
import type {
	GitChannelCommands,
	GitCheckout,
	GitHead,
	GitOperation,
	GitPull,
	GitRef,
	GitRevision,
	GitUpstream,
} from '../shared/protocol.js';
import { ForcePushMode, GitError, GitErrorCodes, RefType, type Branch, type Repository } from '../upstream/git.js';
import { withoutPassword } from './gitErrors.js';

/** Actions on branches and other servers. The order of steps is from `repository.ts` and `commands.ts` in VS Code. */

const exists = (file: string): Promise<boolean> =>
	fs.stat(file).then(
		() => true,
		() => false,
	);

/** Rebase comes first, because it merges and copies commits itself, so it also leaves the other files. */
const OPERATION_FILES: readonly (readonly [file: string, operation: GitOperation])[] = [
	['rebase-merge', 'rebase'],
	['rebase-apply', 'rebase'],
	['MERGE_HEAD', 'merge'],
	['CHERRY_PICK_HEAD', 'cherryPick'],
	['REVERT_HEAD', 'revert'],
];
export async function readOperation({ dotGit }: Repository): Promise<GitOperation | undefined> {
	const found = await Promise.all(OPERATION_FILES.map(([file]) => exists(path.join(dotGit.path, file))));
	return OPERATION_FILES[found.indexOf(true)]?.[1];
}

export async function readHead(root: string, repository: Repository): Promise<GitHead> {
	const [head, remotes, operation] = await Promise.all([
		repository.getHEAD().catch(() => undefined),
		repository.getRemotes(),
		readOperation(repository),
	]);
	// In a repository without commits the branch has a name but does not exist yet.
	const branch = head?.name === undefined ? undefined : await repository.getBranch(head.name).catch(() => undefined);
	return {
		kind: 'ready',
		root,
		branch: head?.name,
		tag: head?.commit && (await findTag(repository)),
		commit: branch?.commit ?? head?.commit,
		upstream: branch && toUpstream(branch),
		remotes: remotes.map(({ name, fetchUrl, pushUrl, isReadOnly }) => {
			const url = pushUrl ?? fetchUrl;
			return { name, url: url && withoutPassword(url), isReadOnly };
		}),
		operation,
	};
}

const toUpstream = ({ upstream, ahead = 0, behind = 0 }: Branch): GitUpstream | undefined =>
	upstream && { remote: upstream.remote, name: upstream.name, ahead, behind };

/** VS Code loads all tags for this, and we check it every few seconds. */
async function findTag(repository: Repository): Promise<string | undefined> {
	const { stdout } = await repository.exec(['for-each-ref', '--points-at=HEAD', '--count=1', '--format=%(refname:strip=2)', 'refs/tags']);
	return stdout.trim() || undefined;
}

const REF_TYPES = { [RefType.Head]: 'branch', [RefType.RemoteHead]: 'remoteBranch', [RefType.Tag]: 'tag' } as const;

export async function readRefs(repository: Repository): Promise<GitChannelCommands['refs']['result']> {
	const refs = await repository.getRefs({ includeCommitDetails: true, sort: 'creatordate', count: MAX_GIT_REFS });
	return {
		// `origin/HEAD` only points to the default branch, which is on the list separately.
		refs: refs.map(toRef).filter(({ type, name }) => !(type === 'remoteBranch' && name.endsWith('/HEAD'))),
		isIncomplete: refs.length >= MAX_GIT_REFS,
	};
}
const toRef = ({ type, name = '', commit, commitDetails, ahead, behind }: Branch): GitRef => ({
	type: REF_TYPES[type],
	name,
	commit,
	date: commitDetails?.commitDate?.getTime(),
	message: commitDetails?.message,
	ahead,
	behind,
});

export async function checkout(
	repository: Repository,
	{ ref, newBranch, localChanges }: Omit<GitCheckout, 'folder'>,
): Promise<'done' | 'blocked'> {
	const target = newBranch === undefined ? await checkoutTarget(repository, ref) : ['-b', newBranch, '--no-track', ...startPoint(ref)];
	// `checkout` from VS Code cannot discard changes. `-f` overwrites only the files that get in the way of the switch.
	const run = (): Promise<unknown> => repository.exec(['checkout', '-q', ...(localChanges === 'discard' ? ['-f'] : []), ...target]);
	if (localChanges === 'stash' || localChanges === 'migrate') {
		await stashAround(repository, run, localChanges === 'migrate');
		return 'done';
	}
	try {
		await run();
		return 'done';
	} catch (error) {
		if (isBlockedByChanges(error)) {
			return 'blocked';
		}
		throw error;
	}
}

/** For a branch from another server, switches to the local branch connected to it, and creates one when there is none. */
async function checkoutTarget(repository: Repository, ref: GitRevision | undefined): Promise<string[]> {
	if (!ref) {
		throw new Error('No branch to switch to');
	}
	if (ref.type === 'tag') {
		return [`refs/tags/${ref.name}`];
	}
	if (ref.type === 'commit') {
		return ['--detach', ref.name];
	}
	if (ref.type === 'branch') {
		return [ref.name];
	}
	const [tracking] = await repository.findTrackingBranches(ref.name);
	return tracking?.name ? [tracking.name] : ['--track', ref.name];
}

/** The full name, because a branch and a tag may have the same name. */
const REF_PREFIXES: Readonly<Record<GitRevision['type'], string>> = {
	branch: 'refs/heads/',
	remoteBranch: 'refs/remotes/',
	tag: 'refs/tags/',
	commit: '',
};
export const fullName = ({ type, name }: GitRevision): string => REF_PREFIXES[type] + name;
const startPoint = (ref: GitRevision | undefined): string[] => (ref ? [fullName(ref)] : []);

/** VS Code skips files that Git does not track, and they may get in the way too. */
const isBlockedByChanges = (error: unknown): boolean =>
	error instanceof GitError &&
	(error.gitErrorCode === GitErrorCodes.DirtyWorkTree || /would be overwritten by checkout/.test(error.stderr ?? ''));

/** Stashes changes for the time of an operation. When the operation fails, the changes go back in place. */
async function stashAround(repository: Repository, action: () => Promise<unknown>, restoreAfter: boolean): Promise<void> {
	const count = (await repository.getStashes()).length;
	await repository.createStash(undefined, true);
	if ((await repository.getStashes()).length === count) {
		// Git does not report this as an error, and restoring would reach for changes stashed at another time.
		throw new Error('There are no changes to stash.');
	}
	try {
		await action();
	} catch (error) {
		await repository.popStash(undefined, { reinstateStagedChanges: true });
		throw error;
	}
	if (restoreAfter) {
		await repository.popStash();
	}
}

export async function popStash(repository: Repository): Promise<void> {
	if (!(await repository.getStashes()).length) {
		throw new Error('There are no stashes in the repository.');
	}
	await repository.popStash();
}

export async function deleteBranch(repository: Repository, name: string, force: boolean): Promise<'done' | 'notMerged'> {
	try {
		await repository.deleteBranch(name, force);
		return 'done';
	} catch (error) {
		if (error instanceof GitError && error.gitErrorCode === GitErrorCodes.BranchNotFullyMerged) {
			return 'notMerged';
		}
		throw error;
	}
}

async function currentBranch(repository: Repository): Promise<Branch & { readonly name: string }> {
	const { name } = await repository.getHEAD();
	if (name === undefined) {
		throw new Error('Please check out a branch first.');
	}
	return { ...(await repository.getBranch(name)), name };
}
async function connectedBranch(repository: Repository): Promise<{ readonly name: string; readonly upstream: GitUpstream }> {
	const branch = await currentBranch(repository),
		upstream = toUpstream(branch);
	if (!upstream) {
		throw new Error(`The branch "${branch.name}" has no remote branch.`);
	}
	return { name: branch.name, upstream };
}

export async function pull(
	repository: Repository,
	{ mode, evenIfRebased }: Omit<GitPull, 'folder'>,
): Promise<GitChannelCommands['pull']['result']> {
	const { name, upstream } = await connectedBranch(repository);
	if (!evenIfRebased && (await isMaybeRebased(repository))) {
		return 'maybeRebased';
	}
	if (mode === 'merge') {
		// `pull` from VS Code cannot force a merge. The attempt that ended with `diverged` has already fetched the commits from the server.
		await repository.merge('@{upstream}');
		return 'done';
	}
	// An older Git merges without a word when the settings do not say how to join the commits.
	const mustAsk =
		mode === 'default' && repository.git.compareGitVersionTo(GIT_THAT_ASKS_HOW_TO_JOIN) < 0 && !(await saysHowToJoin(repository, name));
	try {
		await (mustAsk
			? repository.exec(['pull', '--ff-only', upstream.remote, upstream.name])
			: repository.pull(mode === 'rebase', upstream.remote, upstream.name));
		return 'done';
	} catch (error) {
		const refusal = mustAsk ? /Not possible to fast-forward/ : /Need to specify how to reconcile divergent branches/;
		if (error instanceof GitError && refusal.test(error.stderr ?? '')) {
			return 'diverged';
		}
		throw error;
	}
}

const GIT_THAT_ASKS_HOW_TO_JOIN = '2.33';
/** The settings that a newer Git looks at before it refuses to choose between a merge and a rebase. */
async function saysHowToJoin(repository: Repository, branch: string): Promise<boolean> {
	const isSet = await Promise.all(
		['pull.rebase', 'pull.ff', `branch.${branch}.rebase`].map(key =>
			repository.exec(['config', '--get', key]).then(
				() => true,
				() => false,
			),
		),
	);
	return isSet.includes(true);
}

/** Corresponds to `checkIfMaybeRebased` from VS Code: the server has the same changes as here, but in different commits. */
async function isMaybeRebased(repository: Repository): Promise<boolean> {
	const { stdout } = await repository
		.exec(['log', '--oneline', '--cherry', 'HEAD...@{upstream}', '--'])
		// When this cannot be checked, the pull itself will tell the reason.
		.catch(() => ({ stdout: '' }));
	return /^=/m.test(stdout);
}

export async function push(repository: Repository, overwriteBranch: string | undefined): Promise<void> {
	const { name, upstream } = await connectedBranch(repository),
		isForced = overwriteBranch !== undefined;
	if (isForced && overwriteBranch !== name) {
		// Someone changed the branch after the question, e.g. in the terminal, and the approval concerned the previous one.
		throw new Error('The current branch has changed. Try again.');
	}
	const refs = `refs/heads/${name}:refs/heads/${upstream.name}`;
	if (isForced) {
		const lease = { branch: upstream.name, expectedSha: await replaceableCommit(repository, name) };
		// eslint-disable-next-line @typescript-eslint/no-unsafe-enum-assignment -- VS Code stores values of this type as ordinary numbers.
		const mode: ForcePushMode = ForcePushMode.ForceWithLease;
		await repository.push(upstream.remote, refs, false, false, mode, false, lease);
	} else {
		await repository.push(upstream.remote, refs);
	}
}

/** Enough for years of work on one branch. An older entry only means that the program refuses to replace the branch. */
const MAX_REFLOG_ENTRIES = 10_000;
/**
 * The commit that the branch on the server may be replaced from: the last one known here, if this branch has ever contained it. Otherwise
 * it is someone else's, downloaded by `fetch`, and a "lease" alone would delete it. `--force-if-includes` does the same, but Git older
 * than 2.30 does not have it, and the commit could change between the check and the push.
 */
async function replaceableCommit(repository: Repository, branch: string): Promise<string> {
	const local = `refs/heads/${branch}`,
		read = async (args: string[], input?: string): Promise<string> => (await repository.exec(args, { input })).stdout.trim();
	const commit = await read(['rev-parse', '--verify', `${branch}@{upstream}`]),
		included = await read(['log', '--walk-reflogs', `--max-count=${MAX_REFLOG_ENTRIES}`, '--format=%H', local, '--']);
	const revisions = [commit, `^${local}`, ...included.split('\n').flatMap(id => (id ? [`^${id}`] : []))];
	if (await read(['rev-list', '--max-count=1', '--stdin'], `${revisions.join('\n')}\n`)) {
		throw new GitError({
			message: 'The branch on the server has commits that were never part of this branch',
			gitErrorCode: GitErrorCodes.ForcePushWithLeaseIfIncludesRejected,
		});
	}
	return commit;
}

export async function publish(repository: Repository, remote: string): Promise<void> {
	const { name } = await currentBranch(repository);
	await repository.push(await knownRemote(repository, remote), `refs/heads/${name}`, true);
}

export async function fetch(repository: Repository, remote: string | undefined, all: boolean): Promise<void> {
	await repository.fetch(all ? { all } : { remote: remote === undefined ? undefined : await knownRemote(repository, remote) });
}

/** Only a name from the repository settings. An address or option in its place would connect Git to something else. */
async function knownRemote(repository: Repository, name: string): Promise<string> {
	if (!(await repository.getRemotes()).some(remote => remote.name === name) || name.startsWith('-')) {
		throw new Error(`Remote "${name}" does not exist.`);
	}
	return name;
}

/** Git subcommands with the same `--continue` and `--abort` options. */
const OPERATION_COMMANDS: Readonly<Record<GitOperation, string>> = {
	merge: 'merge',
	rebase: 'rebase',
	cherryPick: 'cherry-pick',
	revert: 'revert',
};
export async function abort(repository: Repository): Promise<void> {
	const operation = await readOperation(repository);
	if (!operation) {
		throw new Error('There is nothing to abort.');
	}
	await repository.exec([OPERATION_COMMANDS[operation], '--abort']);
}
