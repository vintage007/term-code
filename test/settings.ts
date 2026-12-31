/** Settings without a server: the files are in memory. */
import { Settings } from '../src/client/settings/settings.js';
import { Emitter, URI } from '../src/upstream/editor.js';
import { FileOperationError, FileOperationResult, VSBuffer, type IFileService } from '../src/upstream/remote.js';

export const USER_FILE = URI.file('/dane/User/settings.json');
export const PROJECT = URI.file('/projekt');
export const PROJECT_FILE = URI.joinPath(PROJECT, '.vscode/settings.json');

export interface TestSettings {
	readonly settings: Settings;
	/** The content of the files by path. */
	readonly contents: Map<string, string>;
	readonly errors: string[];
	/** Files open with unsaved changes. */
	readonly unsaved: Set<string>;
}

export function createSettings(): TestSettings {
	const contents = new Map<string, string>(),
		errors: string[] = [],
		unsaved = new Set<string>();
	const files = {
		onDidFilesChange: new Emitter().event,
		onDidRunOperation: new Emitter().event,
		watch: () => ({ dispose: () => undefined }),
		exists: async (uri: URI) => contents.has(uri.path),
		stat: async (uri: URI) => {
			if (!contents.has(uri.path)) {
				throw new FileOperationError('no such file', FileOperationResult.FILE_NOT_FOUND);
			}
			return { isFile: true, isDirectory: false };
		},
		readFile: async (uri: URI) => {
			const text = contents.get(uri.path);
			if (text === undefined) {
				throw new FileOperationError('no such file', FileOperationResult.FILE_NOT_FOUND);
			}
			return { value: VSBuffer.fromString(text), etag: '1', mtime: 1 };
		},
		writeFile: async (uri: URI, content: VSBuffer) => void contents.set(uri.path, content.toString()),
	} as unknown as IFileService;
	const settings = new Settings(USER_FILE, {
		files,
		navigate: change => change,
		hasUnsavedChanges: uri => unsaved.has(uri.path),
		reportError: message => errors.push(message),
	});
	return { settings, contents, errors, unsaved };
}
