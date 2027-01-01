/** Hands of the "person": keys and typing at a human pace, and waiting for what should appear on the screen. */
import { KEY, type App } from '../e2e/harness.js';
import type { Random } from './random.js';

/** Without `person` everything happens as fast as the program can handle it. */
export type Pace = 'person' | 'burst';

type Expected = string | RegExp | (() => boolean);

/** Pauses in milliseconds: between characters, between shortcuts, before the next action. */
const TYPING_MS = [35, 160] as const,
	SHORTCUT_MS = [150, 900] as const,
	THINKING_MS = [1_500, 15_000] as const,
	/** Sometimes a person reads something or goes for a coffee. */
	BREAK_MS = [60_000, 240_000] as const,
	BREAK_CHANCE = 0.01;
/** The notation from extended keys. An ordinary Escape together with the next key would mean `Alt`. */
export const ESCAPE = '\x1b[27u';
const ACTIVE_TAB = /▎([^▎│]+?) ([×●])/;
const segmenter = new Intl.Segmenter();

export class User {
	pace: Pace = 'person';
	/** The longest wait for the program in the current action. */
	slowestMs = 0;

	constructor(
		readonly app: App,
		private readonly random: Random,
	) {}

	get text(): string {
		return this.app.screen.join('\n');
	}
	/** The name of the active tab. The same sign also marks the chosen icon on the left. */
	get activeTab(): string | undefined {
		return ACTIVE_TAB.exec(this.app.tabs)?.[1];
	}
	/** The active tab has no unsaved changes. */
	get isSaved(): boolean {
		return ACTIVE_TAB.exec(this.app.tabs)?.[2] === '×';
	}
	has(value: string | RegExp): boolean {
		return this.app.screen.some(line => (typeof value === 'string' ? line.includes(value) : value.test(line)));
	}

	/** Presses shortcuts and types texts one after another, then waits for the effect. */
	async press(keys: string | readonly string[], expected: Expected, description?: string): Promise<void> {
		await this.send(...(typeof keys === 'string' ? [keys] : keys));
		await this.until(expected, description);
	}

	async until(expected: Expected, description?: string): Promise<void> {
		const start = performance.now();
		await this.app.until(expected, description);
		this.slowestMs = Math.max(this.slowestMs, Math.round(performance.now() - start));
		// The harness keeps everything that was drawn. In a run that lasts a whole day it would take up all the memory.
		await this.app.until(() => {
			this.app.output = '';
			return true;
		});
	}

	/** A shortcut goes at once, and a text one character after another. */
	async send(...keys: readonly string[]): Promise<void> {
		for (const key of keys) {
			const isShortcut = key < ' ' || key.startsWith(KEY.backspace);
			for (const part of isShortcut || this.pace === 'burst' ? [key] : segmenter.segment(key)) {
				// Before the key, not after it, so that the time of waiting for the program does not include the pause.
				await this.wait(isShortcut ? SHORTCUT_MS : TYPING_MS);
				this.app.send(typeof part === 'string' ? part : part.segment);
			}
		}
	}

	/** The time to think before the next action. */
	async think(): Promise<void> {
		await this.wait(this.random.next() < BREAK_CHANCE ? BREAK_MS : THINKING_MS);
	}

	private async wait([min, max]: readonly [number, number]): Promise<void> {
		// Also in a burst the choice uses up a number, so the order of actions does not depend on the pace.
		const ms = this.random.int(min, max);
		if (this.pace === 'person') {
			await new Promise(resolve => setTimeout(resolve, ms));
		}
	}
}
