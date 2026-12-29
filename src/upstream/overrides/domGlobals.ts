/** `vs/base/browser/dom.ts` definiuje przy wczytywaniu własny element HTML. Te nazwy istnieją tylko po to, żeby się wczytał. */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- potrzebna jest sama nazwa
class HTMLElement {}
const customElements = { get: (): typeof HTMLElement => HTMLElement };

export { customElements, HTMLElement };
