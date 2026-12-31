# Settings

Names and values are the same as in VS Code. The program does not read the settings of an installed VS Code, but you can copy your own file from it: the program ignores entries it does not know.

## How to change a setting

1. Press `F1`, type `user settings` and press `Enter`. The `settings.json` file opens. `Ctrl+,` does the same, if your terminal passes that shortcut on.
2. Between the `{` and `}` braces, type a setting, for example:

   ```json
   {
     "editor.tabSize": 2,
     "files.autoSave": "afterDelay"
   }
   ```

   Separate entries with commas. Comments start with `//`.
3. Save the file: `Ctrl+S`. The change takes effect right away, also in open files.

To go back to the default value, delete the entry.

**If there is an error in the file**, the program tells you which setting it concerns and which values are allowed. The other settings keep working.

Without opening the file you can change:

| What | How |
|---|---|
| the color theme | `Ctrl+K Ctrl+T` or `F1` and "Color Theme"; the arrows preview a theme right away, `Enter` selects it, `Escape` restores the previous one |
| auto save | File menu, "Auto Save" |
| the key for adding a cursor with the mouse, column selection | Selection menu |
| the question before a Git sync, the question after dragging a file | the "Don't Show Again" or "Don't Ask Again" button in the question |

The program then adds the change to the file and leaves your comments in place.

## Settings for one language

```json
{
  "editor.tabSize": 4,
  "[yaml]": { "editor.tabSize": 2 },
  "[markdown]": { "editor.wordWrap": "off" }
}
```

Some languages have their own values from the start, as in VS Code: YAML indents by 2 spaces, Go and Makefile use tabs, and long lines wrap in Markdown.

## Project settings

The `.vscode/settings.json` file in the open folder applies only to that project and takes precedence over yours. `F1` and "Open Workspace Settings (JSON)" opens it, and creates it if it does not exist.

A project may come from a stranger, so its file has limits:

- **it cannot turn off confirmation questions**: `git.confirmSync` and `explorer.confirmDragAndDrop` work only in your file;
- a file pattern can have at most 3 asterisks in one part of the path, because with more the program could hang for a long time.

## List of settings

### Editing

All of them can be set separately for a language.

| Setting | Default | Effect |
|---|---|---|
| `editor.tabSize` | `4` | indentation width |
| `editor.insertSpaces` | `true` | `Tab` inserts spaces, or a tab character with `false` |
| `editor.detectIndentation` | `true` | indentation already used in the file takes precedence over the two settings above |
| `editor.wordWrap` | `"off"` | wrapping of long lines: `"on"` at the window width, `"wordWrapColumn"` at the given number of characters |
| `editor.wordWrapColumn` | `80` | the number of characters for `"wordWrapColumn"` |
| `editor.lineNumbers` | `"on"` | line numbers: `"off"`, `"relative"` (distance from the cursor) or `"interval"` (every tenth) |
| `editor.autoClosingBrackets`, `editor.autoClosingQuotes` | `"languageDefined"` | closing brackets and quotes are added automatically; `"never"` turns it off |
| `editor.autoSurround` | `"languageDefined"` | a bracket typed over selected text surrounds it; `"never"` turns it off |
| `editor.bracketPairColorization.enabled` | `true` | different colors for bracket pairs |
| `editor.comments.insertSpace` | `true` | a space after the comment marker |
| `editor.cursorSurroundingLines` | `0` | this many lines stay visible above and below the cursor |
| `editor.scrollBeyondLastLine` | `true` | scrolling past the last line |
| `editor.multiCursorModifier` | `"alt"` | the key that makes a click add a cursor; `"ctrlCmd"` is `Ctrl` |
| `editor.columnSelection` | `false` | column selection |

Other `editor.*` settings usually work if they concern editing itself, but we have not checked each one. Those that describe the look of a graphical window, such as the font or the minimap, change nothing: you choose the font in your terminal.

### Files

| Setting | Default | Effect |
|---|---|---|
| `files.autoSave` | `"off"` | auto save: `"afterDelay"` after a moment without typing, `"onFocusChange"` after leaving the file, `"onWindowChange"` after switching to another window |
| `files.autoSaveDelay` | `1000` | that moment, in milliseconds |
| `files.trimTrailingWhitespace` | `false` | saving removes spaces from the ends of lines |
| `files.insertFinalNewline` | `false` | saving adds a missing newline at the end of the last line |
| `files.trimFinalNewlines` | `false` | saving removes empty lines from the end of the file |
| `files.eol` | `"auto"` | line ending in new files: `"\n"` or `"\r\n"` |
| `files.exclude` | `.git` and similar | files that neither the Explorer nor search shows |
| `files.associations` | none | the language for a file name, for example `{ "*.conf": "ini" }` |

About auto save:

- **An untitled file** is not saved automatically, because the program does not know where to put it.
- **If someone changed the file on disk**, the program overwrites nothing and tells you. Save the file with `Ctrl+S` to choose a version.
- **When you quit the program**, such files are saved without asking.
- `"onFocusChange"` and `"onWindowChange"` detect switching to another window only in terminals that report it, such as iTerm2. In tmux, add to `~/.tmux.conf`: `set -g focus-events on`.

### File patterns

`files.exclude` and `search.exclude` add to the default list:

```json
{
  "files.exclude": {
    "**/*.log": true,
    "**/build": true,
    "**/*.js": { "when": "$(basename).ts" },
    "!build/report.txt": true,
    "**/.git": false
  }
}
```

`**/` means "in any folder". In order: hide `.log` files, hide `build` folders, hide a `.js` file when there is a `.ts` with the same name next to it, but show `build/report.txt`, and do not hide `.git`.

### Search

| Setting | Default | Effect |
|---|---|---|
| `search.exclude` | `node_modules` and similar | what else is skipped by project search and the file list (`Ctrl+P`) |
| `search.useIgnoreFiles` | `true` | skip files listed in `.gitignore` |
| `search.useGlobalIgnoreFiles`, `search.useParentIgnoreFiles` | `false` | also respect the `.gitignore` of the whole account and of parent folders |
| `search.followSymlinks` | `true` | also search behind symbolic links |
| `search.smartCase` | `false` | a capital letter in the search text turns on case matching |

### Appearance, terminal and questions

| Setting | Default | Effect |
|---|---|---|
| `workbench.colorTheme` | `"Dark 2026"` | color theme; the easiest way is to pick it from the list (`Ctrl+K Ctrl+T`) |
| `terminal.integrated.scrollback` | `1000` | how many scrolled-off lines the terminal remembers, at most 50000 |
| `git.confirmSync` | `true` | a question before pulling and pushing commits in one step; only in your file |
| `explorer.confirmDragAndDrop` | `true` | a question after dragging a file; only in your file |

Themes: `Dark 2026`, `Dark Modern`, `Dark+`, `Visual Studio Dark`, `Light 2026`, `Light Modern`, `Light+`, `Visual Studio Light`, `Default High Contrast`, `Default High Contrast Light`.

## Where the files are

| File | Applies to |
|---|---|
| `~/.term-code/User/settings.json` | all projects; only you can read it |
| `.vscode/settings.json` in the project folder | that project |

Keyboard shortcuts are in a separate file: [Custom shortcuts](keymap.md#custom-shortcuts).
