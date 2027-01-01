/** Small helpers for building the page. Texts are always text nodes, never HTML. */
const SVG = 'http://www.w3.org/2000/svg';
const MINUTE_MS = 60_000;

export const byId = (id: string): HTMLElement => document.getElementById(id)!;

export function element(name: string, className = '', ...children: readonly (Node | string)[]): HTMLElement {
	const node = document.createElement(name);
	node.className = className;
	node.append(...children);
	return node;
}

export function shape(name: string, attributes: Readonly<Record<string, string | number>>, text = ''): SVGElement {
	const node = document.createElementNS(SVG, name);
	setAttributes(node, attributes);
	node.textContent = text;
	return node;
}

export function setAttributes(node: Element, attributes: Readonly<Record<string, string | number>>): void {
	for (const [name, value] of Object.entries(attributes)) {
		node.setAttribute(name, String(value));
	}
}

/** A name with the color of its line. */
export function key(color: string | undefined, ...children: readonly (Node | string)[]): HTMLElement {
	const mark = element('i');
	mark.style.background = color ?? 'transparent';
	return element('span', 'key', mark, ...children);
}

/** Small numbers such as 0.04 MB/s must not look like zero. */
export const format = (value: number): string =>
	value.toLocaleString('en', { maximumFractionDigits: value < 10 ? 2 : value < 100 ? 1 : 0 });

export const formatWithUnit = (value: number, unit: string): string => `${format(value)}${unit === '%' ? '' : ' '}${unit}`.trim();

export const clock = (ms: number): string => new Date(ms).toLocaleTimeString('en-GB');

/** Hours and minutes: `1:05`. */
export function duration(ms: number): string {
	const minutes = Math.round(ms / MINUTE_MS);
	return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
}
