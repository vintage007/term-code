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

/** Rejestruje listy szybkiego dostępu w rejestrze VS Code, który wybiera jedną z nich po przedrostku wpisanego tekstu. */
export function registerQuickAccess(entries: readonly QuickAccessEntry[]): IDisposable {
	const registry = Registry.as<IQuickAccessRegistry>(QuickAccessExtensions.Quickaccess),
		registrations = new DisposableStore();
	for (const { provider, ...entry } of entries) {
		// Rejestr przyjmuje klasę, a nie obiekt; konstruktor, który zwraca obiekt, daje gotowego dostawcę.
		const ctor = function () {
			return provider;
		} as unknown as IQuickAccessProviderDescriptor['ctor'];
		registrations.add(registry.registerQuickAccessProvider({ ...entry, ctor, helpEntries: [] }));
	}
	return registrations;
}
