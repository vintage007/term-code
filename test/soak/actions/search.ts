/** Searching and replacing in the whole project. */
import { KEY } from '../../e2e/harness.js';
import { checkEqual, defineActions, type Session } from '../session.js';

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;
/** What the search should find, counted without the program. */
function expectedResult({ project }: Session, word: string): string {
	const counts = project.files.map(file => project.read(file).toLowerCase().split(word).length - 1).filter(count => count > 0);
	return counts.length
		? `${plural(
				counts.reduce((a, b) => a + b, 0),
				'result',
			)} in ${plural(counts.length, 'file')}`
		: 'No results found';
}

export const SEARCH_ACTIONS = defineActions([
	{
		name: 'search: find a word in the project',
		weight: 6,
		run: async session => {
			const { project, user } = session,
				word = project.word();
			// The search also covers open files, even those that have just disappeared from the disk.
			await session.closeAll();
			await session.run('Search: Find in Files', 'SEARCH');
			await user.press([KEY.ctrl('a'), word], expectedResult(session, word));
			if (!user.has('No results found')) {
				await user.press(KEY.f4, /\(\d+ selected\)/, 'the first match in the editor');
			}
		},
	},
	{
		name: 'search: replace in several files',
		weight: 3,
		run: async session => {
			const { project, user } = session,
				from = `zamien${project.number()}`,
				to = `nowe${project.number()}`,
				files = ['src', 'docs', 'config'].map(folder => `${folder}/${project.newFileName('txt')}`);
			files.forEach(file => project.write(file, `przed ${from} po\n${from}\n`));
			await session.run('Search: Replace in Files', 'SEARCH');
			await user.press([KEY.ctrl('a'), from, KEY.down, KEY.ctrl('a'), to], '6 results in 3 files');
			await user.press(KEY.ctrlAltEnter, '[Replace]');
			await user.press(KEY.enter, 'Replaced 6 occurrences');
			files.forEach(file => checkEqual(project.read(file), session.saved(`przed ${to} po\n${to}\n`), `replaced text in ${file}`));
		},
	},
	{
		name: 'search: open a file by a part of its name',
		weight: 4,
		run: async session => {
			const { project, random } = session;
			await session.open(random.pick(project.editable));
		},
	},
]);
