import { CommonFindController, FindStartFocusAction } from '../../upstream/commands.js';
import { EditorOption } from '../../upstream/editor.js';
import type { TerminalCodeEditor } from './codeEditor.js';

/**
 * Przenosi szukany tekst i otwarte okno szukania do następnej karty. W VS Code dzieje się to samo z siebie,
 * bo jeden edytor pokazuje kolejne pliki; u nas każda karta ma własny.
 */
export function carryFind(from: TerminalCodeEditor, to: TerminalCodeEditor | undefined): void {
	from.setTextFocused(false);
	const source = CommonFindController.get(from.asCodeEditor)?.getState();
	if (!source) {
		return;
	}
	const { isRevealed, isReplaceRevealed, searchString, replaceString, isRegex, wholeWord, matchCase, preserveCase } = source;
	// Najpierw stara karta: obie zmieniają ten sam klucz kontekstu widoczności okna.
	source.change({ isRevealed: false, searchScope: null }, false);
	const target = to && CommonFindController.get(to.asCodeEditor);
	if (!target) {
		return;
	}
	const state = { isReplaceRevealed, searchString, replaceString, isRegex, wholeWord, matchCase, preserveCase };
	if (!isRevealed) {
		target.getState().change({ ...state, isReplaceRevealed: false }, false);
		return;
	}
	void target.start(
		{
			forceRevealReplace: isReplaceRevealed,
			seedSearchStringFromSelection: 'none',
			seedSearchStringFromNonEmptySelection: false,
			seedSearchStringFromGlobalClipboard: false,
			shouldFocus: FindStartFocusAction.NoFocusChange,
			shouldAnimate: false,
			updateSearchScope: false,
			loop: to.getOption(EditorOption.find).loop,
		},
		state,
	);
}
