import * as fs from 'node:fs/promises';
import * as path from 'node:path';

/** Changes when the layout of the file changes. We do not read a file in another version, so the trust question comes back. */
const FORMAT_VERSION = 1;

/**
 * Folders that the user trusts. Corresponds to Workspace Trust from VS Code: trust also covers subfolders. A repository can tell Git in its
 * configuration to run programs, so without trust we do not run Git in it.
 */
export class TrustStore {
	private saving: Promise<void> = Promise.resolve();

	constructor(private readonly file: string) {}

	/** Compares real paths, so that swapping a link does not carry the trust over to another folder. */
	async isTrusted(folder: string): Promise<boolean> {
		const target = await fs.realpath(folder);
		return (await this.read()).some(trusted => isInside(target, trusted));
	}

	trust(folder: string): Promise<void> {
		const save = this.saving.then(() => this.add(folder));
		this.saving = save.catch(() => undefined);
		return save;
	}

	private async add(folder: string): Promise<void> {
		const target = await fs.realpath(folder),
			folders = await this.read();
		if (folders.some(trusted => isInside(target, trusted))) {
			return;
		}
		const temporary = `${this.file}.${process.pid}`,
			content = JSON.stringify({ version: FORMAT_VERSION, folders: [...folders, target] }, undefined, '\t');
		await fs.writeFile(temporary, content, { mode: 0o600 });
		await fs.rename(temporary, this.file);
	}

	/** Any error means no trust, so at worst the program asks once more. */
	private async read(): Promise<string[]> {
		let content: unknown;
		try {
			content = JSON.parse(await fs.readFile(this.file, 'utf8'));
		} catch {
			return [];
		}
		const { version, folders } = (content ?? {}) as { version?: unknown; folders?: unknown };
		return version === FORMAT_VERSION && Array.isArray(folders) ? folders.filter(isAbsolutePath) : [];
	}
}

const isAbsolutePath = (value: unknown): value is string => typeof value === 'string' && path.isAbsolute(value);

function isInside(target: string, folder: string): boolean {
	const relative = path.relative(folder, target);
	return relative !== '..' && !relative.startsWith(`..${path.sep}`);
}
