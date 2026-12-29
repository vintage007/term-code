import React, { useReducer } from 'react';
import { Box, render, Text, useApp, useCursor, useInput, useWindowSize } from 'ink';
import { App, type Command, type Row } from './app.js';

const app = await App.open(process.argv.slice(2));

const Line = ({ row }: { row: Row }) => (
	<Text wrap="truncate">
		{row.map((s, i) => <Text key={i} color={s.fg} backgroundColor={s.bg} bold={s.bold ?? false} italic={s.italic ?? false} underline={s.underline ?? false}>{s.text}</Text>)}
	</Text>
);
const Lines = ({ rows }: { rows: Row[] }) => <Box flexDirection="column" flexShrink={0}>{rows.map((row, i) => <Line key={i} row={row} />)}</Box>;

function Workbench() {
	const { columns, rows } = useWindowSize();
	const { exit } = useApp();
	const { setCursorPosition } = useCursor();
	const [, refresh] = useReducer((n: number) => n + 1, 0);

	useInput((input, key) => {
		const command: Command | undefined = key.ctrl && input === 'q' ? 'quit' : key.ctrl && input === 'b' ? 'toggleSidebar' : key.ctrl && key.pageDown ? 'nextTab'
			: key.upArrow ? 'up' : key.downArrow ? 'down' : key.leftArrow ? 'left' : key.rightArrow ? 'right'
				: key.pageUp ? 'pageUp' : key.pageDown ? 'pageDown' : key.return ? 'enter' : key.backspace || key.delete ? 'backspace' : undefined;
		if (command === 'quit') { exit(); return; }
		if (command) { app.run(command); } else if (input && !key.ctrl && !key.meta) { app.type(input); }
		refresh();
	});

	app.resize(columns, rows);
	const v = app.view();
	setCursorPosition(v.cursor);
	return (
		<Box flexDirection="column" width={columns} height={rows}>
			<Box>
				<Lines rows={v.activityBar} />
				{v.sideBar.length > 0 && <Lines rows={v.sideBar} />}
				<Box flexDirection="column"><Line row={v.tabs} /><Line row={v.breadcrumb} /><Lines rows={v.editor} /></Box>
			</Box>
			<Line row={v.statusBar} />
		</Box>
	);
}

const instance = render(<Workbench />, { alternateScreen: true, incrementalRendering: true, maxFps: 250, exitOnCtrlC: false, interactive: true });
await instance.waitUntilExit();
process.exit(0);
