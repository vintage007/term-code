import {
	DefaultLinesDiffComputer,
	DetailedLineRangeMapping,
	LineRange,
	ModelDecorationOptions,
	type IModelDeltaDecoration,
} from '../../upstream/diff.js';

/**
 * Porównanie liczy się w tym samym wątku co klawiatura, a VS Code ma na nie osobny i czeka do 5 s. Po tym czasie wynik
 * jest poprawny, ale mniej dokładny: bliskie zmiany są połączone.
 */
const MAX_COMPUTATION_MS = 300;

/**
 * Wyróżnienia według klas CSS z VS Code (`registrations.contribution.ts`), które `renderer.ts` zamienia na kolory: cały
 * wiersz, a na nim ciemniejszy fragment, który się zmienił.
 */
const style = (className: string, isWholeLine: boolean): ModelDecorationOptions =>
	ModelDecorationOptions.register({ description: className, className, isWholeLine });
const REMOVED = { line: style('line-delete', true), text: style('char-delete', false), wholeText: style('char-delete', true) },
	ADDED = { line: style('line-insert', true), text: style('char-insert', false), wholeText: style('char-insert', true) };

/** Zmieniony fragment: wiersze przed zmianą i po niej. Pusty zakres oznacza same dodane albo same usunięte wiersze. */
export type Difference = DetailedLineRangeMapping;

/** Puste wiersze, które wyrównują obie strony. `afterLine` zero oznacza miejsce nad pierwszym wierszem. */
export interface Gap {
	readonly afterLine: number;
	readonly rows: number;
}

/** Różnice między wierszami, razem z samymi zmianami wcięć i odstępów. */
export function findDifferences(original: string[], modified: string[]): readonly Difference[] {
	if (isEmpty(original) || isEmpty(modified)) {
		// Pusty plik ma w edytorze jeden wiersz, a VS Code pokazuje go jako zmieniony.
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

/** Miejsca, w których jedna strona ma mniej wierszy niż druga. */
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

/** Wyróżnienia obu stron. Co jest czym wyróżnione, wynika z `diffEditorDecorations.ts`. */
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
