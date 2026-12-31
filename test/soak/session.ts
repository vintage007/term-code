/** One start of the program: what the "person" has open and helpers shared by the actions. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { App, KEY, MOUSE, PROGRAM, type Fixture } from '../e2e/harness.js';
import { measure } from './processes.js';
import type { Project } from './project.js';
import type { Random } from './random.js';
import { ESCAPE, User } from './user.js';

const SIZES = [
	[120, 36],
	[100, 30],
	[160, 45],
	[140, 40],
] as const;
/** The number of open tabs that still fit on the bar. */
const MAX_TABS = 5;
const MAX_OPEN_ATTEMPTS = 3,
	MAX_NOTIFICATIONS = 30,
	NOTIFICATION_MS = 50;
const EVENTUALLY_MS = 15_000,
	EVENTUALLY_POLL_MS = 100;
/** A message in the corner of the window. */
const NOTIFICATION = /│ [⊗ⓘ] /;

export interface Action {
	readonly name: string;
	/** How often the action is chosen in comparison with the others. */
	readonly weight: number;
	/** Errors and warnings of the program that belong to this action. */
	readonly expects?: RegExp;
	/** The program is not usable after this action, so the session ends. */
	readonly endsSession?: boolean;
	/** Throws when the effect on the screen, on the disk or in Git is different from the expected one. */
	readonly run: (session: Session) => Promise<void>;
}

/** Gives the actions their type, also inside a list. */
export const defineActions = <const T extends readonly Action[]>(actions: T): T => actions;

export class ExpectationError extends Error {}
export function check(isMet: boolean, description: string): asserts isMet {
	if (!isMet) {
		throw new ExpectationError(description);
	}
}
export function checkEqual(actual: unknown, expected: unknown, description: string): void {
	const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
	check(a === b, `${description}\n  is:       ${a}\n  expected: ${b}`);
}

/** The first item of a list at the top of the window: above it are the frame and the text field. */
const FIRST_ITEM_ROW = 2;

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isMet = (user: User, expected: string | RegExp | (() => boolean)): boolean =>
	typeof expected === 'function' ? expected() : user.has(expected);

export class Session {
	readonly user: User;
	readonly startedAt = Date.now();
	private readonly app: App;
	private lastSettings: Record<string, unknown> = {};

	constructor(
		private readonly fixture: Fixture,
		readonly project: Project,
		readonly random: Random,
		logs: string,
	) {
		const [cols, rows] = random.pick(SIZES);
		this.app = new App(fixture, project.folder, {
			cols,
			rows,
			command: [...PROGRAM, '--log', 'trace'],
			env: { TERM_CODE_LOG_DIR: logs, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', SHELL: '/bin/bash' },
		});
		this.user = new User(this.app, random);
	}

	get isRunning(): boolean {
		return this.app.exitCode === undefined;
	}
	get exitCode(): number | undefined {
		return this.app.exitCode;
	}
	get pid(): number {
		return this.app.pid;
	}
	get serverPid(): number | undefined {
		return measure(this.pid).server;
	}
	kill(signal: string): void {
		this.app.kill(signal);
	}
	exited(): Promise<void> {
		return this.app.exited();
	}
	resize(cols: number, rows: number): void {
		this.app.resize(cols, rows);
	}

	/** The user's settings as they are on the disk. While the program is writing the file, the previous ones. */
	get settings(): Record<string, unknown> {
		const file = this.settingsFile;
		try {
			this.lastSettings = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>) : {};
		} catch (error) {
			if (!(error instanceof SyntaxError)) {
				throw error;
			}
		}
		return { ...this.lastSettings };
	}
	get settingsFile(): string {
		return path.join(this.fixture.data, 'User/settings.json');
	}
	get keybindingsFile(): string {
		return path.join(this.fixture.data, 'User/keybindings.json');
	}
	get recoveryFolder(): string {
		return path.join(this.fixture.data, 'recovery');
	}

	async started(): Promise<void> {
		await this.user.until('EXPLORER', 'the program has started');
		await this.user.press(ESCAPE, () => !this.user.has('Everything you type is being saved'), 'end of the message about the log');
	}

	/** Runs a command from the palette. A similar one that was used recently may be higher on the list, so it chooses the exact name. */
	async run(title: string, expected: string | RegExp | (() => boolean), description?: string): Promise<void> {
		const { app, user } = this,
			item = `│ ${title} `,
			row = (): number => app.screen.findIndex((line, y) => y >= FIRST_ITEM_ROW && new RegExp(`${escape(item)}*( {2}|│)`).test(line));
		await user.press([KEY.f1, title], () => user.has(`│ >${title}`) && row() >= 0, `"${title}" on the list of commands`);
		const y = row();
		await user.press(
			y === FIRST_ITEM_ROW ? KEY.enter : MOUSE.click({ x: app.screen[y]!.indexOf(item) + 2, y }),
			() => !user.has(`│ >${title}`) && isMet(user, expected),
			description ?? `${title}: ${String(expected)}`,
		);
	}

	/** Closes what is left on the screen and puts the focus in the editor, so that every action starts from a known place. */
	async calmDown(): Promise<void> {
		const { user } = this;
		// The focus first: in the terminal `Escape` would go to the shell, which answers with a list of all commands.
		await this.run('View: Focus Active Editor Group', () => true);
		if (user.has('TERMINAL')) {
			await this.run('View: Toggle Panel Visibility', () => !user.has('TERMINAL'), 'hidden panel');
		}
		await user.press(ESCAPE, () => true);
		// One `Escape` closes one message, and the next one appears in its place.
		for (let i = 0; user.has(NOTIFICATION); i++) {
			check(i < MAX_NOTIFICATIONS, 'closed messages');
			await user.press(ESCAPE, () => true);
			await new Promise(resolve => setTimeout(resolve, NOTIFICATION_MS));
		}
	}

	/** Opens a file from the list and waits until it is on the active tab. */
	async open(file: string): Promise<void> {
		const { user } = this;
		if (this.tabCount >= MAX_TABS) {
			await this.closeAll();
		}
		const isListed = (): boolean => this.app.screen[FIRST_ITEM_ROW]!.includes(` ${path.basename(file)} `);
		for (let attempt = 1; ; attempt++) {
			await user.press(
				[KEY.ctrl('p'), file],
				() => user.has(`│ ${file} `) && (isListed() || user.has('No matching results')),
				`${file} on the list`,
			);
			if (isListed()) {
				break;
			}
			// The first list may be from before another program created the file.
			check(attempt < MAX_OPEN_ATTEMPTS, `${file} is not on the list`);
			await user.press(ESCAPE, () => !user.has('No matching results'));
		}
		await user.press(
			KEY.enter,
			() => user.activeTab === path.basename(file) && /Ln \d+/.test(this.app.status),
			`${file} on the active tab`,
		);
	}
	get tabCount(): number {
		return this.app.tabs.match(/ [×●]/g)?.length ?? 0;
	}

	/** Saves the active file and waits until it has the expected content. */
	async save(file: string, content: string): Promise<void> {
		await this.user.send(KEY.ctrl('s'));
		await this.untilContent(file, content);
		// The disk first: before the keys reach the program, the tab still looks saved.
		await this.user.until(() => this.user.isSaved, 'saved file');
	}

	/** Saves everything and closes the tabs. */
	async closeAll(): Promise<void> {
		await this.user.press([KEY.ctrl('k') + 's'], () => !this.app.tabs.includes('●'), 'everything saved');
		await this.run('View: Close All Editors in Group', () => this.tabCount === 0, 'closed tabs');
	}

	/** Goes to the tree of files. The open file is selected in it. */
	async goToExplorer(): Promise<void> {
		await this.run('View: Show Explorer', 'EXPLORER');
	}

	/** Replaces the content of the active file and saves it. */
	async replaceContent(file: string, content: string): Promise<void> {
		// Before the save, because the content may be the settings themselves.
		const expected = this.saved(content);
		if (this.project.exists(file) && this.project.read(file) === expected) {
			// There would be nothing to wait for.
			return;
		}
		await this.user.send(KEY.ctrl('a'), KEY.paste(content));
		await this.save(file, expected);
	}

	/** Waits until a file has the content, because the program saves it in the background. */
	async untilContent(file: string, content: string): Promise<void> {
		const { project, user } = this;
		await user.until(
			() => project.exists(file) && project.read(file) === content,
			`content of ${file}: ${JSON.stringify(content.slice(0, 500))}`,
		);
	}

	/** What saving makes of the content with the current settings. */
	saved(content: string): string {
		const isAdded = this.settings['files.insertFinalNewline'] === true && content !== '' && !content.endsWith('\n');
		return isAdded ? `${content}\n` : content;
	}
	get isAutoSaved(): boolean {
		return (this.settings['files.autoSave'] ?? 'off') !== 'off';
	}

	/** Waits for something that is not on the screen, e.g. in Git. Less often than for the screen, because it may start a process. */
	async eventually(isTrue: () => boolean, description: string): Promise<void> {
		const deadline = Date.now() + EVENTUALLY_MS;
		while (!isTrue()) {
			check(Date.now() < deadline, `Timed out waiting for: ${description}`);
			await new Promise(resolve => setTimeout(resolve, EVENTUALLY_POLL_MS));
		}
	}

	describe(): string {
		return [`exit code: ${this.exitCode ?? 'running'}`, `tab: ${this.user.activeTab ?? 'none'}`, this.user.text].join('\n');
	}
}
