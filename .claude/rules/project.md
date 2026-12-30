# The term-code project

A code editor that runs entirely in the terminal and looks and works as much like VS Code as possible. It is built on the code of Code - OSS (`microsoft/vscode`, MIT license). Main use: bastion hosts without a GUI and without a browser. Author and copyright holder: Robert Wasilewski.

## Decisions
- **Client and server.** The client is a TUI. The server handles files, the terminal, search, Git and extensions; it is based on the VS Code server (`src/vs/server/node`), without the web client.
- **The VS Code code** is a submodule pinned to a release tag, with small patches. We do not fork the whole repo. Details: `upstream.md`.
- **Programming language:** TypeScript on Node, because only this way can VS Code modules be used without rewriting them.
- **Drawing:** our own cell grid, without a TUI library. In the prototypes, Ink and terminal-kit lost keys in long bursts and broke the layout with composite emoji.
- **Extensions (stage 2):** Open VSX and `.vsix` files. The gallery can be turned off in the configuration. Webviews are not supported.
- **Distribution:** a standalone package and a Docker container (`devops.md`).
- **Hosting:** a public repository on GitHub (`vintage007/term-code`), pull requests (PRs). The repo on GitLab is an archive from before the move.
- **Language of the repository: English.** Documentation, commits, PRs, branch names, code comments, test names and script messages are in English. Test data may contain Polish text, because it also checks characters outside ASCII. The exception is `session.md`: it is in Polish and stays outside Git. The author speaks Polish, so answer them in Polish.

## Platforms
- Linux x64 and arm64: systems based on Debian and Fedora, glibc 2.28 or newer. This is the minimum for the VS Code server and Node 24.
- macOS arm64 (Apple Silicon, from the M1), from version 13.5, like Node 24.
- Out of scope: Windows, macOS on Intel processors, Alpine and other systems with musl.

## Stages
Build only the current stage, but do not close the way to the next ones.

1. **First version, local only:** an editor with tabs, a file tree, a command palette, search, a terminal and Git. One command starts the client and the server on the same machine, connected by a Unix socket.
2. **Extensions and a debugger.**
3. **Remote mode:** the client connects over SSH to a server on another host. It will be part of the final version, and local mode stays. That is why, from the start, the client talks to the server only through the protocol.

## First version without an extension host
In VS Code some features are built-in extensions, so in stage 1:
- **Git:** use the command layer from `extensions/git/src/git.ts`, with a small replacement for the `vscode` module. The other files of that extension depend heavily on the extension API; we write the view and the commands ourselves.
- **Syntax highlighting and themes:** the TextMate grammars and themes of the built-in extensions are data. Load them without running extension code.
- **Language suggestions, diagnostics and formatting** wait for stage 2. Do not build a separate mechanism for them.

## Do not guess
If you do not know something, check it in the code or the documentation. If it cannot be checked, or it is the user's decision, ask. Mark assumptions as assumptions.
