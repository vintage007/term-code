/** Umowa między serwerem a programem, który pyta o hasła w imieniu Gita. Oba pochodzą z tego samego buildu. */

/** Zmienne środowiskowe polecenia Gita. Dwie pierwsze czyta `askpass.sh`. */
export const ASKPASS_VARIABLES = {
	node: 'TERM_CODE_ASKPASS_NODE',
	main: 'TERM_CODE_ASKPASS_MAIN',
	socket: 'TERM_CODE_ASKPASS_SOCKET',
	token: 'TERM_CODE_ASKPASS_TOKEN',
} as const;

/** Jeden wiersz JSON. Odpowiedź to jeden wiersz tekstu, a odmowa to zamknięcie połączenia bez niego. */
export interface AskpassRequest {
	/** Ważny tylko w czasie jednego polecenia Gita. */
	readonly token: string;
	readonly prompt: string;
}
