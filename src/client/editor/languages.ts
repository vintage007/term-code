import * as fs from 'node:fs/promises';
import oniguruma from 'vscode-oniguruma';
import textmate from 'vscode-textmate';
import {
	Color,
	Disposable,
	DisposableStore,
	ModesRegistry,
	StandardTokenType,
	TokenizationRegistry,
	URI,
	type ILanguageConfigurationService,
	type LanguageService,
} from '../../upstream/editor.js';
import {
	constObservable,
	LanguageConfigurationFileHandler,
	parseJson,
	TextMateTokenizationSupport,
	TMGrammarFactory,
	TokenizationSupportWithLineLimit,
	type ILanguageConfiguration,
	type IValidGrammarDefinition,
} from '../../upstream/languages.js';
import { assetPath } from '../assets.js';
import { configurationRegistry } from '../settings/schema.js';
import type { Theme } from '../theme.js';
import { withRetries } from './patientGrammar.js';

/** VS Code does not highlight longer lines either (`editor.maxTokenizationLineLength`). */
const MAX_TOKENIZED_LINE_LENGTH = 20_000;
const TOKEN_TYPES: Record<string, StandardTokenType> = {
	string: StandardTokenType.String,
	comment: StandardTokenType.Comment,
	regex: StandardTokenType.RegEx,
	other: StandardTokenType.Other,
};

interface LanguageData {
	id: string;
	extensions?: string[];
	filenames?: string[];
	filenamePatterns?: string[];
	firstLine?: string;
	aliases?: string[];
	configuration?: string;
}
interface GrammarData {
	path: string;
	language?: string;
	scopeName: string;
	embeddedLanguages?: Record<string, string>;
	tokenTypes?: Record<string, string>;
	injectTo?: string[];
	balancedBracketScopes?: string[];
	unbalancedBracketScopes?: string[];
}

interface LanguagesData {
	readonly languages: LanguageData[];
	readonly grammars: GrammarData[];
	/** Default settings for languages, e.g. `"[yaml]": { "editor.tabSize": 2 }`. */
	readonly defaults: Record<string, Record<string, unknown>>;
}

/** Languages from the built-in VS Code extensions. We load the grammar and settings only when someone opens a file in that language. */
export class Languages extends Disposable {
	private readonly configurationLoads = new Map<string, Promise<void>>();
	private readonly grammarLoads = new Set<string>();
	private grammars: Promise<TMGrammarFactory> | undefined;

	private constructor(
		private readonly data: LanguagesData,
		private readonly languageService: LanguageService,
		private readonly configurations: ILanguageConfigurationService,
		private readonly theme: Theme,
		private readonly reportError: (message: string) => void,
	) {
		super();
		this._register(languageService.onDidRequestBasicLanguageFeatures(id => void this.prepare(id)));
		this._register(languageService.onDidRequestRichLanguageFeatures(id => this.colorize(id)));
		this._register(
			// Without loaded grammars there is nothing to highlight, and while loading they get the current theme.
			theme.onDidChange(() => void this.grammars?.then(factory => this.applyTheme(factory)).catch(error => reportError(error.message))),
		);
	}

	static async register(
		languageService: LanguageService,
		configurations: ILanguageConfigurationService,
		theme: Theme,
		reportError: (message: string) => void,
	): Promise<Languages> {
		const data: LanguagesData = JSON.parse(await fs.readFile(assetPath('extensions/languages.json'), 'utf8'));
		const languages = new Languages(data, languageService, configurations, theme, reportError);
		for (const { id, extensions, filenames, filenamePatterns, firstLine, aliases } of languages.data.languages) {
			ModesRegistry.registerLanguage({ id, extensions, filenames, filenamePatterns, firstLine, aliases });
		}
		configurationRegistry.registerDefaultConfigurations([{ overrides: data.defaults }]);
		return languages;
	}

	/** Finishes when commands that depend on the language work, e.g. commenting. The colors come later. */
	prepare(id: string): Promise<void> {
		let load = this.configurationLoads.get(id);
		if (!load) {
			load = this.loadConfiguration(id).catch(error => this.fail(id, error));
			this.configurationLoads.set(id, load);
		}
		return load;
	}

	private colorize(id: string): void {
		if (!this.grammarLoads.has(id)) {
			this.grammarLoads.add(id);
			this.loadGrammar(id).catch(error => this.fail(id, error));
		}
	}

	private fail(id: string, error: Error): void {
		this.reportError(`Cannot load language support for '${id}': ${error.message}`);
	}

	private async loadConfiguration(id: string): Promise<void> {
		for (const { configuration } of this.data.languages.filter(language => language.id === id && language.configuration)) {
			const json = parseJson(await fs.readFile(assetPath('extensions', configuration!), 'utf8')) as ILanguageConfiguration;
			this.configurations.register(id, LanguageConfigurationFileHandler.extractValidConfig(id, json), 50);
		}
	}

	private async loadGrammar(id: string): Promise<void> {
		const factory = await (this.grammars ??= this.createGrammarFactory());
		if (!factory.has(id)) {
			return;
		}
		const { grammar, initialState, containsEmbeddedLanguages } = await factory.createGrammar(
			id,
			this.languageService.languageIdCodec.encodeLanguageId(id),
		);
		if (!grammar) {
			return;
		}
		const { languageIdCodec } = this.languageService;
		const store = this._register(new DisposableStore());
		const support = store.add(
			new TextMateTokenizationSupport(
				withRetries(grammar),
				initialState,
				containsEmbeddedLanguages,
				undefined,
				() => false,
				() => undefined,
				false,
			),
		);
		// E.g. JavaScript in an HTML file: commenting and brackets should follow the embedded language.
		store.add(
			support.onDidEncounterLanguage(encoded =>
				this.languageService.requestBasicLanguageFeatures(languageIdCodec.decodeLanguageId(encoded)),
			),
		);
		const limited = new TokenizationSupportWithLineLimit(
			languageIdCodec.encodeLanguageId(id),
			support,
			store,
			constObservable(MAX_TOKENIZED_LINE_LENGTH),
		);
		this._register(TokenizationRegistry.register(id, limited));
	}

	private async createGrammarFactory(): Promise<TMGrammarFactory> {
		const wasm = await fs.readFile(assetPath('onig.wasm'));
		await oniguruma.loadWASM(new Uint8Array(wasm).buffer);
		const factory = new TMGrammarFactory(
			{ logTrace: () => undefined, logError: message => this.reportError(message), readFile: uri => fs.readFile(uri.fsPath, 'utf8') },
			this.data.grammars.map(grammar => this.toDefinition(grammar)),
			textmate,
			Promise.resolve({
				createOnigScanner: (patterns: string[]) => oniguruma.createOnigScanner(patterns),
				createOnigString: (text: string) => oniguruma.createOnigString(text),
			}),
		);
		this.applyTheme(factory);
		return factory;
	}

	private applyTheme(factory: TMGrammarFactory): void {
		const { label, tokenColors, tokenColorMap } = this.theme.data;
		factory.setTheme({ name: label, settings: tokenColors }, tokenColorMap);
		TokenizationRegistry.setColorMap(tokenColorMap.map(hex => (hex ? Color.fromHex(hex) : null!)));
	}

	private toDefinition(grammar: GrammarData): IValidGrammarDefinition {
		const { languageIdCodec } = this.languageService;
		const embedded = Object.entries(grammar.embeddedLanguages ?? {}).filter(([, language]) =>
			this.languageService.isRegisteredLanguageId(language),
		);
		return {
			location: URI.file(assetPath('extensions', grammar.path)),
			language: grammar.language && this.languageService.isRegisteredLanguageId(grammar.language) ? grammar.language : undefined,
			scopeName: grammar.scopeName,
			embeddedLanguages: Object.fromEntries(embedded.map(([scope, language]) => [scope, languageIdCodec.encodeLanguageId(language)])),
			tokenTypes: Object.fromEntries(
				Object.entries(grammar.tokenTypes ?? {}).map(([scope, type]) => [scope, TOKEN_TYPES[type] ?? StandardTokenType.Other]),
			),
			injectTo: grammar.injectTo,
			balancedBracketSelectors: grammar.balancedBracketScopes ?? ['*'],
			unbalancedBracketSelectors: grammar.unbalancedBracketScopes ?? [],
		};
	}
}
