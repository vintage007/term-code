import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

const only = (message, ...group) => ({ group, message });
const VSCODE = only('Import VS Code modules through src/upstream.', 'vs/*', 'vscode-git/*', 'vscode');
const DISK = {
	paths: ['node:fs', 'node:fs/promises', 'node:child_process'].map(name => ({
		name,
		message: "The client reaches the user's files and processes through the server.",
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
			// Control characters are the essence of a terminal program.
			'no-control-regex': 'off',
			// Values from VS Code are sometimes numbers in templates; we use `!` only where nearby code checks the condition.
			'@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
			'@typescript-eslint/no-non-null-assertion': 'off',
			// `catch` has the type `any`, as in the VS Code configuration (`useUnknownInCatchVariables`).
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/use-unknown-in-catch-callback-variable': 'off',
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/no-empty-function': 'off',
			// VS Code interfaces require a `Promise` even where our version has nothing to wait for.
			'@typescript-eslint/require-await': 'off',
			'@typescript-eslint/no-invalid-void-type': 'off',
		},
	},
	restrict(['src/shared/**'], { patterns: [VSCODE, only('src/shared does not depend on other parts.', '../*')] }),
	restrict(['src/server/**'], { patterns: [VSCODE, only('The server does not know the client.', '**/client/**', '**/cli/**')] }),
	restrict(['src/cli/**'], { patterns: [VSCODE, only('The server runs in a separate process.', '**/server/**')] }),
	restrict(['src/client/**'], {
		...DISK,
		patterns: [VSCODE, only('The client talks to the server only through the protocol.', '**/server/**', '**/cli/**')],
	}),
	// The theme and languages are program data, not the user's files.
	restrict(['src/client/theme.ts', 'src/client/editor/languages.ts'], { patterns: [VSCODE] }),
	{ files: ['test/**'], rules: { '@typescript-eslint/no-floating-promises': 'off', '@typescript-eslint/require-await': 'off' } },
);
