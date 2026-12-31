/** Random choices that can be repeated: the same seed gives the same order of actions. */
export class Random {
	private state: number;

	constructor(readonly seed: number) {
		this.state = seed >>> 0;
	}

	/** From 0 to 1, without 1 (mulberry32). */
	next(): number {
		this.state = (this.state + 0x6d2b79f5) >>> 0;
		let value = this.state;
		value = Math.imul(value ^ (value >>> 15), value | 1);
		value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
		return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
	}

	/** An integer from the range, with both ends. */
	int(min: number, max: number): number {
		return min + Math.floor(this.next() * (max - min + 1));
	}

	pick<T>(items: readonly T[]): T {
		if (!items.length) {
			throw new Error('Nothing to choose from');
		}
		return items[this.int(0, items.length - 1)]!;
	}

	/** The greater the weight, the more often an item is chosen. */
	pickWeighted<T extends { readonly weight: number }>(items: readonly T[]): T {
		let rest = this.next() * items.reduce((sum, { weight }) => sum + weight, 0);
		return items.find(({ weight }) => (rest -= weight) < 0) ?? items.at(-1)!;
	}
}
