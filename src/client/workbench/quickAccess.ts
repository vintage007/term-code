import { DisposableStore, type IDisposable } from '../../upstream/editor.js';
import {
	QuickAccessExtensions,
	Registry,
	type IQuickAccessProvider,
	type IQuickAccessProviderDescriptor,
	type IQuickAccessRegistry,
} from '../../upstream/quickInput.js';

interface QuickAccessEntry extends Pick<IQuickAccessProviderDescriptor, 'prefix' | 'contextKey' | 'placeholder'> {
	readonly provider: IQuickAccessProvider;
}

/** Registers quick access lists in the VS Code registry, which chooses one of them by the prefix of the typed text. */
export function registerQuickAccess(entries: readonly QuickAccessEntry[]): IDisposable {
	const registry = Registry.as<IQuickAccessRegistry>(QuickAccessExtensions.Quickaccess),
		registrations = new DisposableStore();
	for (const { provider, ...entry } of entries) {
		// The registry takes a class, not an object; a constructor that returns an object gives a ready provider.
		const ctor = function () {
			return provider;
		} as unknown as IQuickAccessProviderDescriptor['ctor'];
		registrations.add(registry.registerQuickAccessProvider({ ...entry, ctor, helpEntries: [] }));
	}
	return registrations;
}
