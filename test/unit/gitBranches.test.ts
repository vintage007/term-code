import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sanitizeBranchName } from '../../src/client/scm/branchName.js';
import { describePrompt } from '../../src/client/scm/credentialPrompts.js';
import { gitStatusItems } from '../../src/client/scm/statusItems.js';
import type { GitHead, GitUpstream } from '../../src/shared/protocol.js';

describe('nazwa nowej gałęzi', () => {
	const cases: [string, string][] = [
		['feature/nowa', 'feature/nowa'],
		['nowa praca', 'nowa-praca'],
		['  --force', 'force'],
		['a..b~c^d:e\\f*g[h', 'a-b-c-d-e-f-g-h'],
		['.ukryta', '-ukryta'],
		['x.lock', 'x-'],
		['zażółć', 'zażółć'],
	];
	for (const [typed, expected] of cases) {
		it(`„${typed}”`, () => assert.equal(sanitizeBranchName(typed), expected));
	}
});

describe('rozpoznawanie pytań Gita i SSH', () => {
	const cases: [string, ReturnType<typeof describePrompt>][] = [
		["Username for 'https://gitlab.com': ", { kind: 'text', title: "Username for 'https://gitlab.com'", placeholder: 'Username' }],
		[
			"Password for 'https://ja@gitlab.com': ",
			{ kind: 'password', title: "Password for 'https://ja@gitlab.com'", placeholder: 'Password' },
		],
		["git@serwer's password: ", { kind: 'password', title: "git@serwer's password", placeholder: 'Password' }],
		[
			"Enter passphrase for key '/home/ja/.ssh/id_ed25519': ",
			{ kind: 'password', title: "Enter passphrase for key '/home/ja/.ssh/id_ed25519'", placeholder: 'Passphrase' },
		],
		// Nieznane pytanie może dotyczyć hasła, więc odpowiedzi nie widać.
		['Verification code: ', { kind: 'password', title: 'Verification code', placeholder: '' }],
		['Username or password? ', { kind: 'text', title: 'Username or password?', placeholder: 'Username' }],
		[
			"The authenticity of host 'gitlab.com (172.65.251.78)' can't be established.\nED25519 key fingerprint is SHA256:abc.\nThis key is not known by any other names.\nAre you sure you want to continue connecting (yes/no/[fingerprint])? ",
			{
				kind: 'confirm',
				title:
					"The authenticity of host 'gitlab.com (172.65.251.78)' can't be established. ED25519 key fingerprint is SHA256:abc. This key is not known by any other names.",
				placeholder: 'Are you sure you want to continue connecting?',
			},
		],
	];
	for (const [text, expected] of cases) {
		it(text.trim().split('\n')[0], () => assert.deepEqual(describePrompt(text), expected));
	}
});

describe('Git na pasku stanu', () => {
	const head = (values: Partial<GitHead>): GitHead => ({
		kind: 'ready',
		root: '/repo',
		branch: 'main',
		tag: undefined,
		commit: '0123456789abcdef',
		upstream: undefined,
		remotes: [{ name: 'origin', url: 'git@serwer:x.git', isReadOnly: false }],
		isMerging: false,
		isRebasing: false,
		...values,
	});
	const upstream = (ahead: number, behind: number): GitUpstream => ({ remote: 'origin', name: 'main', ahead, behind });
	const items = (values: Partial<GitHead>, activity?: 'checkout' | 'sync'): string[] =>
		gitStatusItems(head(values), activity).map(({ text, command }) => `${text} | ${command ?? ''}`);
	const cases: [string, string[], string[]][] = [
		['gałąź bez połączenia można opublikować', items({}), ['⎇ main | git.checkout', '⇡ Publish | git.publish']],
		['nie ma innego serwera', items({ remotes: [] }), ['⎇ main | git.checkout']],
		['obie strony takie same', items({ upstream: upstream(0, 0) }), ['⎇ main | git.checkout', '↻ | git.sync']],
		['różnica między stronami', items({ upstream: upstream(2, 1) }), ['⎇ main | git.checkout', '↻ 1↓ 2↑ | git.sync']],
		[
			'serwer tylko do odczytu',
			items({ upstream: upstream(2, 1), remotes: [{ name: 'origin', url: undefined, isReadOnly: true }] }),
			['⎇ main | git.checkout', '↻ 1↓ | git.sync'],
		],
		['commit zamiast gałęzi', items({ branch: undefined }), ['⎇ 01234567 | git.checkout']],
		['tag zamiast gałęzi', items({ branch: undefined, tag: 'v1' }), ['⎇ v1 | git.checkout']],
		['bez commitów', items({ commit: undefined }), ['⎇ main | git.checkout']],
		['scalanie', items({ isMerging: true, remotes: [] }), ['⎇ main (Merging) | git.checkout']],
		['w trakcie synchronizacji nic nie da się kliknąć', items({ upstream: upstream(2, 1) }, 'sync'), ['⎇ main | ', '↻ Syncing... | ']],
		['w trakcie przełączania', items({ upstream: upstream(0, 0) }, 'checkout'), ['⎇ Checking out... | ', '↻ | ']],
	];
	for (const [name, actual, expected] of cases) {
		it(name, () => assert.deepEqual(actual, expected));
	}
});
