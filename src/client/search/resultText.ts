import { Match, type ResultItem } from './searchResults.js';

const MATCH_INDENT = '  ';

/** Text for the clipboard in the format from VS Code. Its `searchActionsCopy.ts` loads the `browser` layer. */
export function resultText(item: ResultItem): string {
	return item instanceof Match
		? matchText(item)
		: [item.resource.path, ...item.matches.map(match => matchText(match, MATCH_INDENT))].join('\n');
}

export const resultsText = (items: readonly ResultItem[]): string => items.map(resultText).join('\n\n');

/** The first line is preceded by its number and column, and the following ones by the number alone. */
function matchText(match: Match, indent = ''): string {
	const { startLineNumber, startColumn } = match.range(),
		lines = match.matchedLines.map(line => line.replace(/\r$/, '')),
		prefix = (index: number): string => `${startLineNumber + index}${index ? '' : `,${startColumn}`}: `,
		width = Math.max(prefix(0).length, prefix(lines.length - 1).length);
	return lines.map((line, i) => indent + prefix(i).padEnd(width) + line).join('\n');
}
