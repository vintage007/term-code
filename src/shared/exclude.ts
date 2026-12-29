/** Domyślne wykluczenia z VS Code. Ustawienia użytkownika jeszcze nie są obsługiwane. */

/** `files.exclude`: nazwy, których nie pokazują eksplorator ani wyszukiwanie. */
export const EXCLUDED_NAMES: readonly string[] = ['.git', '.svn', '.hg', '.jj', '.sl', '.DS_Store', 'Thumbs.db'];

/** `search.exclude`: nazwy, które dodatkowo pomija wyszukiwanie. */
export const SEARCH_EXCLUDED_NAMES: readonly string[] = ['node_modules', 'bower_components', '*.code-search'];

/** Wzorce, które pasują do nazw na każdym poziomie katalogów. */
export const toGlobs = (names: readonly string[]): string[] => names.map(name => `**/${name}`);
