import { VSBuffer, type IFileService } from '../../upstream/remote.js';
import type { URI } from '../../upstream/editor.js';
import { readTextFile, type Replacement } from '../editor/document.js';

const BYTE_ORDER_MARK = '\ufeff';

/**
 * Replaces parts in a file that is not open. Returns the replaced ones; skips those whose content has changed. The rest of the file stays
 * unchanged to the byte, and saving refuses when someone changed the file after it was read.
 */
export async function replaceOnDisk(uri: URI, replacements: readonly Replacement[], files: IFileService): Promise<Replacement[]> {
	const { text, version } = await readTextFile(uri, files);
	const result = applyReplacements(text, replacements);
	if (result.applied.length) {
		await files.writeFile(uri, VSBuffer.fromString(result.text), version);
	}
	return result.applied;
}

/** Counts lines like ripgrep: only `\n` ends them, and the BOM has no column. */
export function applyReplacements(source: string, replacements: readonly Replacement[]): { text: string; applied: Replacement[] } {
	const mark = source.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : '',
		text = source.slice(mark.length);
	const lineStarts = [0];
	for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) {
		lineStarts.push(i + 1);
	}
	const usesCrLf = text[(lineStarts[1] ?? 0) - 2] === '\r';
	const applied: Replacement[] = [],
		parts: string[] = [mark];
	let end = 0;
	for (const replacement of [...replacements].sort((a, b) => compareStarts(a, b))) {
		const { range, expected } = replacement,
			start = (lineStarts[range.startLineNumber - 1] ?? Infinity) + range.startColumn - 1;
		if (start < end || start + expected.length > text.length || text.slice(start, start + expected.length) !== expected) {
			continue;
		}
		parts.push(text.slice(end, start), usesCrLf ? replacement.text.replace(/\r?\n/g, '\r\n') : replacement.text);
		end = start + expected.length;
		applied.push(replacement);
	}
	return { text: parts.join('') + text.slice(end), applied };
}

const compareStarts = ({ range: a }: Replacement, { range: b }: Replacement): number =>
	a.startLineNumber - b.startLineNumber || a.startColumn - b.startColumn;
