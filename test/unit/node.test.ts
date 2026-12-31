/** `make` must use Node from .tools, not the one installed in the system. `make` 3.81 from macOS does so only with a setting in the Makefile. */
import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { it } from 'node:test';

it('the tests run on Node from .tools', () => assert.equal(process.execPath, realpathSync('.tools/node/bin/node')));
