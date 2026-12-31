import { CommonFindController, FindStartFocusAction } from '../../upstream/commands.js';
import { EditorOption } from '../../upstream/editor.js';
import type { TerminalCodeEditor } from './codeEditor.js';

/**
 * Carries the search text and the open find window over to the next tab. In VS Code this happens by itself, because one editor shows
 * successive files; here every tab has its own.
 */
export function carryFind(from: TerminalCodeEditor, to: TerminalCodeEditor | undefined): void {
	from.setTextFocused(false);
	const source = CommonFindController.get(from.asCodeEditor)?.getState();
	if (!source) {
		return;
	}
	const { isRevealed, isReplaceRevealed, searchString, replaceString, isRegex, wholeWord, matchCase, preserveCase } = source;
	// The old tab first: both change the same context key for the window's visibility.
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
