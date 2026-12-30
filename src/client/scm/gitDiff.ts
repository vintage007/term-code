import type { GitChange } from '../../shared/protocol.js';
import { URI } from '../../upstream/editor.js';
import type { DiffSource, ReadOnlyVersion } from '../diff/diffEditor.js';
import { decode, type TextDocument } from '../editor/document.js';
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
	const read = async (path: string, version: Version): Promise<string> => {
		const bytes = version === 'head' || version === 'index' ? await repository.content(path, version) : undefined;
		return bytes ? decode(bytes).replace(/^\ufeff/, '') : '';
	};
	const side = async (path: string, version: Version): Promise<ReadOnlyVersion> => ({
		uri: URI.from({ scheme: 'git', path: repository.uriOf(path).path, query: version }),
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
