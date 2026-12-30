import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const only = (message, ...group) => ({ group, message });
const VSCODE = only('Moduły VS Code importuj przez src/upstream.', 'vs/*', 'vscode-git/*', 'vscode');
const DISK = {
	paths: ['node:fs', 'node:fs/promises', 'node:child_process'].map(name => ({
		name,
		message: 'Do plików i procesów użytkownika klient sięga przez serwer.',
	})),
};
const restrict = (files, options) => ({ files, rules: { '@typescript-eslint/no-restricted-imports': ['error', options] } });

export default defineConfig(
	{ ignores: ['out', 'dist', 'lib', 'prototypes', 'node_modules', '*.mjs', 'scripts'] },
	tseslint.configs.strictTypeChecked,
	{
		languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
		linterOptions: { reportUnusedDisableDirectives: 'error' },
		rules: {
			'@typescript-eslint/explicit-module-boundary-types': 'error',
			// Znaki sterujące to istota programu terminalowego.
			'no-control-regex': 'off',
			// Wartości z VS Code bywają liczbami w szablonach; `!` stosujemy tylko tam, gdzie warunek sprawdza kod obok.
			'@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
			'@typescript-eslint/no-non-null-assertion': 'off',
			// `catch` ma typ `any`, tak jak w konfiguracji VS Code (`useUnknownInCatchVariables`).
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/use-unknown-in-catch-callback-variable': 'off',
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-empty-function': 'off',
			// Interfejsy VS Code wymagają `Promise` także tam, gdzie nasza wersja nie ma na co czekać.
			'@typescript-eslint/require-await': 'off',
			'@typescript-eslint/no-invalid-void-type': 'off',
		},
	},
	restrict(['src/shared/**'], { patterns: [VSCODE, only('src/shared nie zależy od innych części.', '../*')] }),
	restrict(['src/server/**'], { patterns: [VSCODE, only('Serwer nie zna klienta.', '**/client/**', '**/cli/**')] }),
	restrict(['src/cli/**'], { patterns: [VSCODE, only('Serwer działa w osobnym procesie.', '**/server/**')] }),
	restrict(['src/client/**'], {
		...DISK,
		patterns: [VSCODE, only('Klient rozmawia z serwerem tylko przez protokół.', '**/server/**', '**/cli/**')],
	}),
	// Motyw i języki to dane programu, a nie pliki użytkownika.
	restrict(['src/client/theme.ts', 'src/client/editor/languages.ts'], { patterns: [VSCODE] }),
	{ files: ['test/**'], rules: { '@typescript-eslint/no-floating-promises': 'off', '@typescript-eslint/require-await': 'off' } },
);
