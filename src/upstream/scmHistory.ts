/**
 * The layout of the commit graph from the "Source Control Graph" view: the lanes, their colors and the order of labels. The module also
 * imports functions that draw in the DOM, but does not use the DOM while loading. Drawing in the terminal is in
 * `client/scm/commitGraph.ts`.
 */
export {
	getHistoryItemIndex,
	historyItemHoverDefaultLabelBackground,
	historyItemHoverDefaultLabelForeground,
	historyItemHoverLabelForeground,
	historyItemRefColor,
	historyItemRemoteRefColor,
	toISCMHistoryItemViewModelArray,
} from 'vs/workbench/contrib/scm/browser/scmHistory.js';
export type { ISCMHistoryItemRef, ISCMHistoryItemViewModel } from 'vs/workbench/contrib/scm/common/history.js';
