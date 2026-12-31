# Logs

The program always keeps a log, so that after a problem you can check what happened. You do not have to turn anything on.

## Where the logs are

In `~/.term-code/logs`. Every start of the program creates two files, named after the local date and time of the start:

| File | What it contains |
|---|---|
| `2026-12-31_20-30-05-client.log` | what you did in the window: commands, opened and closed files, questions and your answers, messages, changed settings |
| `2026-12-31_20-30-05-server.log` | what happened on the disk: saving, moving and deleting files, Git, searching, terminals |

A program that runs past midnight, or whose log reaches 10 MB, continues in a new file.

The program deletes logs older than 7 days by itself when it creates a new file. If all of them together take more than 500 MB, it deletes the oldest ones sooner. It deletes only files with names like those above.

To keep the logs in another folder, set `TERM_CODE_LOG_DIR`:

```sh
TERM_CODE_LOG_DIR=/var/tmp/term-code-logs term-code ~/project
```

In the Docker image the logs are in the `/data` volume, in `/data/.term-code/logs`.

## What an entry looks like

```
2026-12-31T20:30:05.123+01:00 [info] command {"id":"workbench.action.files.save","file":"/home/anna/project/a.txt"}
2026-12-31T20:30:05.131+01:00 [info] command done {"id":"workbench.action.files.save","ms":8}
```

In order: the time, the level, the name of the event and its details as JSON. `ms` is the duration in milliseconds. A command that has `command` but neither `command done`, `command failed` nor `command cancelled` was still running when the log ended.

Errors and warnings from all the logs:

```sh
grep -hE '\[(warn|error)\]' ~/.term-code/logs/*.log
```

## How much is written

Choose the level when you start the program, for example `term-code --log debug ~/project`:

| Level | What is added |
|---|---|
| `off` | nothing is written |
| `error` | only errors |
| `warn` | also operations that failed |
| `info` | also what you did; this is the default |
| `debug` | also cursor movement, deleting characters, reading files and Git history |
| `trace` | also **everything you type**, mouse clicks, and every request to the server |

## Privacy

At every level except `trace`, the log contains no file content, typed text, searched text, commit messages, clipboard or setting values. It does contain the names and paths of files, the names of branches, and the text of messages that the program showed. Passwords in the addresses of Git servers are replaced with `***`.

**`trace` is only for tests and for tracking down a problem.** It saves everything you type, also in the terminal, so a password typed there for `sudo` would be in the file. The program says so when it starts. The one exception is the program's own password questions for Git and SSH: the answers are never written, not even at this level.

Only you can read the files. Before you send a log to someone, look through it, because the paths alone may say a lot.
