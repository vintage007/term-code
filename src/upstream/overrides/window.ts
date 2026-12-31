/**
 * Replaces `vs/base/browser/window.ts`. The editor commands import this module indirectly, and while loading they read only a few
 * properties of the window. Do not add working DOM functions here: using them should end with an error. The exception is `insertText`,
 * because only this way can the file picker (`simpleFileDialog.ts`) change the text in its field.
 */
const nothing = () => {};

export type CodeWindow = Window & typeof globalThis & { readonly vscodeWindowId: number };

let insertText: ((text: string) => void) | undefined;

/** Sets what types text in place of the selection in the field with the focus. */
export function setInsertTextHandler(handler: (text: string) => void): void {
	insertText = handler;
}

function execCommand(command: string, _showUi: boolean, value: string): void {
	if (command !== 'insertText' || !insertText) {
		throw new Error(`Unsupported document command: ${command}`);
	}
	insertText(value);
}

export const mainWindow = {
	vscodeWindowId: 1,
	location: { href: '' },
	navigator: { userAgent: '' },
	document: { hasFocus: () => true, execCommand },
	addEventListener: nothing,
	removeEventListener: nothing,
	matchMedia: () => ({ matches: false, addEventListener: nothing }),
} as unknown as CodeWindow;

export function ensureCodeWindow(): void {}

export function isAuxiliaryWindow(): boolean {
	return false;
}
