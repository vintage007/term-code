import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { KeyRecorder, pressedKeys } from '../../src/client/keybindings/keyRecorder.js';
import { EMPTY_KEYBINDINGS_FILE, findWhenError, parseKeybindings } from '../../src/client/keybindings/keybindingsFile.js';
import { InputDecoder, type KeyEvent } from '../../src/client/terminal/input.js';
import { Keybindings } from '../../src/client/workbench/keybindings.js';
import { ContextKeyService, type IConfigurationService } from '../../src/upstream/editor.js';

/** Klawisze tak, jak przychodzą z terminala. */
const keys = (input: string): KeyEvent[] => {
	const decoder = new InputDecoder();
	return [...decoder.feed(input), ...decoder.flush()].flatMap(pressedKeys);
};
const CTRL_K = '\x0b',
	CTRL_L = '\x0c',
	CTRL_S = '\x13',
	CTRL_Z = '\x1a',
	CTRL_Y = '\x19';

describe('plik keybindings.json', () => {
	const cases: readonly (readonly [name: string, text: string, commands: readonly (string | null)[], problems: readonly RegExp[]])[] = [
		['pusty', '', [], []],
		['nowy', EMPTY_KEYBINDINGS_FILE, [], []],
		['z komentarzem i przecinkiem na końcu', '// moje\n[{ "key": "ctrl+l", "command": "a" },]', ['a'], []],
		['z zapisem według położenia klawisza', '[{ "key": "ctrl+[KeyL]", "command": "a" }]', ['a'], []],
		[
			'z błędem składni',
			'[\n{ "key": "ctrl+l", "command": "a" }\n{ "key": "ctrl+m", "command": "b" }]',
			['a', 'b'],
			[/^line 3: Comma expected/],
		],
		['bez tablicy', '{ "key": "ctrl+l" }', [], [/must contain an array/]],
		['z wpisami, które nie są obiektami', '[null, 1, "x", { "key": "f5", "command": "a" }]', ['a'], []],
		['z nieznanym klawiszem', '[{ "key": "ctrl+foo", "command": "a" }]', ['a'], [/unknown key 'ctrl\+foo'/]],
		['ze złym warunkiem', '[{ "key": "f5", "command": "a", "when": "x &&" }]', ['a'], [/'when' of 'f5': Unexpected end/]],
		['z polami złego typu', '[{ "key": 5, "command": {}, "when": [] }]', [null], []],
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

	it('sprawdza warunek „when”', () => {
		assert.equal(findWhenError('editorTextFocus && !editorReadonly'), undefined);
		assert.ok(findWhenError('editorTextFocus &&'));
	});
});

describe('skróty użytkownika', () => {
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
	/** Polecenie uruchomione przez ostatni klawisz. */
	function run(keybindings: Keybindings, input: string): string | undefined {
		const resolution = keys(input)
			.map(key => keybindings.resolve(key))
			.at(-1);
		return resolution?.kind === 'command' ? resolution.id : undefined;
	}

	const cases: readonly (readonly [name: string, entries: readonly object[], input: string, expected: string | undefined])[] = [
		['bez wpisów działają domyślne', [], CTRL_Z, 'undo'],
		['nowy skrót', [{ key: 'ctrl+l', command: 'undo' }], CTRL_L, 'undo'],
		['nowy skrót nie zabiera domyślnego', [{ key: 'ctrl+l', command: 'undo' }], CTRL_Z, 'undo'],
		['wygrywa z domyślnym', [{ key: 'ctrl+z', command: 'redo' }], CTRL_Z, 'redo'],
		['minus usuwa domyślny', [{ key: 'ctrl+z', command: '-undo' }], CTRL_Z, undefined],
		['minus bez klawisza usuwa wszystkie', [{ command: '-redo' }], CTRL_Y, undefined],
		['puste polecenie wyłącza klawisz', [{ key: 'ctrl+z', command: '' }], CTRL_Z, undefined],
		[
			'ostatni wpis wygrywa',
			[
				{ key: 'ctrl+l', command: 'undo' },
				{ key: 'ctrl+l', command: 'redo' },
			],
			CTRL_L,
			'redo',
		],
		['niespełniony warunek', [{ key: 'ctrl+z', command: 'redo', when: 'nieMaTakiego' }], CTRL_Z, 'undo'],
		['dwuczęściowy', [{ key: 'ctrl+l ctrl+s', command: 'undo' }], CTRL_L + CTRL_S, 'undo'],
		['zakończony zwykłym znakiem', [{ key: 'ctrl+l x', command: 'undo' }], `${CTRL_L}x`, 'undo'],
		['zwykły znak', [{ key: 'shift+j', command: 'undo' }], 'J', 'undo'],
		['zapisany według położenia klawisza', [{ key: 'ctrl+[KeyL]', command: 'undo' }], CTRL_L, 'undo'],
	];
	for (const [name, entries, input, expected] of cases) {
		it(name, () => assert.equal(run(create(entries), input), expected));
	}

	it('przekazuje argumenty i pokazuje skrót użytkownika', () => {
		const keybindings = create([{ key: 'ctrl+l', command: 'undo', args: { x: 1 } }]);
		assert.deepEqual(keybindings.resolve(keys(CTRL_L)[0]!), { kind: 'command', id: 'undo', args: { x: 1 }, isChord: false });
		assert.equal(keybindings.label('undo'), 'Ctrl+L');
	});

	it('kolejne wczytanie zastępuje poprzednie i przerywa zaczęty skrót', () => {
		const keybindings = create([{ key: 'ctrl+l ctrl+s', command: 'undo' }]);
		keybindings.resolve(keys(CTRL_L)[0]!);
		assert.ok(keybindings.isChordPending);
		keybindings.setUserKeybindings([]);
		assert.ok(!keybindings.isChordPending);
		assert.equal(run(keybindings, CTRL_L + CTRL_S), undefined);
	});

	it('tylko klawisze użytkownika mogą przerwać pisanie', () => {
		const keybindings = create([{ key: 'j', command: 'undo' }]);
		assert.ok(keybindings.isUserKey(keys('j')[0]!));
		assert.ok(!keybindings.isUserKey(keys('J')[0]!));
		assert.ok(!keybindings.isUserKey(keys(' ')[0]!), 'spacja ma tylko domyślny skrót na listach');
	});
});

describe('nagrywanie skrótu', () => {
	const cases: readonly (readonly [name: string, input: string, expected: string])[] = [
		['jeden klawisz', CTRL_L, 'ctrl+l'],
		['dwie części', CTRL_K + CTRL_S, 'ctrl+k ctrl+s'],
		['trzeci klawisz zaczyna od nowa', CTRL_K + CTRL_S + CTRL_L, 'ctrl+l'],
		['strzałka z modyfikatorami', '\x1b[1;6A', 'ctrl+shift+up'],
		['rozszerzone klawisze', '\x1b[91;6u', 'ctrl+shift+['],
		['znak z Shiftem', 'K', 'shift+k'],
		['spacja', ' ', 'space'],
		['F1', '\x1bOP', 'f1'],
	];
	for (const [name, input, expected] of cases) {
		it(`${name}: ${expected}`, () => {
			const recorder = new KeyRecorder();
			assert.ok(keys(input).every(key => recorder.press(key)));
			assert.equal(recorder.label, expected);
			// Zapisany skrót musi znaczyć ten sam klawisz, który nagrano.
			assert.deepEqual(parseKeybindings(JSON.stringify([{ key: recorder.label, command: 'a' }])).problems, []);
		});
	}

	it('odrzuca znak spoza układu US, a nagrany skrót zostaje', () => {
		const recorder = new KeyRecorder();
		recorder.press(keys(CTRL_L)[0]!);
		assert.equal(recorder.press(keys('ć')[0]!), false);
		assert.equal(recorder.label, 'ctrl+l');
		recorder.clear();
		assert.equal(recorder.label, '');
	});
});
