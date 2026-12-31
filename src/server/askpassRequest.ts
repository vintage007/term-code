/** The contract between the server and the program that asks for passwords on behalf of Git. Both come from the same build. */

/** Environment variables of a Git command. `askpass.sh` reads the first two. */
export const ASKPASS_VARIABLES = {
	node: 'TERM_CODE_ASKPASS_NODE',
	main: 'TERM_CODE_ASKPASS_MAIN',
	socket: 'TERM_CODE_ASKPASS_SOCKET',
	token: 'TERM_CODE_ASKPASS_TOKEN',
} as const;

/** One line of JSON. The answer is one line of text, and a refusal is closing the connection without it. */
export interface AskpassRequest {
	/** Valid only during one Git command. */
	readonly token: string;
	readonly prompt: string;
}
