import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';

export interface HttpRepository {
	readonly url: string;
	readonly close: () => void;
}

/** Serves a repository over HTTP on this computer and requires a password. Allows only pulling. */
export async function serveRepository(folder: string, { user, password }: { user: string; password: string }): Promise<HttpRepository> {
	// Without this file Git will not fetch a repository from an ordinary file server.
	execFileSync('git', ['-C', folder, 'update-server-info']);
	const expected = `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;
	const server = http.createServer((request, response) => {
		if (request.headers.authorization !== expected) {
			response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Git"' }).end();
			return;
		}
		const file = path.join(folder, path.normalize(new URL(request.url!, 'http://x').pathname.replace('/x.git', '')));
		if (fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
			response.end(fs.readFileSync(file));
		} else {
			response.writeHead(404).end();
		}
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	return {
		url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/x.git`,
		close: () => {
			server.close();
			server.closeAllConnections();
		},
	};
}
