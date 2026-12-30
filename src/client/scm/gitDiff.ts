import type { GitChange, GitFileChange, GitVersion } from '../../shared/protocol.js';
import { URI } from '../../upstream/editor.js';
import type { DiffSource, ReadOnlyVersion } from '../diff/diffEditor.js';
import { decode, type TextDocument } from '../editor/document.js';
import { keyOfChange, type CommitRange } from './commitList.js';
import type { GitRepository } from './gitRepository.js';
import { nameOf } from './messages.js';

/** Wersja pliku: z commita, wybrana do następnego, ta na dysku albo żadna, bo plik dodano lub usunięto. */
type Version = 'head' | 'index' | 'workingTree' | 'none';
interface Comparison {
	readonly original: Version;
	readonly modified: Version;
	/** Dopisek do nazwy na karcie, jak w VS Code. */
	readonly suffix: string;
}
const LABELS: Readonly<Record<Version, string>> = { head: 'HEAD', index: 'Index', workingTree: 'Working Tree', none: 'No File' };

/**
 * Co z czym porównać. Bez wyniku, gdy porównywać nie ma z czym: plik jest nowy albo w konflikcie, więc wystarczy go
 * otworzyć. Zmiany wybrane do commita, które dodają lub usuwają plik, VS Code pokazuje jako jedną stronę.
 */
export function comparisonFor({ group, type }: GitChange): Comparison | undefined {
	if (group === 'merge') {
		return undefined;
	}
	const suffix = type === 'typeChanged' ? 'Type changed' : type === 'deleted' ? 'Deleted' : group === 'index' ? 'Index' : 'Working Tree';
	if (group === 'workingTree') {
		if (type === 'untracked' || type === 'intentToAdd') {
			return undefined;
		}
		return { original: 'index', modified: type === 'deleted' ? 'none' : 'workingTree', suffix };
	}
	const isNew = type === 'added' || type === 'copied';
	return { original: isNew ? 'none' : 'head', modified: type === 'deleted' ? 'none' : 'index', suffix };
}

export const diffKey = ({ group, path }: GitChange): string => `${group}:${path}`;

/** Porównanie do pokazania na karcie. `openDocument` otwiera plik z dysku; bez wyniku użytkownik zna już powód. */
export async function createGitDiff(
	repository: GitRepository,
	change: GitChange,
	comparison: Comparison,
	openDocument: (uri: URI) => Promise<TextDocument | undefined>,
): Promise<DiffSource | undefined> {
	const originalPath = comparison.original === 'head' ? (change.originalPath ?? change.path) : change.path,
		resource = repository.uriOf(change.path);
	const read = (path: string, version: Version): Promise<string> =>
		readVersion(repository, path, version === 'head' || version === 'index' ? version : undefined);
	const side = async (path: string, version: Version): Promise<ReadOnlyVersion> => ({
		uri: versionUri(repository, path, version),
		text: await read(path, version),
	});
	const [original, modified] = await Promise.all([
		side(originalPath, comparison.original),
		comparison.modified === 'workingTree' ? openDocument(resource) : side(change.path, comparison.modified),
	]);
	return (
		modified && {
			name: `${nameOf(change)} (${comparison.suffix})`,
			key: diffKey(change),
			resource,
			original,
			modified,
			labels: {
				original: [LABELS[comparison.original], ...(originalPath === change.path ? [] : [originalPath])],
				modified: [LABELS[comparison.modified], ...change.path.split('/')],
			},
			reload: async () => ({
				original: await read(originalPath, comparison.original),
				...(comparison.modified === 'workingTree' ? {} : { modified: await read(change.path, comparison.modified) }),
			}),
		}
	);
}

/** Zmiana w pliku między dwoma commitami. Treść w nich jest stała, więc nie ma czego odświeżać. */
export async function createCommitDiff(repository: GitRepository, range: CommitRange, change: GitFileChange): Promise<DiffSource> {
	const { path, originalPath = path, type } = change,
		original = type === 'added' ? undefined : range.original,
		modified = type === 'deleted' ? undefined : range.modified;
	const side = async (file: string, commit: string | undefined): Promise<ReadOnlyVersion> => ({
		uri: versionUri(repository, file, commit ?? 'none'),
		text: await readVersion(repository, file, commit === undefined ? undefined : { commit }),
	});
	const [left, right] = await Promise.all([side(originalPath, original), side(path, modified)]);
	return {
		name: `${nameOf(change)} (${range.label})`,
		key: keyOfChange(range, change),
		resource: repository.uriOf(path),
		original: left,
		modified: right,
		labels: {
			original: [original === undefined ? LABELS.none : range.sideLabels[0], ...(originalPath === path ? [] : [originalPath])],
			modified: [modified === undefined ? LABELS.none : range.sideLabels[1], ...path.split('/')],
		},
		reload: () => Promise.resolve({}),
	};
}

const versionUri = (repository: GitRepository, path: string, version: string): URI =>
	URI.from({ scheme: 'git', path: repository.uriOf(path).path, query: version });

/** Bez wersji tekst jest pusty, bo po tej stronie pliku nie ma. */
async function readVersion(repository: GitRepository, path: string, version: GitVersion | undefined): Promise<string> {
	const bytes = version && (await repository.content(path, version));
	return bytes ? decode(bytes).replace(/^\ufeff/, '') : '';
}
