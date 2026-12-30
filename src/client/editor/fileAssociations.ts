import type { IDisposable } from '../../upstream/editor.js';
import { clearConfiguredLanguageAssociations, registerConfiguredLanguageAssociation } from '../../upstream/settings.js';
import type { Settings } from '../settings/settings.js';

/**
 * The language of a file according to `files.associations`, e.g. `"*.conf": "ini"`. Takes precedence over the language from the name's
 * extension.
 */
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
