// Składa samodzielne paczki do dist/: program z `out/`, Node i części natywne wybranej platformy oraz licencje.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
	chmodSync,
	cpSync,
	createReadStream,
	createWriteStream,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { copyNative } from './native.mjs';

const PLATFORMS = ['linux-x64', 'linux-arm64', 'darwin-arm64'];
/** Przekroczenie oznacza zwykle, że do paczki trafiło coś zbędnego. Prawie wszystko zajmuje Node. */
const MAX_ARCHIVE_MB = 60;
const MB = 1024 * 1024;

const root = path.join(import.meta.dirname, '..'),
	out = path.join(root, 'out'),
	dist = path.join(root, 'dist');
const version = execFileSync(path.join(import.meta.dirname, 'version.sh'), { encoding: 'utf8' }).trim();
/** Data commita zamiast bieżącej: ten sam kod daje wtedy tę samą paczkę. Zmienna jest zwyczajowa: https://reproducible-builds.org */
const builtAt = Number(
	process.env.SOURCE_DATE_EPOCH ?? execFileSync('git', ['show', '-s', '--format=%ct', 'HEAD'], { cwd: root, encoding: 'utf8' }),
);

/** Pliki z `out/` potrzebne tylko autorowi albo zależne od platformy, które dokłada `copyNative`. */
const isShipped = file => !/^(test|bin|node_modules|licenses|cli\.css)(\/|$)|\.map$/.test(path.relative(out, file));

/** Prawa plików w repo zależą od `umask` autora, a paczka ma działać dla każdego użytkownika. Daty zależą od chwili budowania. */
function normalize(folder) {
	const names = readdirSync(folder, { recursive: true }).sort();
	for (const file of ['.', ...names].map(name => path.join(folder, name))) {
		const stat = statSync(file);
		chmodSync(file, stat.isDirectory() || stat.mode & 0o100 ? 0o755 : 0o644);
		utimesSync(file, builtAt, builtAt);
	}
	return names;
}

/** Archiwum bez nazwy autora, atrybutów macOS i przypadkowej kolejności plików. */
function tar(name, names, target) {
	const owner =
		process.platform === 'darwin'
			? ['--uid=0', '--gid=0', '--uname=', '--gname=', '--no-mac-metadata']
			: ['--owner=0', '--group=0', '--numeric-owner'];
	execFileSync('tar', ['-cf', target, '--format=ustar', '--no-recursion', ...owner, '-C', dist, '-T', '-'], {
		input: [name, ...names.map(file => path.join(name, file))].join('\n'),
	});
}

async function createPackage(platform) {
	const name = `term-code-${version}-${platform}`,
		folder = path.join(dist, name),
		library = path.join(folder, 'lib'),
		node = path.join(root, `.tools/node-${platform}`);
	execFileSync(path.join(import.meta.dirname, 'install-node.sh'), [platform], { stdio: ['ignore', 'ignore', 'inherit'] });

	cpSync(out, library, { recursive: true, filter: isShipped });
	copyNative(platform, library);
	cpSync(path.join(node, 'bin/node'), path.join(library, 'node'));
	cpSync(path.join(import.meta.dirname, 'launcher.sh'), path.join(folder, 'bin/term-code'));
	cpSync(path.join(out, 'licenses'), path.join(folder, 'licenses'), { recursive: true });
	cpSync(path.join(node, 'LICENSE'), path.join(folder, 'licenses/node/LICENSE'));

	const uncompressed = path.join(dist, `${name}.tar`),
		archive = `${uncompressed}.gz`;
	tar(name, normalize(folder), uncompressed);
	await pipeline(createReadStream(uncompressed), createGzip({ level: 9 }), createWriteStream(archive));
	rmSync(uncompressed);
	rmSync(folder, { recursive: true });

	const { size } = statSync(archive);
	console.log(`${path.basename(archive)}  ${(size / MB).toFixed(1)} MB`);
	if (size > MAX_ARCHIVE_MB * MB) {
		throw new Error(`Paczka jest większa niż ${MAX_ARCHIVE_MB} MB`);
	}
	return `${createHash('sha256').update(readFileSync(archive)).digest('hex')}  ${path.basename(archive)}\n`;
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
const sums = await Promise.all(PLATFORMS.map(createPackage));
// Format `sha256sum`, więc paczkę można sprawdzić poleceniem `sha256sum --check --ignore-missing SHA256SUMS`.
writeFileSync(path.join(dist, 'SHA256SUMS'), sums.join(''));
