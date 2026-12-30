---
paths:
  - "src/client/**"
  - "test/client/**"
---

# Terminal interface

## Terminal only
- Nothing opens a window, a browser or a system dialog. Show a URL as text to copy. A login that needs a browser must have a variant with a code or token.
- When an extension requires a webview, show a clear message instead of an empty panel.

## Consistency with VS Code
- Layout as in VS Code: activity bar, side bar, editor groups with tabs, panel, status bar, command palette and quick open.
- Command identifiers and names, default shortcuts, and the formats of `settings.json`, `keybindings.json` and themes come from VS Code. Do not invent your own equivalents.
- Before building a view, check in `lib/vscode` how the original works. Record deliberate deviations in `docs/differences.md` with the reason.

- Interface texts are in English, as in VS Code. Register commands and shortcuts in the VS Code registries (`src/client/workbench/commands.ts`).

## Terminal limits
- Assume work over SSH and in `tmux`. The interface works from 80×24 and reacts to resizing.
- Every feature is available from the keyboard; the mouse is an addition.
- The terminal does not pass on all shortcuts (for example `Ctrl+Shift+P`, `Ctrl+Tab`). Use the extended keyboard protocol when it is available, and always provide an alternative, for example `F1` for the palette.
- Every feature must be available on an Apple keyboard: without separate PageUp, PageDown, Home and End, and without `Cmd`, which the terminal does not pass on.
- Degrade colors: truecolor, 256, 16. Respect `NO_COLOR`. Icons have a substitute that needs no special font.
- Count text width in cells and graphemes, with support for wide characters, combining characters and emoji.
- After exit, an error or a signal, restore the terminal: raw mode, the alternate screen, the cursor and the mouse.

## Structure
- The client only presents and handles input. State and rules come from VS Code models or from the server.
- Draw only changed cells and visible lines. Typing must not wait for the server.
- Text from outside goes through the control character filter (`security.md`).
- Drawing is our own cell grid. Do not add a TUI library.
- After a character other than a simple single-cell one, set the cursor explicitly, because terminals count emoji width differently. Do not use `isEmojiImprecise` from VS Code to count width.
- A key code may arrive in several chunks. Hold an incomplete one, and when the time limit passes, first read the waiting data. The rest of a code must never end up in the document.
- Test the appearance on a virtual terminal (`@xterm/headless`), comparing the screen content, also for 80×24.
