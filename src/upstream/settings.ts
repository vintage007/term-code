/** Ustawienia użytkownika i projektu: spis z wartościami domyślnymi, warstwy, sprawdzanie wartości i zmiana pliku. */
export { applyEdits, setProperty } from 'vs/base/common/jsonEdit.js';
export { evaluateExcludeTreeEntry, parseExcludeExpression, type IExpression } from 'vs/base/common/glob.js';
export { ResourceMap } from 'vs/base/common/map.js';
export { ModelService } from 'vs/editor/common/services/modelService.js';
export type { ITextResourcePropertiesService } from 'vs/editor/common/services/textResourceConfiguration.js';
export {
	clearConfiguredLanguageAssociations,
	registerConfiguredLanguageAssociation,
} from 'vs/editor/common/services/languagesAssociations.js';
export { trimTrailingWhitespace } from 'vs/editor/common/commands/trimTrailingWhitespaceCommand.js';
export type { IConfigurationOverrides } from 'vs/platform/configuration/common/configuration.js';
export {
	Configuration,
	ConfigurationChangeEvent,
	ConfigurationModel,
	ConfigurationModelParser,
} from 'vs/platform/configuration/common/configurationModels.js';
export {
	ConfigurationScope,
	Extensions as ConfigurationExtensions,
	OVERRIDE_PROPERTY_REGEX,
	type IConfigurationPropertySchema,
	type IConfigurationRegistry,
} from 'vs/platform/configuration/common/configurationRegistry.js';
export { DefaultConfiguration } from 'vs/platform/configuration/common/configurations.js';
export { Registry } from 'vs/platform/registry/common/platform.js';
export { createValidator, getInvalidTypeError } from 'vs/workbench/services/preferences/common/preferencesValidation.js';
export { migrateThemeSettingsId } from 'vs/workbench/services/themes/common/workbenchThemeService.js';
// Rejestruje ustawienia `editor.*` razem z wartościami domyślnymi.
import 'vs/editor/common/config/editorConfigurationSchema.js';
