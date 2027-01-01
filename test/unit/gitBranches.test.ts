import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sanitizeBranchName } from '../../src/client/scm/branchName.js';
import { describePrompt } from '../../src/client/scm/credentialPrompts.js';
import { gitStatusItems } from '../../src/client/scm/statusItems.js';
import type { GitHead, GitUpstream } from '../../src/shared/protocol.js';

describe('name of a new branch', () => {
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
		it(`"${typed}"`, () => assert.equal(sanitizeBranchName(typed), expected));
	}
});

describe('recognizing questions from Git and SSH', () => {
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
		[
			'Enter PIN for ECDSA-SK key /home/ja/.ssh/id_ecdsa_sk: ',
			{ kind: 'password', title: 'Enter PIN for ECDSA-SK key /home/ja/.ssh/id_ecdsa_sk', placeholder: 'PIN' },
		],
		[
			'Confirm user presence for key ECDSA-SK SHA256:abc',
			{
				kind: 'touch',
				title: 'Confirm user presence for key ECDSA-SK SHA256:abc',
				placeholder: 'Touch your security key, or press Escape to cancel',
			},
		],
		// An unknown question may concern a password, so the answer is not visible.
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

describe('Git on the status bar', () => {
	const head = (values: Partial<GitHead>): GitHead => ({
		kind: 'ready',
		root: '/repo',
		branch: 'main',
		tag: undefined,
		commit: '0123456789abcdef',
		upstream: undefined,
		remotes: [{ name: 'origin', url: 'git@serwer:x.git', isReadOnly: false }],
		operation: undefined,
		...values,
	});
	const upstream = (ahead: number, behind: number): GitUpstream => ({ remote: 'origin', name: 'main', ahead, behind });
	const items = (values: Partial<GitHead>, activity?: 'checkout' | 'sync'): string[] =>
		gitStatusItems(head(values), activity).map(({ text, command }) => `${text} | ${command ?? ''}`);
	const cases: [string, string[], string[]][] = [
		['a branch without a connection can be published', items({}), ['⎇ main | git.checkout', '⇡ Publish | git.publish']],
		['there is no other server', items({ remotes: [] }), ['⎇ main | git.checkout']],
		['both sides the same', items({ upstream: upstream(0, 0) }), ['⎇ main | git.checkout', '↻ | git.sync']],
		['difference between the sides', items({ upstream: upstream(2, 1) }), ['⎇ main | git.checkout', '↻ 1↓ 2↑ | git.sync']],
		[
			'read-only server',
			items({ upstream: upstream(2, 1), remotes: [{ name: 'origin', url: undefined, isReadOnly: true }] }),
			['⎇ main | git.checkout', '↻ 1↓ | git.sync'],
		],
		['commit instead of a branch', items({ branch: undefined }), ['⎇ 01234567 | git.checkout']],
		['tag instead of a branch', items({ branch: undefined, tag: 'v1' }), ['⎇ v1 | git.checkout']],
		['without commits', items({ commit: undefined }), ['⎇ main | git.checkout']],
		['merging', items({ operation: 'merge', remotes: [] }), ['⎇ main (Merging) | git.checkout']],
		['during a sync nothing can be clicked', items({ upstream: upstream(2, 1) }, 'sync'), ['⎇ main | ', '↻ Syncing... | ']],
		['while switching', items({ upstream: upstream(0, 0) }, 'checkout'), ['⎇ Checking out... | ', '↻ | ']],
	];
	for (const [name, actual, expected] of cases) {
		it(name, () => assert.deepEqual(actual, expected));
	}
});
