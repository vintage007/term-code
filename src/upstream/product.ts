import type { IProductConfiguration } from 'vs/base/common/product.js';
import product from 'vs/platform/product/common/product.js';

/** Opis programu z `build.mjs`. `vscodeVersion` to wydanie Code - OSS, na którym powstał. */
type Product = IProductConfiguration & { readonly vscodeVersion: string };

// VS Code odradza ten import tylko dlatego, że w wersji webowej można podmienić te wartości. Tu są stałe.
// eslint-disable-next-line @typescript-eslint/no-deprecated
const termCode = product as Product;
export { termCode as product };
