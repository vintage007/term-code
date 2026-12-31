import { Position, Range, type IIdentifiedSingleEditOperation } from '../../upstream/editor.js';
import { trimTrailingWhitespace } from '../../upstream/settings.js';
import type { Settings } from '../settings/settings.js';
import type { TerminalCodeEditor } from './codeEditor.js';

type Cleanup =
	'files.trimTrailingWhitespace' | 'files.trimTrailingWhitespaceInRegexAndStrings' | 'files.trimFinalNewlines' | 'files.insertFinalNewline';

/**
 * Cleanup before saving according to `files.trimTrailingWhitespace`, `files.trimFinalNewlines` and `files.insertFinalNewline`, in this
 * order. The behavior is from `saveParticipants.ts` in VS Code, which needs a browser. Auto save does not touch lines with a cursor,
 * because the user may be typing in them right now.
 */
export function prepareForSaving(editor: TerminalCodeEditor, settings: Settings, isAutomatic: boolean): void {
	const { model } = editor,
		isOn = (key: Cleanup): boolean => settings.read(key, model.getLanguageId());
	const cursors = isAutomatic ? editor.getSelections().map(selection => selection.getPosition()) : [];
	const apply = (source: string, edits: IIdentifiedSingleEditOperation[]): void => {
		if (edits.length) {
			editor.pushUndoStop();
			// Without a given selection the cursor would jump past the changed text.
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
	// The first empty line stays: it is the end of the last line with content.
	const from = Math.max(lastNonEmpty, lastLineInUse) + 1,
		range = model.validateRange(new Range(from, 1, lineCount, model.getLineMaxColumn(lineCount)));
	return lineCount === 1 || range.isEmpty() ? [] : [{ range, text: '' }];
}

function addFinalLine({ model }: TerminalCodeEditor): IIdentifiedSingleEditOperation[] {
	const lineCount = model.getLineCount(),
		isBlank = !model.getLineContent(lineCount).trim();
	return isBlank ? [] : [{ range: Range.fromPositions(new Position(lineCount, model.getLineMaxColumn(lineCount))), text: model.getEOL() }];
}
