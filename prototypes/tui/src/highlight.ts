import * as fs from 'node:fs';
import textmate, { type IGrammar, type StateStack } from 'vscode-textmate';
import oniguruma from 'vscode-oniguruma';
import type { Theme } from './theme.js';

export interface Token { readonly start: number; readonly fg: string; readonly italic: boolean; readonly bold: boolean; readonly underline: boolean }

const FOREGROUND_MASK = 0b00000000111111111000000000000000;
const FOREGROUND_SHIFT = 15;
const ITALIC = 1 << 11, BOLD = 1 << 12, UNDERLINE = 1 << 13;

export class Highlighter {
	private readonly states: StateStack[] = [textmate.INITIAL];
	private readonly cache = new Map<number, Token[]>();

	private constructor(private readonly grammar: IGrammar, private readonly colors: string[], private readonly line: (n: number) => string) { }

	static async create(grammarFile: string, wasmFile: string, theme: Theme, line: (n: number) => string): Promise<Highlighter> {
		await oniguruma.loadWASM(new Uint8Array(fs.readFileSync(wasmFile)).buffer);
		const registry = new textmate.Registry({
			theme: theme.tokens,
			onigLib: Promise.resolve({
				createOnigScanner: (patterns: string[]) => new oniguruma.OnigScanner(patterns),
				createOnigString: (s: string) => new oniguruma.OnigString(s),
			}),
			loadGrammar: async () => textmate.parseRawGrammar(fs.readFileSync(grammarFile, 'utf8'), grammarFile),
		});
		const grammar = await registry.loadGrammar('source.ts');
		if (!grammar) { throw new Error(`Grammar not loaded: ${grammarFile}`); }
		return new Highlighter(grammar, registry.getColorMap(), line);
	}

	/** The grammar state depends on the previous lines, so after an edit only results from before the change are valid. */
	invalidateFrom(lineNumber: number): void {
		this.states.length = Math.min(this.states.length, lineNumber);
		for (const key of this.cache.keys()) { if (key >= lineNumber) { this.cache.delete(key); } }
	}

	tokens(lineNumber: number): Token[] {
		for (let n = this.states.length; n <= lineNumber; n++) { this.tokenize(n); }
		return this.cache.get(lineNumber) ?? this.tokenize(lineNumber);
	}

	private tokenize(lineNumber: number): Token[] {
		const result = this.grammar.tokenizeLine2(this.line(lineNumber), this.states[lineNumber - 1]!);
		this.states[lineNumber] = result.ruleStack;
		const tokens: Token[] = [];
		for (let i = 0; i < result.tokens.length; i += 2) {
			const meta = result.tokens[i + 1]!;
			tokens.push({
				start: result.tokens[i]!, fg: this.colors[(meta & FOREGROUND_MASK) >>> FOREGROUND_SHIFT]!.toLowerCase(),
				italic: (meta & ITALIC) !== 0, bold: (meta & BOLD) !== 0, underline: (meta & UNDERLINE) !== 0,
			});
		}
		this.cache.set(lineNumber, tokens);
		return tokens;
	}
}
