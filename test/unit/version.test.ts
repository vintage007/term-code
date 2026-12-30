/** The version number comes from package.json, and the release candidate suffix from the tag that CI runs for. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const { version: number } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
/** The variables are the ones GitHub Actions sets; an empty tag means an ordinary branch. */
const run = (tag: string): { status: number | null; stdout: string } =>
	spawnSync('scripts/version.sh', {
		encoding: 'utf8',
		env: { ...process.env, GITHUB_REF_TYPE: tag ? 'tag' : 'branch', GITHUB_REF_NAME: tag || 'main' },
	});

describe('program version', () => {
	for (const [tag, expected] of [
		['', number],
		[`v${number}`, number],
		[`v${number}-rc1`, `${number}-rc1`],
		[`v${number}-rc99`, `${number}-rc99`],
	] as const) {
		it(`tag "${tag}" gives ${expected}`, () => assert.equal(run(tag).stdout, `${expected}\n`));
	}

	for (const tag of [
		number,
		'v99.0.0',
		`v${number}1`,
		...['rc0', 'rc01', 'rc100', 'rc', 'RC1', 'rc1.2'].map(suffix => `v${number}-${suffix}`),
	]) {
		it(`rejects tag "${tag}"`, () => {
			const { status, stdout } = run(tag);
			assert.equal(status, 1);
			assert.equal(stdout, '');
		});
	}
});
