/** Limits and times in one place. */

/** We do not open larger files: the content, line breaks and highlighting must fit in memory. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** How long we wait for the server to start and for the first connection. */
export const SERVER_START_TIMEOUT_MS = 15_000;

/** How long the server waits for saves to finish after the client disconnects. */
export const SERVER_SHUTDOWN_TIMEOUT_MS = 5_000;

/** How long the client waits for unsaved changes to be kept when the system ends the program. */
export const PRESERVE_TIMEOUT_MS = 2_000;

/** We do not send larger text to the terminal's clipboard; it can still be pasted in the program. */
export const MAX_TERMINAL_CLIPBOARD_BYTES = 1024 * 1024;

/** Logs older than a week are deleted when a new file is created. */
export const LOG_RETENTION_MS = 7 * 24 * 60 * 60_000;

/** A larger log continues in the next file. */
export const MAX_LOG_FILE_BYTES = 10 * 1024 * 1024;

/** Above this size the oldest logs are deleted sooner than after a week. An ordinary day takes well under a megabyte. */
export const MAX_LOG_FOLDER_BYTES = 500 * 1024 * 1024;

/** The rest of a longer entry, e.g. of pasted text, is only counted. */
export const MAX_LOG_ENTRY_LENGTH = 10_000;

/** How many files quick open searches. The list is in the server's memory, and the folder may even be `/`. */
export const MAX_LISTED_FILES = 300_000;

/** After this time quick open uses the files found so far. */
export const FILE_LISTING_TIMEOUT_MS = 30_000;

/** A second list allows using the previous one while the new one is loading. */
export const MAX_FILE_LISTS = 2;

/** How many best results quick open shows, as in VS Code. */
export const MAX_FILE_RESULTS = 512;

export const MAX_FILE_PATTERN_LENGTH = 4096;

/** How many matches project search covers, as in VS Code. */
export const MAX_TEXT_MATCHES = 20_000;

/** After this time project search ends with what it has found. The folder may even be `/`. */
export const TEXT_SEARCH_TIMEOUT_MS = 5 * 60_000;

/** Linux does not accept a program argument longer than 128 KB, and a UTF-8 character takes up to 4 bytes. */
export const MAX_TEXT_PATTERN_LENGTH = 30_000;

/** How many include or exclude patterns one query may have. */
export const MAX_SEARCH_GLOBS = 1_000;

/** How many patterns one setting may have in one file. Four such sets fit in one query. */
export const MAX_SETTING_GLOBS = 200;

/** More asterisks in one part of a pattern from project settings could stop the program for a long time. */
export const MAX_SETTING_GLOB_WILDCARDS = 3;

/** We do not read a larger settings or shortcuts file; a project file may have been prepared by a stranger. */
export const MAX_SETTINGS_FILE_BYTES = 1024 * 1024;

/** A longer line preview would only take up memory. VS Code sends the same amount when a replacement uses expression groups. */
export const MAX_PREVIEW_CHARS = 10_000;

/** How many terminals one client may open at once. */
export const MAX_TERMINALS = 20;

/** The client splits a longer paste into parts. */
export const MAX_TERMINAL_INPUT_LENGTH = 64 * 1024;

export const MAX_TERMINAL_SIDE = 1_000;

/** How many changed files the Git list covers, like the default `git.statusLimit` in VS Code. */
export const MAX_GIT_CHANGES = 10_000;

/** How many paths one command may have: a renamed file has two. */
export const MAX_GIT_PATHS = 2 * MAX_GIT_CHANGES;

export const MAX_PATH_LENGTH = 4096;

export const MAX_COMMIT_MESSAGE_LENGTH = 100_000;

/** How many branches and tags the selection list covers. The order starts from the most recently changed, so the oldest are missing. */
export const MAX_GIT_REFS = 10_000;

export const MAX_GIT_REF_LENGTH = 1_000;

/** How many commits the history shows at the start, as in VS Code. */
export const GIT_HISTORY_PAGE = 50;

/** The history does not reach any further. After every load the lanes of the graph must be computed from the start. */
export const MAX_GIT_COMMITS = 5_000;

/** A longer message in the history would only take up memory. */
export const MAX_HISTORY_MESSAGE_LENGTH = 10_000;

/** We reject a longer question from Git or SSH. */
export const MAX_GIT_PROMPT_LENGTH = 10_000;

/** An access token may be long, but not that long. */
export const MAX_GIT_ANSWER_LENGTH = 10_000;

/** The program that asks on behalf of Git sends the question right away. We wait for nothing else. */
export const GIT_PROMPT_TIMEOUT_MS = 5_000;

/** After this time we interrupt a read from the repository, e.g. on a hung network disk. */
export const GIT_READ_TIMEOUT_MS = 60_000;

/** A commit may run tests set up in the repository, so we wait longer for changes. */
export const GIT_WRITE_TIMEOUT_MS = 30 * 60_000;

/** The link to the socket must fit in `sockaddr_un`; macOS has the smaller limit. */
export const MAX_SOCKET_PATH_BYTES = 103;
