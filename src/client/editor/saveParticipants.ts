import { Position, Range, type IIdentifiedSingleEditOperation } from '../../upstream/editor.js';
import { trimTrailingWhitespace } from '../../upstream/settings.js';
import type { Settings } from '../settings/settings.js';
import type { TerminalCodeEditor } from './codeEditor.js';

type Cleanup =
	'files.trimTrailingWhitespace' | 'files.trimTrailingWhitespaceInRegexAndStrings' | 'files.trimFinalNewlines' | 'files.insertFinalNewline';

/**
 * Porządki przed zapisem według `files.trimTrailingWhitespace`, `files.trimFinalNewlines` i `files.insertFinalNewline`, w tej
 * kolejności. Zachowanie jest z `saveParticipants.ts` w VS Code, który wymaga przeglądarki. Zapis automatyczny nie rusza
 * wierszy z kursorem, bo użytkownik może w nich właśnie pisać.
 */
export function prepareForSaving(editor: TerminalCodeEditor, settings: Settings, isAutomatic: boolean): void {
	const { model } = editor,
		isOn = (key: Cleanup): boolean => settings.read(key, model.getLanguageId());
	const cursors = isAutomatic ? editor.getSelections().map(selection => selection.getPosition()) : [];
	const apply = (source: string, edits: IIdentifiedSingleEditOperation[]): void => {
		if (edits.length) {
			editor.pushUndoStop();
			// Bez podanego zaznaczenia kursor przeskoczyłby za zmieniony tekst.
			editor.executeEdits(source, edits, editor.getSelections());
			editor.pushUndoStop();
		}
	};
	if (isOn('files.trimTrailingWhitespace')) {
		apply('trimTrailingWhitespace', trimTrailingWhitespace(model, cursors, isOn('files.trimTrailingWhitespaceInRegexAndStrings')));
	}
	if (isOn('files.trimFinalNewlines')) {
		apply('trimFinalNewlines', removeFinalLines(editor, Math.max(0, ...cursors.map(({ lineNumber }) => lineNumber))));
	}
	if (isOn('files.insertFinalNewline')) {
		apply('insertFinalNewline', addFinalLine(editor));
	}
}

function removeFinalLines({ model }: TerminalCodeEditor, lastLineInUse: number): IIdentifiedSingleEditOperation[] {
	const lineCount = model.getLineCount();
	let lastNonEmpty = lineCount;
	while (lastNonEmpty > 0 && model.getLineLength(lastNonEmpty) === 0) {
		lastNonEmpty--;
	}
	// Pierwszy pusty wiersz zostaje: to koniec ostatniego wiersza z treścią.
	const from = Math.max(lastNonEmpty, lastLineInUse) + 1,
		range = model.validateRange(new Range(from, 1, lineCount, model.getLineMaxColumn(lineCount)));
	return lineCount === 1 || range.isEmpty() ? [] : [{ range, text: '' }];
}

function addFinalLine({ model }: TerminalCodeEditor): IIdentifiedSingleEditOperation[] {
	const lineCount = model.getLineCount(),
		isBlank = !model.getLineContent(lineCount).trim();
	return isBlank ? [] : [{ range: Range.fromPositions(new Position(lineCount, model.getLineMaxColumn(lineCount))), text: model.getEOL() }];
}
