import {
	DefaultLinesDiffComputer,
	DetailedLineRangeMapping,
	LineRange,
	ModelDecorationOptions,
	type IModelDeltaDecoration,
} from '../../upstream/diff.js';

/**
 * The comparison is computed in the same thread as the keyboard, while VS Code has a separate one for it and waits up to 5 s. After this
 * time the result is correct but less exact: nearby changes are joined.
 */
const MAX_COMPUTATION_MS = 300;

/**
 * Highlights by CSS class from VS Code (`registrations.contribution.ts`), which `renderer.ts` turns into colors: the whole line, and on it
 * a darker part that changed.
 */
const style = (className: string, isWholeLine: boolean): ModelDecorationOptions =>
	ModelDecorationOptions.register({ description: className, className, isWholeLine });
const REMOVED = { line: style('line-delete', true), text: style('char-delete', false), wholeText: style('char-delete', true) },
	ADDED = { line: style('line-insert', true), text: style('char-insert', false), wholeText: style('char-insert', true) };

/** A changed part: the lines before and after the change. An empty range means only added or only deleted lines. */
export type Difference = DetailedLineRangeMapping;

/** Empty lines that align both sides. `afterLine` zero means the place above the first line. */
export interface Gap {
	readonly afterLine: number;
	readonly rows: number;
}

/** Differences between lines, including changes in indentation and spacing alone. */
export function findDifferences(original: string[], modified: string[]): readonly Difference[] {
	if (isEmpty(original) || isEmpty(modified)) {
		// An empty file has one line in the editor, and VS Code shows it as changed.
		return isEmpty(original) && isEmpty(modified) ? [] : [new DetailedLineRangeMapping(allLines(original), allLines(modified), undefined)];
	}
	return new DefaultLinesDiffComputer().computeDiff(original, modified, {
		ignoreTrimWhitespace: false,
		maxComputationTimeMs: MAX_COMPUTATION_MS,
		computeMoves: false,
	}).changes;
}

const isEmpty = (lines: readonly string[]): boolean => lines.length === 1 && lines[0] === '';
const allLines = (lines: readonly string[]): LineRange => new LineRange(1, isEmpty(lines) ? 1 : lines.length + 1);

/** Places where one side has fewer lines than the other. */
export function findGaps(differences: readonly Difference[]): { readonly original: Gap[]; readonly modified: Gap[] } {
	const gaps = { original: [] as Gap[], modified: [] as Gap[] };
	for (const { original, modified } of differences) {
		const missing = modified.length - original.length;
		if (missing > 0) {
			gaps.original.push({ afterLine: original.endLineNumberExclusive - 1, rows: missing });
		} else if (missing < 0) {
			gaps.modified.push({ afterLine: modified.endLineNumberExclusive - 1, rows: -missing });
		}
	}
	return gaps;
}

/** Highlights of both sides. What is highlighted with what follows from `diffEditorDecorations.ts`. */
export function decorate(differences: readonly Difference[]): {
	readonly original: IModelDeltaDecoration[];
	readonly modified: IModelDeltaDecoration[];
} {
	const decorations = { original: [] as IModelDeltaDecoration[], modified: [] as IModelDeltaDecoration[] };
	for (const { original, modified, innerChanges } of differences) {
		const removed = original.toInclusiveRange(),
			added = modified.toInclusiveRange();
		if (removed) {
			decorations.original.push({ range: removed, options: REMOVED.line });
		}
		if (added) {
			decorations.modified.push({ range: added, options: ADDED.line });
		}
		if (removed && added) {
			for (const { originalRange, modifiedRange } of innerChanges ?? []) {
				decorations.original.push({ range: originalRange, options: REMOVED.text });
				decorations.modified.push({ range: modifiedRange, options: ADDED.text });
			}
		} else if (removed) {
			decorations.original.push({ range: removed, options: REMOVED.wholeText });
		} else if (added) {
			decorations.modified.push({ range: added, options: ADDED.wholeText });
		}
	}
	return decorations;
}
