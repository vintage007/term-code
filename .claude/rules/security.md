# Security

Security takes precedence over convenience and speed. The program runs on bastions, so taking it over opens the way to other systems. Reference points: OWASP ASVS, OWASP Top 10, CWE Top 25.

## Design
- For every change that touches the protocol, files, processes, the terminal, extensions or permissions, establish: what is untrusted, what an attacker can do and what stops them.
- Deny by default. A failed check of a token, signature or permission aborts the operation.
- Do not weaken security to make code or a test work. If a requirement demands it, say so plainly and ask.
- Do not create your own cryptographic algorithms or protocols.

## Client and server
- In local mode the server listens only on a Unix socket, in a `0700` folder owned by the user. No TCP ports.
- The connection token is always required. Pass it in a `0600` file, not as an argument, because arguments are visible in `ps`. `--without-connection-token` is forbidden.
- The server runs with the user's permissions, without root and without setuid. It exits when the client disconnects, unless the user chooses otherwise.
- Protocol messages are untrusted on both sides: check size and format before use.

## Terminal
- File content, names, command output, data from Git and texts from extensions may contain control sequences. Before displaying them outside the terminal panel, turn them into visible characters.
- The terminal panel interprets sequences in its own emulator. Do not pass them straight through to the user's terminal.
- Clipboard through OSC 52 for writing only, and only at the user's command.

## Files, processes and network
- The log is off by default; only `--log` turns it on. Do not log file content, keyboard input, tokens or environment variables. The one exception is keyboard input at the `trace` level, which the user turns on with `--log trace` for a test; even there, not the answers to the program's own password questions. A new field in a log entry has to be allowed explicitly (`src/server/loggedChannel.ts`).
- Program data is in its own folder: files `0600`, folders `0700`. This also applies to copies of unsaved files. Do not read or change the data of an installed VS Code.
- Saving must not corrupt the file when interrupted, and it keeps the owner and permissions. Take symbolic links into account.
- Start processes with an array of arguments, without gluing shell commands together.
- No telemetry. Outgoing connections only to the configured extension gallery or at the user's command. The program works fully without internet.

## Extensions and workspace
- An extension is someone else's code with the user's permissions. Installing one requires the user's decision; show the publisher and the source.
- The gallery only over HTTPS. Check the checksum or signature if the source provides one.
- Keep the Workspace Trust mechanism: in an untrusted folder do not run tasks, debugging or extensions that do not support it.

## Security tests
A change in an area from the "Design" section includes tests of the denial paths:
- a connection without a token, with a wrong token and from a different version of the program;
- messages that are truncated, empty and larger than the limit;
- control sequences in a file name, content, a Git branch and an extension message;
- paths with `..`, symbolic links and files without read or write permission;
- an untrusted folder trying to run code.

A vulnerability that is found gets a regression test.

## Static analysis and vulnerabilities
- After every change to code or dependencies: `make lint` and `make audit`. In CI, additionally a secret scan of the whole Git history and a scan of the container image.
- A change adds no new warnings. Report existing ones, do not fix them silently.
- Silence a false alarm at that one spot, with the reason in a comment. Do not turn rules off globally.
- Remove a vulnerability that has a fix right away. If it is in VS Code code, check a newer release. If there is no fix, describe the risk and a workaround.
- If a tool is missing or does not work, say that the check was skipped.
