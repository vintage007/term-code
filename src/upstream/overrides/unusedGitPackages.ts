/**
 * Replaces the packages `which`, `file-type` and `byline`, which `extensions/git/src/git.ts` uses only for finding Git on Windows, cloning
 * and recognizing the file type. The program does not call these functions, so we do not include the dependencies.
 */
const unsupported = (): never => {
	throw new Error('This Git feature is not supported');
};

export default unsupported;
export const fileTypeFromBuffer = unsupported;
export const LineStream = unsupported;
