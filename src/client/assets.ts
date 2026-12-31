import * as path from 'node:path';

/** Data bundled with the program. This is not the workspace, so the client reads it directly. */
const ASSETS = process.env['TERM_CODE_ASSETS'] ?? path.join(import.meta.dirname, 'assets');

export const assetPath = (...segments: string[]): string => path.join(ASSETS, ...segments);
