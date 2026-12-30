import * as fs from 'node:fs/promises';
import * as path from 'node:path';

/** Zmienia się, gdy zmieni się układ pliku. Pliku w innej wersji nie czytamy, więc pytanie o zaufanie wraca. */
const FORMAT_VERSION = 1;

/**
 * Katalogi, którym użytkownik ufa. Odpowiada Workspace Trust z VS Code: zaufanie obejmuje też podkatalogi. Repozytorium
 * może w swojej konfiguracji kazać Gitowi uruchamiać programy, więc bez zaufania nie wywołujemy w nim Gita.
 */
export class TrustStore {
	private saving: Promise<void> = Promise.resolve();

	constructor(private readonly file: string) {}

	/** Porównuje prawdziwe ścieżki, żeby podmiana dowiązania nie przeniosła zaufania na inny katalog. */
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

	/** Każdy błąd oznacza brak zaufania, więc program najwyżej zapyta jeszcze raz. */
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
