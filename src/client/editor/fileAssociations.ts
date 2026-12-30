import type { IDisposable } from '../../upstream/editor.js';
import { clearConfiguredLanguageAssociations, registerConfiguredLanguageAssociation } from '../../upstream/settings.js';
import type { Settings } from '../settings/settings.js';

/** Język pliku według `files.associations`, np. `"*.conf": "ini"`. Ma pierwszeństwo przed językiem z rozszerzenia nazwy. */
export function applyFileAssociations(settings: Settings, didChange: () => void): IDisposable {
	const update = (): void => {
		clearConfiguredLanguageAssociations();
		for (const [filepattern, id] of Object.entries(settings.read('files.associations'))) {
			if (typeof id === 'string') {
				registerConfiguredLanguageAssociation({ id, mime: `text/x-${id}`, filepattern });
			}
		}
	};
	update();
	return settings.onDidChangeConfiguration(event => {
		if (event.affectsConfiguration('files.associations')) {
			update();
			didChange();
		}
	});
}
