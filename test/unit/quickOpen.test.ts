import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';
import { serverUri } from '../../src/client/connection.js';
import { QuickOpen, type QuickOpenHost } from '../../src/client/workbench/quickOpen.js';
import { Disposable, Emitter, type URI } from '../../src/upstream/editor.js';
import { CancellationToken, type IQuickPick } from '../../src/upstream/quickInput.js';
import type { FileSearchResult } from '../../src/shared/protocol.js';

/** Lets everything that does not wait for a timer finish. */
const settle = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

interface FakePicker {
	value: string;
	busy: boolean;
	items: readonly { readonly type?: string; readonly label?: string }[];
}

/** Quick open on a server whose answers the test gives. `labels` are the files on the list. */
function open(search: QuickOpenHost['search'], recentFiles: readonly URI[] = []) {
	const ignored = new Emitter<never>();
	let react = (): Promise<void> => Promise.resolve();
	const picker: FakePicker = { value: '', busy: false, items: [] };
	const quickOpen = new QuickOpen({
		folder: () => serverUri('/projekt'),
		recentFiles: () => recentFiles,
		open: () => undefined,
		isFile: async () => false,
		fileUri: serverUri,
		search,
		forget: async () => undefined,
		reportError: assert.fail,
	});
	const shown = Object.assign(picker, {
		onDidChangeValue: (listener: () => Promise<void>) => {
			react = listener;
			return Disposable.None;
		},
		onDidAccept: ignored.event,
		onDidTriggerItemButton: ignored.event,
		onDidTriggerSeparatorButton: ignored.event,
		activeItems: [],
	}) as unknown as IQuickPick<never, { useSeparators: true }>;
	const show = (): void => void quickOpen.provide(shown, CancellationToken.None);
	show();
	return {
		picker,
		show,
		/** Finishes when the list is complete. Only then the program accepts `Enter`. */
		type: (text: string): Promise<void> => {
			picker.value = text;
			return react();
		},
		labels: (): string[] => picker.items.filter(({ type }) => type !== 'separator').map(({ label }) => label!),
	};
}
const found = (...paths: string[]): FileSearchResult => ({ paths, isIncomplete: false });

describe('quick open', () => {
	it('is ready as soon as the server answers, without waiting for a timer', async () => {
		// Timers never end here, so waiting for one would show.
		mock.timers.enable({ apis: ['setTimeout'] });
		try {
			const { picker, type, labels } = open(async () => found('src/lista.ts'), [serverUri('/projekt/lista.md')]);
			let isComplete = false as boolean;
			void type('lista').then(() => (isComplete = true));
			await settle();
			assert.deepEqual(labels(), ['lista.md', 'lista.ts']);
			assert.ok(isComplete && !picker.busy, 'Enter does not have to wait');
		} finally {
			mock.timers.reset();
		}
	});

	it('looks in the previous list only until the new one is ready', async () => {
		mock.timers.enable({ apis: ['setTimeout'] });
		try {
			let finishLoading = (): void => undefined;
			const keys: string[] = [];
			const { picker, show, type, labels } = open(async (_folder, pattern, cacheKey) => {
				if (!keys.includes(cacheKey)) {
					keys.push(cacheKey);
				}
				const isNew = keys.indexOf(cacheKey) > 0;
				if (isNew && !pattern) {
					await new Promise<void>(resolve => (finishLoading = resolve));
				}
				return found(...['stary.ts', ...(isNew ? ['nowy.ts'] : [])].filter(name => name.includes(pattern)));
			});
			await settle();
			show();
			void type('stary');
			await settle();
			assert.deepEqual(labels(), [], 'for a moment waits for the new list');
			mock.timers.tick(200);
			await settle();
			assert.deepEqual(labels(), ['stary.ts'], 'a large folder does not hold up the results');
			void type('nowy');
			mock.timers.tick(200);
			await settle();
			assert.ok(picker.busy, 'a file missing on the previous list may be on the new one');
			finishLoading();
			await settle();
			assert.deepEqual(labels(), ['nowy.ts']);
			assert.ok(!picker.busy);
		} finally {
			mock.timers.reset();
		}
	});
});
