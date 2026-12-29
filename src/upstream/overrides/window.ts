/**
 * Zastępuje `vs/base/browser/window.ts`. Polecenia edytora importują ten moduł pośrednio, a przy wczytywaniu
 * czytają tylko kilka właściwości okna. Nie dodawaj tu działających funkcji DOM: ich użycie ma zakończyć się błędem.
 * Wyjątkiem jest `insertText`, bo tylko tak okno wyboru pliku (`simpleFileDialog.ts`) zmienia tekst w swoim polu.
 */
const nothing = () => {};

export type CodeWindow = Window & typeof globalThis & { readonly vscodeWindowId: number };

let insertText: ((text: string) => void) | undefined;

/** Ustawia, co wpisuje tekst w miejsce zaznaczenia w polu z fokusem. */
export function setInsertTextHandler(handler: (text: string) => void): void {
	insertText = handler;
}

function execCommand(command: string, _showUi: boolean, value: string): void {
	if (command !== 'insertText' || !insertText) {
		throw new Error(`Nieobsługiwane polecenie dokumentu: ${command}`);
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
