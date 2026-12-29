/**
 * Zastępuje `vs/base/browser/window.ts`. Polecenia edytora importują ten moduł pośrednio, a przy wczytywaniu
 * czytają tylko kilka właściwości okna. Nie dodawaj tu działających funkcji DOM: ich użycie ma zakończyć się błędem.
 */
const nothing = () => {};

export type CodeWindow = Window & typeof globalThis & { readonly vscodeWindowId: number };

export const mainWindow = {
	vscodeWindowId: 1,
	location: { href: '' },
	navigator: { userAgent: '' },
	document: { hasFocus: () => true },
	addEventListener: nothing,
	removeEventListener: nothing,
	matchMedia: () => ({ matches: false, addEventListener: nothing }),
} as unknown as CodeWindow;

export function ensureCodeWindow(): void {}

export function isAuxiliaryWindow(): boolean {
	return false;
}
