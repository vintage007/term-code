import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { MAX_GIT_REFS } from '../shared/limits.js';
import type { GitChannelCommands, GitCheckout, GitHead, GitPull, GitRef, GitRefName, GitUpstream } from '../shared/protocol.js';
import { GitError, GitErrorCodes, RefType, type Branch, type Repository } from '../upstream/git.js';
import { withoutPassword } from './gitErrors.js';

/** Działania na gałęziach i na innych serwerach. Kolejność kroków jest z `repository.ts` i `commands.ts` w VS Code. */

const exists = (file: string): Promise<boolean> =>
	fs.stat(file).then(
		() => true,
		() => false,
	);

/** Scalanie lub rebase, które Git zaczął i nie skończył, bo trafił na konflikt. */
async function readProgress({ dotGit }: Repository): Promise<{ readonly isMerging: boolean; readonly isRebasing: boolean }> {
	const [isMerging, ...rebases] = await Promise.all(
		['MERGE_HEAD', 'rebase-merge', 'rebase-apply'].map(name => exists(path.join(dotGit.path, name))),
	);
	return { isMerging: isMerging!, isRebasing: rebases.includes(true) };
}

export async function readHead(root: string, repository: Repository): Promise<GitHead> {
	const [head, remotes, progress] = await Promise.all([
		repository.getHEAD().catch(() => undefined),
		repository.getRemotes(),
		readProgress(repository),
	]);
	// W repozytorium bez commitów gałąź ma nazwę, ale jeszcze nie istnieje.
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
		...progress,
	};
}

const toUpstream = ({ upstream, ahead = 0, behind = 0 }: Branch): GitUpstream | undefined =>
	upstream && { remote: upstream.remote, name: upstream.name, ahead, behind };

/** VS Code wczytuje w tym celu wszystkie tagi, a my sprawdzamy to co kilka sekund. */
async function findTag(repository: Repository): Promise<string | undefined> {
	const { stdout } = await repository.exec(['for-each-ref', '--points-at=HEAD', '--count=1', '--format=%(refname:strip=2)', 'refs/tags']);
	return stdout.trim() || undefined;
}

const REF_TYPES = { [RefType.Head]: 'branch', [RefType.RemoteHead]: 'remoteBranch', [RefType.Tag]: 'tag' } as const;

export async function readRefs(repository: Repository): Promise<GitChannelCommands['refs']['result']> {
	const refs = await repository.getRefs({ includeCommitDetails: true, sort: 'creatordate', count: MAX_GIT_REFS });
	return {
		// `origin/HEAD` tylko wskazuje domyślną gałąź, która jest na liście osobno.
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
	// `checkout` z VS Code nie umie odrzucić zmian. `-f` nadpisuje tylko te pliki, które przeszkadzają w przełączeniu.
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

/** Gałąź z innego serwera przełącza na połączoną z nią gałąź lokalną, a gdy jej nie ma, tworzy ją. */
async function checkoutTarget(repository: Repository, ref: GitRefName | undefined): Promise<string[]> {
	if (!ref) {
		throw new Error('Brak gałęzi, na którą można przełączyć');
	}
	if (ref.type === 'tag') {
		return [`refs/tags/${ref.name}`];
	}
	if (ref.type === 'branch') {
		return [ref.name];
	}
	const [tracking] = await repository.findTrackingBranches(ref.name);
	return tracking?.name ? [tracking.name] : ['--track', ref.name];
}

/** Pełna nazwa, bo gałąź i tag mogą nazywać się tak samo. */
const REF_PREFIXES: Readonly<Record<GitRefName['type'], string>> = {
	branch: 'refs/heads/',
	remoteBranch: 'refs/remotes/',
	tag: 'refs/tags/',
};
const startPoint = (ref: GitRefName | undefined): string[] => (ref ? [REF_PREFIXES[ref.type] + ref.name] : []);

/** VS Code pomija pliki, których Git nie śledzi, a też mogą przeszkadzać. */
const isBlockedByChanges = (error: unknown): boolean =>
	error instanceof GitError &&
	(error.gitErrorCode === GitErrorCodes.DirtyWorkTree || /would be overwritten by checkout/.test(error.stderr ?? ''));

/** Chowa zmiany na czas działania. Gdy ono się nie uda, zmiany wracają na miejsce. */
async function stashAround(repository: Repository, action: () => Promise<unknown>, restoreAfter: boolean): Promise<void> {
	const count = (await repository.getStashes()).length;
	await repository.createStash(undefined, true);
	if ((await repository.getStashes()).length === count) {
		// Git nie zgłasza tego jako błędu, a przywracanie sięgnęłoby po zmiany schowane kiedy indziej.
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
	const { upstream } = await connectedBranch(repository);
	if (!evenIfRebased && (await isMaybeRebased(repository))) {
		return 'maybeRebased';
	}
	if (mode === 'merge') {
		// `pull` z VS Code nie umie wymusić scalania. Commity z serwera pobrała już próba zakończona wynikiem `diverged`.
		await repository.merge('@{upstream}');
		return 'done';
	}
	try {
		await repository.pull(mode === 'rebase', upstream.remote, upstream.name);
		return 'done';
	} catch (error) {
		if (error instanceof GitError && /Need to specify how to reconcile divergent branches/.test(error.stderr ?? '')) {
			return 'diverged';
		}
		throw error;
	}
}

/** Odpowiada `checkIfMaybeRebased` z VS Code: na serwerze są te same zmiany co tutaj, ale w innych commitach. */
async function isMaybeRebased(repository: Repository): Promise<boolean> {
	const { stdout } = await repository
		.exec(['log', '--oneline', '--cherry', 'HEAD...@{upstream}', '--'])
		// Gdy nie da się tego sprawdzić, o powodzie powie samo pobieranie.
		.catch(() => ({ stdout: '' }));
	return /^=/m.test(stdout);
}

export async function push(repository: Repository): Promise<void> {
	const { name, upstream } = await connectedBranch(repository);
	await repository.push(upstream.remote, `refs/heads/${name}:refs/heads/${upstream.name}`);
}

export async function publish(repository: Repository, remote: string): Promise<void> {
	const { name } = await currentBranch(repository);
	await repository.push(await knownRemote(repository, remote), `refs/heads/${name}`, true);
}

export async function fetch(repository: Repository, remote: string | undefined, all: boolean): Promise<void> {
	await repository.fetch(all ? { all } : { remote: remote === undefined ? undefined : await knownRemote(repository, remote) });
}

/** Tylko nazwa z ustawień repozytorium. Adres albo opcja w jej miejscu połączyłyby Git z czymś innym. */
async function knownRemote(repository: Repository, name: string): Promise<string> {
	if (!(await repository.getRemotes()).some(remote => remote.name === name) || name.startsWith('-')) {
		throw new Error(`Remote "${name}" does not exist.`);
	}
	return name;
}

export async function abort(repository: Repository): Promise<void> {
	const { isMerging, isRebasing } = await readProgress(repository);
	if (isRebasing) {
		await repository.rebaseAbort();
	} else if (isMerging) {
		await repository.mergeAbort();
	} else {
		throw new Error('There is no merge or rebase in progress.');
	}
}
