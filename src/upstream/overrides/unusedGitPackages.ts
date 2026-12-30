/**
 * Zastępuje pakiety `which`, `file-type` i `byline`, których `extensions/git/src/git.ts` używa tylko do szukania Gita
 * w Windows, klonowania i rozpoznawania typu pliku. Program tych funkcji nie wywołuje, więc nie dołączamy zależności.
 */
const unsupported = (): never => {
	throw new Error('Ta funkcja Gita nie jest obsługiwana');
};

export default unsupported;
export const fileTypeFromBuffer = unsupported;
export const LineStream = unsupported;
