import * as path from 'node:path';

/** Dane dołączone do programu. To nie jest obszar roboczy, więc klient czyta je bezpośrednio. */
const ASSETS = process.env['TERM_CODE_ASSETS'] ?? path.join(import.meta.dirname, 'assets');

export const assetPath = (...segments: string[]): string => path.join(ASSETS, ...segments);
