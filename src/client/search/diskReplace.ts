import { VSBuffer, type IFileService } from '../../upstream/remote.js';
import type { URI } from '../../upstream/editor.js';
import { readTextFile, type Replacement } from '../editor/document.js';

const BYTE_ORDER_MARK = '\ufeff';

/**
 * Zamienia fragmenty w pliku, który nie jest otwarty. Zwraca zamienione; pomija te, których treść się zmieniła.
 * Reszta pliku zostaje bez zmian co do bajtu, a zapis odmawia, gdy ktoś zmienił plik po odczycie.
 */
export async function replaceOnDisk(uri: URI, replacements: readonly Replacement[], files: IFileService): Promise<Replacement[]> {
	const { text, version } = await readTextFile(uri, files);
	const result = applyReplacements(text, replacements);
	if (result.applied.length) {
		await files.writeFile(uri, VSBuffer.fromString(result.text), version);
	}
	return result.applied;
}

/** Wiersze liczy jak ripgrep: kończy je tylko `\n`, a znacznik BOM nie ma kolumny. */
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
