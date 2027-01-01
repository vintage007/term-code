/** A project for the "person" to work on: files in several languages, a Git repository, a server for it and a colleague who also pushes. */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createRepository, type TestRepository } from '../gitRepository.js';
import type { Random } from './random.js';

const WORDS =
	'alfa beta gamma delta serwer klient raport wynik zmiana test plik konto adres lista okno panel zadanie projekt żółw łąka źródło ćma'.split(
		' ',
	);
/** Only a letter case and no brackets or quotes, because the editor would add the closing ones by itself. */
const LINE_ENDINGS = ['', '.', ';', ' = 1', ' = 42;', ' 🚀', ' – ok'];
const FOLDERS = ['src', 'docs', 'config', 'src/lib'];
const EXTENSIONS = ['ts', 'md', 'py', 'txt', 'json', 'yaml', 'sh', 'css'];
const SAMPLES: Readonly<Record<string, string>> = {
	'README.md': '# Projekt próbny\n\nOpis **projektu** z listą:\n\n- pierwszy punkt\n- drugi punkt\n\n```sh\nmake test\n```\n',
	'src/index.ts':
		"import { sum } from './lib/math.js';\n\n/** Prints the result. */\nexport function main(values: number[]): void {\n\tconst total = sum(values);\n\tconsole.log(`total: ${total}`);\n}\n",
	'src/lib/math.ts': 'export const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);\n',
	'src/app.py': 'import sys\n\n\ndef main(args: list[str]) -> int:\n    for arg in args:\n        print(f"arg: {arg}")\n    return 0\n',
	'config/app.yaml': 'server:\n  host: localhost\n  port: 8080\nfeatures:\n  - search\n  - git\n',
	'config/data.json': '{\n\t"name": "projekt",\n\t"values": [1, 2, 3]\n}\n',
	'config/shared.txt': 'wersja początkowa\n',
	'docs/plan.md': '# Plan\n\n1. zadanie alfa\n2. zadanie beta\n',
	'.gitignore': '*.log\nbuild/\n',
	'build/output.log': 'ignored by Git and by search\n',
};
const SERVER_BRANCH = 'main';

export class Project {
	readonly folder: string;
	private readonly colleague: string;
	private readonly repository: TestRepository;
	private lastNumber = 0;

	constructor(
		root: string,
		readonly name: string,
		private readonly random: Random,
	) {
		this.folder = path.join(root, name);
		this.colleague = path.join(root, `${name}-colleague`);
		for (const [file, content] of Object.entries(SAMPLES)) {
			this.write(file, content);
		}
		this.write('docs/long.txt', `${Array.from({ length: 3_000 }, (_, i) => `wiersz ${i + 1}`).join('\n')}\n`);
		this.repository = createRepository(this.folder);
		const server = path.join(root, `${name}.git`);
		this.git('init', '-q', '--bare', '-b', SERVER_BRANCH, server);
		this.git('remote', 'add', 'origin', server);
		this.git('push', '-q', '-u', 'origin', SERVER_BRANCH);
		this.git('clone', '-q', server, this.colleague);
	}

	path(file: string): string {
		return path.resolve(this.folder, file);
	}
	exists(file: string): boolean {
		return fs.existsSync(this.path(file));
	}
	read(file: string): string {
		return fs.readFileSync(this.path(file), 'utf8');
	}
	/** Git removes a file for a moment before it writes the new content, so a file that is missing now is not a mistake. */
	contains(file: string, content: string): boolean {
		try {
			return this.read(file) === content;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
				return false;
			}
			throw error;
		}
	}
	write(file: string, content: string): void {
		fs.mkdirSync(path.dirname(this.path(file)), { recursive: true });
		fs.writeFileSync(this.path(file), content);
	}

	git(...args: string[]): string {
		return this.repository.git(...args).trim();
	}
	get status(): string[] {
		return this.repository.status();
	}
	get branch(): string {
		return this.git('branch', '--show-current');
	}
	get lastMessage(): string {
		return this.git('log', '-1', '--format=%s');
	}

	/** Files known to Git and new ones, without ignored ones. */
	get files(): string[] {
		return this.git('-c', 'core.quotePath=false', 'ls-files', '--cached', '--others', '--exclude-standard')
			.split('\n')
			.filter((file, i, all) => file && all.indexOf(file) === i && this.exists(file));
	}
	/** Files that the "person" edits. Settings of the project and the long file have their own actions. */
	get editable(): string[] {
		return this.files.filter(file => !/^\.|(long|shared)\.txt$/.test(file));
	}

	/** A number that no other name in the project has. */
	number(): number {
		return ++this.lastNumber;
	}
	newFileName(extension = this.random.pick(EXTENSIONS)): string {
		return `${this.random.pick(WORDS)}-${this.number()}.${extension}`;
	}
	newFolder(): string {
		return this.random.pick(FOLDERS);
	}
	word(): string {
		return this.random.pick(WORDS);
	}
	/** A line that no language completes or indents by itself. */
	line(): string {
		return Array.from({ length: this.random.int(1, 6) }, () => this.word()).join(' ') + this.random.pick(LINE_ENDINGS);
	}

	/** Someone else pushes a commit to the branch `main` on the server. */
	pushAsColleague(file: string, content: string): string {
		const git = (...args: string[]): string =>
			execFileSync('git', ['-c', 'user.name=Kolega', '-c', 'user.email=kolega@example.com', ...args], {
				cwd: this.colleague,
				encoding: 'utf8',
				env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
				stdio: 'pipe',
			});
		const message = `Zmiana kolegi ${this.number()}`,
			target = path.join(this.colleague, file);
		git('fetch', '-q', 'origin');
		git('reset', '-q', '--hard', `origin/${SERVER_BRANCH}`);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.writeFileSync(target, content);
		git('add', '-A');
		git('commit', '-q', '-m', message);
		git('push', '-q', 'origin', `HEAD:${SERVER_BRANCH}`);
		return message;
	}

	/** For the description of a failure. */
	describe(): string {
		const attempt = (...args: string[]): string => {
			try {
				return `$ git ${args.join(' ')}\n${this.git(...args)}`;
			} catch (error) {
				return `$ git ${args.join(' ')}\n${error.message}`;
			}
		};
		return [
			attempt('status'),
			attempt('log', '--oneline', '--graph', '--all', '-15'),
			attempt('stash', 'list'),
			attempt('diff', '--stat'),
		].join('\n\n');
	}

	remove(): void {
		for (const suffix of ['', '.git', '-colleague']) {
			fs.rmSync(this.folder + suffix, { recursive: true, force: true });
		}
	}
}
