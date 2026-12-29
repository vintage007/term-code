/** Limity i czasy w jednym miejscu. */

/** Większych plików nie otwieramy: treść, podziały linii i kolorowanie muszą zmieścić się w pamięci. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** Tyle czekamy na start serwera i na pierwsze połączenie. */
export const SERVER_START_TIMEOUT_MS = 15_000;

/** Tyle serwer czeka na dokończenie zapisów po odłączeniu klienta. */
export const SERVER_SHUTDOWN_TIMEOUT_MS = 5_000;

/** Tyle klient czeka na zachowanie niezapisanych zmian, gdy system kończy program. */
export const PRESERVE_TIMEOUT_MS = 2_000;

/** Większego tekstu nie wysyłamy do schowka terminala; w programie nadal można go wkleić. */
export const MAX_TERMINAL_CLIPBOARD_BYTES = 1024 * 1024;

export const MAX_LOG_FILES = 10;

/** Dowiązanie do gniazda musi zmieścić się w `sockaddr_un`; mniejszy limit ma macOS. */
export const MAX_SOCKET_PATH_BYTES = 103;
