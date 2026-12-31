import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { KeyRecorder, pressedKeys } from '../../src/client/keybindings/keyRecorder.js';
import { EMPTY_KEYBINDINGS_FILE, findWhenError, parseKeybindings } from '../../src/client/keybindings/keybindingsFile.js';
import { InputDecoder, type KeyEvent } from '../../src/client/terminal/input.js';
import { Keybindings } from '../../src/client/workbench/keybindings.js';
import { ContextKeyService, type IConfigurationService } from '../../src/upstream/editor.js';

/** Keys the way they arrive from the terminal. */
const keys = (input: string): KeyEvent[] => {
	const decoder = new InputDecoder();
	return [...decoder.feed(input), ...decoder.flush()].flatMap(pressedKeys);
};
const CTRL_K = '\x0b',
	CTRL_L = '\x0c',
	CTRL_S = '\x13',
	CTRL_Z = '\x1a',
	CTRL_Y = '\x19';

describe('keybindings.json file', () => {
	const cases: readonly (readonly [name: string, text: string, commands: readonly (string | null)[], problems: readonly RegExp[]])[] = [
		['empty', '', [], []],
		['new', EMPTY_KEYBINDINGS_FILE, [], []],
		['with a comment and a trailing comma', '// moje\n[{ "key": "ctrl+l", "command": "a" },]', ['a'], []],
		['with the notation by key position', '[{ "key": "ctrl+[KeyL]", "command": "a" }]', ['a'], []],
		[
			'with a syntax error',
			'[\n{ "key": "ctrl+l", "command": "a" }\n{ "key": "ctrl+m", "command": "b" }]',
			['a', 'b'],
			[/^line 3: Comma expected/],
		],
		['without an array', '{ "key": "ctrl+l" }', [], [/must contain an array/]],
		['with entries that are not objects', '[null, 1, "x", { "key": "f5", "command": "a" }]', ['a'], []],
		['with an unknown key', '[{ "key": "ctrl+foo", "command": "a" }]', ['a'], [/unknown key 'ctrl\+foo'/]],
		['with an invalid condition', '[{ "key": "f5", "command": "a", "when": "x &&" }]', ['a'], [/'when' of 'f5': Unexpected end/]],
		['with fields of a wrong type', '[{ "key": 5, "command": {}, "when": [] }]', [null], []],
	];
	for (const [name, text, commands, problems] of cases) {
		it(name, () => {
			const parsed = parseKeybindings(text);
			assert.deepEqual(
				parsed.items.map(({ command }) => command),
				commands,
			);
			assert.equal(parsed.problems.length, problems.length, parsed.problems.join('\n'));
			problems.forEach((problem, i) => assert.match(parsed.problems[i]!, problem));
		});
	}

	it('checks the "when" condition', () => {
		assert.equal(findWhenError('editorTextFocus && !editorReadonly'), undefined);
		assert.ok(findWhenError('editorTextFocus &&'));
	});
});

describe("the user's shortcuts", () => {
	function create(entries: readonly object[]): Keybindings {
		const contextKeys = new ContextKeyService({
			getValue: () => undefined,
			onDidChangeConfiguration: () => ({ dispose: () => undefined }),
		} as unknown as IConfigurationService);
		contextKeys.createKey('textInputFocus', true);
		const keybindings = new Keybindings(contextKeys);
		keybindings.setUserKeybindings(parseKeybindings(JSON.stringify(entries)).items);
		return keybindings;
	}
	/** The command run by the last key. */
	function run(keybindings: Keybindings, input: string): string | undefined {
		const resolution = keys(input)
			.map(key => keybindings.resolve(key))
			.at(-1);
		return resolution?.kind === 'command' ? resolution.id : undefined;
	}

	const cases: readonly (readonly [name: string, entries: readonly object[], input: string, expected: string | undefined])[] = [
		['without entries the defaults work', [], CTRL_Z, 'undo'],
		['new shortcut', [{ key: 'ctrl+l', command: 'undo' }], CTRL_L, 'undo'],
		['a new shortcut does not take away the default', [{ key: 'ctrl+l', command: 'undo' }], CTRL_Z, 'undo'],
		['wins over the default', [{ key: 'ctrl+z', command: 'redo' }], CTRL_Z, 'redo'],
		['a minus removes the default', [{ key: 'ctrl+z', command: '-undo' }], CTRL_Z, undefined],
		['a minus without a key removes all', [{ command: '-redo' }], CTRL_Y, undefined],
		['an empty command disables the key', [{ key: 'ctrl+z', command: '' }], CTRL_Z, undefined],
		[
			'the last entry wins',
			[
				{ key: 'ctrl+l', command: 'undo' },
				{ key: 'ctrl+l', command: 'redo' },
			],
			CTRL_L,
			'redo',
		],
		['condition not met', [{ key: 'ctrl+z', command: 'redo', when: 'nieMaTakiego' }], CTRL_Z, 'undo'],
		['two-part', [{ key: 'ctrl+l ctrl+s', command: 'undo' }], CTRL_L + CTRL_S, 'undo'],
		['ending with an ordinary character', [{ key: 'ctrl+l x', command: 'undo' }], `${CTRL_L}x`, 'undo'],
		['ordinary character', [{ key: 'shift+j', command: 'undo' }], 'J', 'undo'],
		['written by key position', [{ key: 'ctrl+[KeyL]', command: 'undo' }], CTRL_L, 'undo'],
	];
	for (const [name, entries, input, expected] of cases) {
		it(name, () => assert.equal(run(create(entries), input), expected));
	}

	it("passes on the arguments and shows the user's shortcut", () => {
		const keybindings = create([{ key: 'ctrl+l', command: 'undo', args: { x: 1 } }]);
		assert.deepEqual(keybindings.resolve(keys(CTRL_L)[0]!), { kind: 'command', id: 'undo', args: { x: 1 }, isChord: false });
		assert.equal(keybindings.label('undo'), 'Ctrl+L');
	});

	it('another load replaces the previous one and interrupts a shortcut in progress', () => {
		const keybindings = create([{ key: 'ctrl+l ctrl+s', command: 'undo' }]);
		keybindings.resolve(keys(CTRL_L)[0]!);
		assert.ok(keybindings.isChordPending);
		keybindings.setUserKeybindings([]);
		assert.ok(!keybindings.isChordPending);
		assert.equal(run(keybindings, CTRL_L + CTRL_S), undefined);
	});

	it("only the user's keys can interrupt typing", () => {
		const keybindings = create([{ key: 'j', command: 'undo' }]);
		assert.ok(keybindings.isUserKey(keys('j')[0]!));
		assert.ok(!keybindings.isUserKey(keys('J')[0]!));
		assert.ok(!keybindings.isUserKey(keys(' ')[0]!), 'the space bar has only a default shortcut on lists');
	});
});

describe('recording a shortcut', () => {
	const cases: readonly (readonly [name: string, input: string, expected: string])[] = [
		['one key', CTRL_L, 'ctrl+l'],
		['two parts', CTRL_K + CTRL_S, 'ctrl+k ctrl+s'],
		['the third key starts over', CTRL_K + CTRL_S + CTRL_L, 'ctrl+l'],
		['arrow with modifiers', '\x1b[1;6A', 'ctrl+shift+up'],
		['extended keys', '\x1b[91;6u', 'ctrl+shift+['],
		['character with Shift', 'K', 'shift+k'],
		['space', ' ', 'space'],
		['F1', '\x1bOP', 'f1'],
	];
	for (const [name, input, expected] of cases) {
		it(`${name}: ${expected}`, () => {
			const recorder = new KeyRecorder();
			assert.ok(keys(input).every(key => recorder.press(key)));
			assert.equal(recorder.label, expected);
			// The saved shortcut must mean the same key that was recorded.
			assert.deepEqual(parseKeybindings(JSON.stringify([{ key: recorder.label, command: 'a' }])).problems, []);
		});
	}

	it('rejects a character outside the US layout, and the recorded shortcut stays', () => {
		const recorder = new KeyRecorder();
		recorder.press(keys(CTRL_L)[0]!);
		assert.equal(recorder.press(keys('ć')[0]!), false);
		assert.equal(recorder.label, 'ctrl+l');
		recorder.clear();
		assert.equal(recorder.label, '');
	});
});
