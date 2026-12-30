/** `vs/base/browser/dom.ts` defines its own HTML element while loading. These names exist only so that it loads. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- only the name is needed
class HTMLElement {}
const customElements = { get: (): typeof HTMLElement => HTMLElement };

export { customElements, HTMLElement };
