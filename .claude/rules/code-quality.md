# Code quality

The overriding criterion: code must be easy to maintain and extend. Between a clever and a readable solution, choose the readable one.

## Clean code
- Names express intent. A function does one thing at one level of abstraction; return early instead of nesting.
- A comment explains "why", not "what". Leave no dead or commented-out code.
- No magic numbers or strings: limits, timeouts and protocol identifiers are named constants in one place.
- Errors must not be ignored silently. A deliberate omission needs a comment with the reason.

## DRY
- Before writing a new function, look for an existing one in the repo and in `lib/vscode`. Use it instead of writing a second one.
- Every piece of knowledge (a rule, a constant, a data format) has a single source of truth.
- Do not merge code that only looks similar but changes for different reasons. Extract an abstraction when there is real repetition, usually the third time.

## Scaling and maintenance
- Modules have one responsibility and a small public API. Pass dependencies explicitly, without global state.
- Do not build ahead: no layers, options or interfaces without a current use.
- Queues, buffers, caches and the number of child processes must have an upper limit.
- Keep VS Code file formats (settings, shortcuts, themes) unchanged. Our own format on disk or in the protocol has a version number, and changing it requires a deliberate decision about backward compatibility.

## Scope of changes
- Change only what the task requires. Report problems you notice along the way instead of refactoring silently.
- A change in behavior includes tests and an update of `README.md` if it concerns flags, shortcuts, architecture or security.
