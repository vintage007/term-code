import type { IProductConfiguration } from 'vs/base/common/product.js';
import product from 'vs/platform/product/common/product.js';

/** The program description from `build.mjs`. `vscodeVersion` is the Code - OSS release that it is based on. */
type Product = IProductConfiguration & { readonly vscodeVersion: string };

// VS Code advises against this import only because the web version can replace these values. Here they are constant.
// eslint-disable-next-line @typescript-eslint/no-deprecated
const termCode = product as Product;
export { termCode as product };
