import termkit from 'terminal-kit';
import { App, type Command, type Row } from './app.js';

const KEYS: Record<string, Command> = {
	UP: 'up', DOWN: 'down', LEFT: 'left', RIGHT: 'right', PAGE_UP: 'pageUp', PAGE_DOWN: 'pageDown',
	ENTER: 'enter', BACKSPACE: 'backspace', CTRL_B: 'toggleSidebar', CTRL_PAGE_DOWN: 'nextTab', CTRL_Q: 'quit',
};

const app = await App.open(process.argv.slice(2));
const term = termkit.terminal;
let buffer = create();

function create() { return new termkit.ScreenBufferHD({ dst: term, width: term.width, height: term.height }); }

function put(x: number, y: number, row: Row): void {
	buffer.moveTo(x, y);
	for (const s of row) {
		buffer.put({ attr: { color: s.fg, bgColor: s.bg, bold: s.bold, italic: s.italic, underline: s.underline }, markup: false, wrap: false }, '%s', s.text);
	}
}

function render(): void {
	const v = app.view();
	const editorX = 4 + (v.sideBar.length ? 30 : 0);
	v.activityBar.forEach((row, y) => put(0, y, row));
	v.sideBar.forEach((row, y) => put(4, y, row));
	put(editorX, 0, v.tabs);
	put(editorX, 1, v.breadcrumb);
	v.editor.forEach((row, i) => put(editorX, 2 + i, row));
	put(0, v.activityBar.length, v.statusBar);
	buffer.draw({ delta: true });
	buffer.moveTo(v.cursor.x, v.cursor.y);
	buffer.drawCursor();
}

let scheduled = false;
function schedule(): void {
	if (scheduled) { return; }
	scheduled = true;
	setImmediate(() => { scheduled = false; render(); });
}

let restored = false;
function restore(): void {
	if (restored) { return; }
	restored = true;
	term.styleReset();
	term.grabInput(false);
	term.fullscreen(false);
}
process.on('exit', restore);
for (const [signal, code] of [['SIGTERM', 143], ['SIGHUP', 129], ['SIGINT', 130]] as const) { process.on(signal, () => process.exit(code)); }

term.fullscreen(true);
term.grabInput(true);
term.on('key', (name: string, _matches: string[], data: { isCharacter: boolean }) => {
	const command = KEYS[name];
	if (command === 'quit') { process.exit(0); }
	if (command) { app.run(command); } else if (data.isCharacter) { app.type(name); } else { return; }
	schedule();
});
term.on('resize', (width: number, height: number) => { app.resize(width, height); buffer = create(); term.clear(); render(); });
app.resize(term.width, term.height);
render();
