/** Menu „Edit” z paska: otwieranie, przechodzenie z „File” i to, czego dotyczą jego pozycje. */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { describe, it } from 'node:test';
import { copied, KEY, MOUSE, withApp, type App } from './harness.js';

const files = { 'a.ts': 'raz\ndwa\n', 'kat/b.ts': 'raz\n' };
const PROMPT = /│\$ +$/;
const FILE = { x: 2, y: 0 },
	EDIT = { x: 8, y: 0 };
/** Pozycje, których nie ma w innych menu ani nigdzie indziej na ekranie. */
const IN_FILE = 'New Text File',
	IN_EDIT = 'Toggle Line Comment';
const text = (app: App): string => app.screen.join('\n');
const hasOnly = (app: App, shown: string, hidden: string) => (): boolean => text(app).includes(shown) && !text(app).includes(hidden);
const isClosed = (app: App) => (): boolean => !text(app).includes(IN_FILE) && !text(app).includes(IN_EDIT);

/** Wybiera pozycję menu i czeka, aż menu zniknie, bo zasłania treść. */
async function choose(app: App, item: string): Promise<void> {
	await app.press(MOUSE.click(EDIT), IN_EDIT);
	await app.press(MOUSE.click(app.find(`│ ${item} `, 2)), isClosed(app));
}
async function openFile(app: App, name = 'a.ts'): Promise<void> {
	await app.until(name);
	await app.press(KEY.ctrl('p') + name, '┌─');
	await app.press(KEY.enter, new RegExp(`${name} ×`));
	await app.until(() => !text(app).includes('┌─'));
}

describe('menu Edit', { concurrency: 4 }, () => {
	it('otwiera się z klawiatury, pokazuje skróty i mieści w 80×24', () =>
		withApp(
			files,
			async app => {
				await openFile(app);
				await app.press(KEY.f10, IN_FILE);
				await app.press(KEY.right, hasOnly(app, IN_EDIT, IN_FILE));
				assert.match(app.screen[0]!, /^ File {2}Edit /);
				assert.equal(app.find('┌').x, ' File '.length);
				for (const line of [
					/│ Undo +Ctrl\+Z +│/,
					/│ Redo +Ctrl\+Y +│/,
					/│ Cut +Ctrl\+X +│/,
					/│ Copy +Ctrl\+C +│/,
					/│ Paste +Ctrl\+V +│/,
					/│ Find +Ctrl\+F +│/,
					/│ Replace +Ctrl\+H +│/,
					/│ Find in Files +Ctrl\+Shift\+F +│/,
					/│ Replace in Files +Ctrl\+Shift\+H +│/,
					/│ Toggle Line Comment +Ctrl\+\/ +│/,
					/│ Toggle Block Comment +Ctrl\+Shift\+A +│/,
				]) {
					assert.match(text(app), line);
				}
				await app.press(KEY.left, hasOnly(app, IN_FILE, IN_EDIT));
				await app.press(KEY.left, 'Shrink Selection', 'z pierwszego menu do ostatniego');
				await app.press(KEY.left, hasOnly(app, IN_EDIT, 'Shrink Selection'));
				await app.press(KEY.escape, isClosed(app));
				await app.press(KEY.alt('e'), IN_EDIT, 'Alt+E');
				await app.press(KEY.f10, isClosed(app));
			},
			{ cols: 80, rows: 24 },
		));

	it('mysz przechodzi z jednego menu do drugiego jednym kliknięciem', () =>
		withApp(files, async app => {
			await app.until('kat');
			await app.press(MOUSE.click(FILE), IN_FILE);
			await app.press(MOUSE.click(EDIT), hasOnly(app, IN_EDIT, IN_FILE));
			await app.press(MOUSE.click(EDIT), isClosed(app), 'drugie kliknięcie zamyka');
			await app.press(MOUSE.click(EDIT), IN_EDIT);
			await app.press(MOUSE.click({ x: 70, y: 0 }), isClosed(app), 'pasek obok nazw tylko zamyka');
			await app.press(MOUSE.rightClick(app.find('a.ts')), 'Copy Path');
			await app.press(MOUSE.click(FILE), hasOnly(app, IN_FILE, 'Copy Path'));
		}));

	it('działa na pliku w edytorze', () =>
		withApp(files, async app => {
			await openFile(app);
			await choose(app, 'Toggle Line Comment');
			await app.until('// raz');
			await choose(app, 'Undo');
			await app.until(() => !text(app).includes('// raz'));
			await choose(app, 'Redo');
			await app.until('// raz');
			await choose(app, 'Undo');
			await app.press(KEY.shiftRight.repeat(3), '(3 selected)');
			await choose(app, 'Toggle Block Comment');
			await app.until('/* raz */');
			await choose(app, 'Undo');
			await app.until('(3 selected)');
			await choose(app, 'Cut');
			await app.until(() => copied(app).at(-1) === 'raz' && !text(app).includes('raz'));
			await choose(app, 'Paste');
			await app.press('!', 'raz!', 'fokus wrócił do edytora');
			await choose(app, 'Find');
			await app.press('dwa', '1 of 1', 'fokus jest w polu szukania');
			await app.press(KEY.escape, () => !text(app).includes('of 1'));
			await choose(app, 'Replace');
			await app.until('Replace');
			await app.press(KEY.escape, () => !text(app).includes('Replace'));
			await choose(app, 'Replace in Files');
			await app.until('SEARCH');
			assert.match(text(app), /Replace/);
		}));

	it('w eksploratorze kopiuje i wycina pliki, a nie tekst z edytora', () =>
		withApp(files, async (app, { file }) => {
			await openFile(app);
			// Nazwa pliku jest też na pasku tytułu, więc wiersz wskazuje katalog nad nim.
			const folder = app.find('› kat');
			app.send(MOUSE.click({ x: folder.x, y: folder.y + 1 }));
			await app.press(MOUSE.click(EDIT), IN_EDIT);
			const paste = app.find('│ Paste ', 2);
			assert.ok(app.isDim(paste.x, paste.y), 'nie ma jeszcze czego wkleić');
			await app.press(KEY.escape, isClosed(app));
			await choose(app, 'Copy');
			await choose(app, 'Paste');
			await app.until('a copy.ts');
			assert.equal(fs.readFileSync(file('a copy.ts'), 'utf8'), files['a.ts']);
			await app.press(MOUSE.click(app.find('a copy.ts')), /a copy\.ts ×/);
			await choose(app, 'Cut');
			await app.press(MOUSE.click(folder), 'b.ts');
			await choose(app, 'Paste');
			await app.until(() => fs.existsSync(file('kat/a copy.ts')) && !fs.existsSync(file('a copy.ts')), 'plik jest w katalogu');
			assert.deepEqual(copied(app), []);
			assert.equal(fs.readFileSync(file('a.ts'), 'utf8'), files['a.ts']);
		}));

	it('w terminalu wkleja do powłoki, a skrót Alt+E zostawia jej', () =>
		withApp(files, async app => {
			await openFile(app);
			await app.press(KEY.shiftRight.repeat(3), '(3 selected)');
			await choose(app, 'Copy');
			await app.press(KEY.ctrlJ, PROMPT);
			await app.press(MOUSE.click(EDIT), IN_EDIT);
			for (const item of ['Cut', 'Copy']) {
				const { x, y } = app.find(`│ ${item} `, 2);
				assert.ok(app.isDim(x, y), item);
			}
			await app.press(MOUSE.click(app.find('│ Paste ', 2)), isClosed(app));
			await app.until(/│\$ raz/);
			await app.press(KEY.alt('e') + 'x', /│\$ raz.*x/);
			assert.ok(isClosed(app)());
		}));

	it('bez otwartego pliku nie da się szukać w pliku ani niczego wyciąć', () =>
		withApp({ 'kat/b.ts': '' }, async app => {
			await app.until('kat');
			await app.press(MOUSE.click({ x: 60, y: 15 }) + KEY.alt('e'), IN_EDIT);
			for (const item of ['Cut', 'Copy', 'Paste', 'Find', 'Replace']) {
				const { x, y } = app.find(`│ ${item} `, 2);
				assert.ok(app.isDim(x, y), item);
			}
			await app.press(MOUSE.click(app.find('Undo')), isClosed(app));
			await choose(app, 'Toggle Line Comment');
			await choose(app, 'Find in Files');
			await app.until('SEARCH');
		}));
});
