import { Match, type ResultItem } from './searchResults.js';

const MATCH_INDENT = '  ';

/** Tekst do schowka w formacie z VS Code. Jego `searchActionsCopy.ts` wczytuje warstwę `browser`. */
export function resultText(item: ResultItem): string {
	return item instanceof Match
		? matchText(item)
		: [item.resource.path, ...item.matches.map(match => matchText(match, MATCH_INDENT))].join('\n');
}

export const resultsText = (items: readonly ResultItem[]): string => items.map(resultText).join('\n\n');

/** Przed pierwszym wierszem jest jego numer i kolumna, a przed następnymi sam numer. */
function matchText(match: Match, indent = ''): string {
	const { startLineNumber, startColumn } = match.range(),
		lines = match.matchedLines.map(line => line.replace(/\r$/, '')),
		prefix = (index: number): string => `${startLineNumber + index}${index ? '' : `,${startColumn}`}: `,
		width = Math.max(prefix(0).length, prefix(lines.length - 1).length);
	return lines.map((line, i) => indent + prefix(i).padEnd(width) + line).join('\n');
}
