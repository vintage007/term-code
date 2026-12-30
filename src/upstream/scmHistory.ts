/**
 * Układ grafu commitów z widoku „Source Control Graph”: tory, ich kolory i kolejność etykiet. Moduł importuje też funkcje,
 * które rysują w DOM, ale przy wczytywaniu go nie używa. Rysowanie w terminalu jest w `client/scm/commitGraph.ts`.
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
