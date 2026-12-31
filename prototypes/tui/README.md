# TUI prototypes

Three programs draw the same screen on the same text model, syntax highlighting and theme from VS Code 1.151.1. They differ only in how they draw and read keys. This is code for comparison, not the start of the application: it reads files directly and has no split into client and server.

- `own`: our own cell grid, no library
- `ink`: Ink 8 (React)
- `tk`: terminal-kit 3

OpenTUI was ruled out because it needs Node 26.4 or newer, while VS Code 1.151.1 uses Node 24.22.3.

## Running

```sh
make setup prototypes
make prototype V=own    # or ink, tk
make prototypes-bench
```

**`own` was chosen** (2026-12-29). The other variants stay only for comparison.

Keys: arrows, `Ctrl+↑/↓` or PageUp/PageDown for a page, typing, `Ctrl+B` side bar, `Ctrl+]` or `Ctrl+PageDown` next tab, `Ctrl+Q` quit. `Ctrl+↑/↓` and `Ctrl+]` work only in `own`. Changes are not saved.

## Results (2026-12-29, Mac arm64, 120×40, median)

| | own | ink | tk |
|---|---|---|---|
| Response to a key while typing | 2.1 ms | 9.9 ms | 2.9 ms |
| Scrolling by one line | 2.3 ms, 6.9 KB | 11.1 ms, 15 KB | 3.6 ms, 8.2 KB |
| Memory | 180 MB | 305 MB | 179 MB |
| Key split into two chunks | correct | correct | types the rest of the code into the file |
| 500 keys at once (the system splits them in the middle of a code) | correct | failed in 4 of 4 attempts | failed in 4 of 4 attempts |
| Composite emoji, terminal that does not join them | layout kept | screen shifted | text shifted within the line |
| Composite emoji in `tmux` | correct | correct | text shifted within the line |
| Single output file | yes | yes | no, needs `node_modules` |

No differences: identical screen at 80×24, 120×40 and 200×55, correct resizing, terminal restored after exit, SIGTERM and SIGHUP.

Over SSH (Debian 12 arm64, 25 ms latency, 2 Mbit/s) all of them respond similarly, in 34–59 ms: the network decides. When the connection drops, the program exits and the session in `tmux` stays.

## Limits of the measurement

- Response is measured until the emulator (`@xterm/headless`) has processed the change, not until it appears on the monitor.
- Not checked: Linux x64, Fedora, and real terminal applications other than the emulator and `tmux` 3.3a.
- The SSH test runs `bench-ssh.mjs` in an image from `ssh.Dockerfile`; it does not have a `Makefile` target yet.
- `tsc` reports no errors in the prototype code, but it does in VS Code files, because those need their own type configuration.
