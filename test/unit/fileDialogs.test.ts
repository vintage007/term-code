import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { serverUri } from '../../src/client/connection.js';
import { createEditorServices, type EditorHost } from '../../src/client/editor/services.js';
import { FileDialogs } from '../../src/client/files/fileDialogs.js';
import type { Theme } from '../../src/client/theme.js';
import { QuickInput } from '../../src/client/workbench/quickInput.js';
import { Event, type URI } from '../../src/upstream/editor.js';
import type { IFileService } from '../../src/upstream/remote.js';
import { createSettings } from '../settings.js';

const HOME = '/home/ja';
const FOLDERS = ['dane', 'drugi'];

/** The folder `HOME` with `FOLDERS`. The answer about the path `late` comes only after the answer about `last`. */
function createFiles(late: string, last: string): IFileService {
	const isFolder = (uri: URI): boolean => [HOME, ...FOLDERS.map(name => `${HOME}/${name}`)].includes(uri.path.replace(/\/$/, ''));
	let answerLast = (): void => undefined;
	const lastAnswered = new Promise<void>(resolve => (answerLast = resolve));
	return {
		hasProvider: () => true,
		exists: async (uri: URI) => isFolder(uri),
		stat: async (uri: URI) => {
			if (uri.path === late) {
				await lastAnswered;
				await new Promise(resolve => setImmediate(resolve));
			} else if (uri.path === last) {
				answerLast();
			}
			if (!isFolder(uri)) {
				throw new Error('no such file');
			}
			return { isDirectory: true };
		},
		resolve: async (uri: URI) => ({
			isDirectory: true,
			children: uri.path.replace(/\/$/, '') === HOME ? FOLDERS.map(name => ({ name, isDirectory: true })) : [],
		}),
	} as unknown as IFileService;
}

describe('the file picker', () => {
	it('selects what was typed last, also when the server answers in another order', async () => {
		// Nothing is drawn here, so no color is needed.
		const theme = { onDidChange: Event.None } as unknown as Theme;
		const quickInputs: QuickInput[] = [];
		const services = createEditorServices(theme, createSettings().settings, {
			quickInput: () => quickInputs[0]!.service,
		} as unknown as EditorHost);
		const quickInput = new QuickInput(services);
		quickInputs.push(quickInput);
		const dialogs = new FileDialogs(services, {
			files: createFiles(`${HOME}/d`, `${HOME}/dru`),
			quickInput: quickInput.service,
			userHome: async () => serverUri(HOME),
			notify: assert.fail,
		});

		const ready = quickInput.whenNextReady(),
			picked = dialogs.openFolder(serverUri(HOME));
		await ready;
		for (const character of 'dru') {
			quickInput.focusedInput!.trigger('keyboard', 'type', { text: character });
		}
		// The first Enter opens the selected folder, and the second one chooses it.
		await quickInput.accept();
		await quickInput.accept();
		assert.equal((await picked)?.path.replace(/\/$/, ''), `${HOME}/drugi`);
	});
});
