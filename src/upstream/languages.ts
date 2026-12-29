export { TextMateTokenizationSupport } from 'vs/workbench/services/textMate/browser/tokenizationSupport/textMateTokenizationSupport.js';
export { TokenizationSupportWithLineLimit } from 'vs/workbench/services/textMate/browser/tokenizationSupport/tokenizationSupportWithLineLimit.js';
export { TMGrammarFactory } from 'vs/workbench/services/textMate/common/TMGrammarFactory.js';
export type { IValidGrammarDefinition } from 'vs/workbench/services/textMate/common/TMScopeRegistry.js';
export {
	LanguageConfigurationFileHandler,
	type ILanguageConfiguration,
} from 'vs/workbench/contrib/codeEditor/common/languageConfigurationExtensionPoint.js';
export { parse as parseJson } from 'vs/base/common/json.js';
export { constObservable } from 'vs/base/common/observable.js';
