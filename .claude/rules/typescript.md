---
paths:
  - "src/**"
  - "test/**"
  - "**/*.ts"
  - "**/*.tsx"
  - "package.json"
  - "tsconfig*.json"
---

# TypeScript and architecture

## Architecture
- `src/cli` starts everything, `src/client` is the TUI, `src/server` is the server, `src/shared` is types and the protocol, `src/upstream` is adapters to VS Code.
- `src/client` and `src/server` do not import each other. Shared things are in `src/shared`, which depends on neither of them.
- The client does not reach for files, processes or Git in the workspace through `fs` or `child_process`. The server does that. Otherwise remote mode will not work.
- Keep differences between Linux and macOS in one module. Do not assume `/proc` or a case-sensitive file system. On macOS the path of a Unix socket is limited to 103 bytes.
- Pass dependencies through the constructor. Take service interfaces from VS Code if they exist.

## Code
- `strict`, ESM modules, no `any` and no `@ts-ignore`. Data from outside has the type `unknown` until it is validated.
- Release resources (listeners, processes, sockets, timers) through `IDisposable` and `DisposableStore` from VS Code.
- Long operations accept a `CancellationToken` and have a timeout. `AbortSignal` only where we meet someone else's API.
- Every `Promise` is awaited or has error handling. Add error context with `new Error("...", { cause })`.
- Do not block the event loop: no synchronous I/O outside startup, and heavy computation in a worker thread.

## Tests
- Table-driven tests, files in a temporary folder, no fixed delays for synchronization and no internet access.
- A bug fix starts with a test that reproduces the bug.
- Test the client on a fake server, and the server through the protocol. A few end-to-end tests check the full path.

## Before finishing a task
Run and bring to success: `make check` (formatting, types, lint, tests), `make build` and `make audit`. If a target does not exist yet, say what was not checked.
