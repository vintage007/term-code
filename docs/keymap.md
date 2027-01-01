# Keyboard shortcuts

The VS Code shortcuts for Linux apply, also on a Mac, because the terminal does not pass on `Cmd`. Deviations and their reasons are described in [differences.md](differences.md).

- **An asterisk \*** marks a shortcut that works only in a terminal with extended keys, such as iTerm2, kitty, Ghostty, WezTerm or foot. Terminal.app does not have them, and in `tmux` you have to [enable this support](differences.md#when-ctrlshift-works).
- You can also find every named command in the palette (`F1`). The palette shows its shortcut.
- You can change every shortcut and add another one to a command: [Custom shortcuts](#custom-shortcuts). The tables below describe the default shortcuts.

## Apple keyboard

| Key in the tables | On an Apple keyboard |
|---|---|
| `F1`, `F2`, `F3`, `F4`, `F6`, `F7`, `F10` | `Fn` with the same key, for example `Fn+F10` |
| `Home`, `End` | `Fn+←`, `Fn+→` |
| `PageUp`, `PageDown` | `Fn+↑`, `Fn+↓` or `Ctrl+Shift+[`\*, `Ctrl+Shift+]`\* |
| `Delete` | `Fn+Backspace` |
| `Alt` | `Option` |

- **`Option` types characters**, for example `Option+C` gives "ć" on a Polish layout. To make shortcuts with `Alt` work, set in iTerm2: Settings → Profiles → Keys → Left Option key → `Esc+`. You can then type special characters with the right `Option`.
- **`Ctrl` with arrows** is captured by macOS by default (Mission Control). To turn this off, go to System Settings → Keyboard → Keyboard Shortcuts → Mission Control.

## Mouse

It works in every terminal that passes it on, also over SSH and in `tmux`.

| Place | Action |
|---|---|
| Explorer | a click opens a file or expands a folder, a double click goes to the editor; an empty area selects the whole folder; dragging [moves](#how-to-move-a-file-folder-or-tab) |
| Editor | a click places the cursor, a double click selects a word, a triple click a line, a quadruple click everything; dragging selects, and scrolls past the edge |
| Line number | selects the line, dragging selects several |
| `Shift` and `Alt` with a click in the editor | extend the selection, [add a cursor](#multiple-cursors); if the terminal passes them on |
| Tab | a click shows it, `×` or the middle button closes it; dragging changes its place on the bar |
| Icons on the left | show a view; the icon of the visible view hides the side bar, and when it is hidden, it is enough to [point at](#more-room-for-the-comparison) the icon |
| Git list of changes | a click shows the changes in a file, a double click goes to them; `+` stages, `-` unstages, `↶` discards the changes |
| Git commit history | a click expands a commit, and on a file shows its changes; `…` in the selected line opens the [commit menu](#what-you-can-do-with-a-commit) |
| Branch and `↻` on the status bar | a click [switches the branch](#branches), [pulls and pushes commits](#pull-and-push) |
| Lists, fields, buttons, menus on the bar, questions | a click selects; in a selection list and a menu a click outside closes it, and a click on the name of another menu opens that one right away |
| Project search results | a click shows the match, a double click goes to it |
| List of shortcuts | a double click changes the shortcut |
| Terminal | dragging selects, a double click selects a word, a triple click a line; `Ctrl+C` copies |
| Notification | a click closes it |
| Wheel | scrolls what is under the pointer; with `Shift`, the editor sideways |
| Right button | the [menu](#right-click-menu) of what was clicked; in iTerm2 it has to be enabled once |

- **A program in the terminal that handles the mouse itself** (such as `vim` with `mouse=a`, `htop`, `mc`) receives clicks and the wheel instead of selecting. `Shift` lets you select anyway.

### Right-click menu

Click the right button, or use two fingers on a trackpad. Choose an item with a click or with the arrows and `Enter`. `Escape` or a click outside closes the menu.

**By default iTerm2 opens its own menu here.** To let the right button reach the program, do this once:

1. Open Settings (`Cmd+,`) → Pointer → General.
2. Check "Right click reported to apps, does not open menu".

The option only affects programs that handle the mouse, so in an ordinary shell the iTerm2 menu stays. Without it, `Ctrl` with the right button works.

| Place | What is in the menu |
|---|---|
| File or folder in the Explorer | create a file or folder, open a terminal in that folder, search in it, show the [file history](#history-of-a-single-file), cut, copy, paste, copy the path, rename, delete |
| Tab | close it, the others, those to the right, the saved ones or all; save; copy the path; show the file in the Explorer |
| Editor | select all occurrences of a word ("Change All Occurrences"), cut, copy, paste, Command Palette |
| Text field | undo, redo, cut, copy, paste, select all |
| Change on the Git list | show the changes, open the file, stage or unstage, discard the changes |
| Commit in the history | [everything you can do with a commit](#what-you-can-do-with-a-commit) |
| Project search result | replace, remove from the list, copy this line, the path or all results; show the file in the Explorer |
| Terminal | copy, paste, select all, clear, kill; on its tab "Kill Terminal", and next to the tabs "New Terminal" |
| List of shortcuts | everything you can do with a shortcut |
| Bar next to the tabs, window without tabs | new file, open file |

- **The tab menu concerns the clicked tab**, even when another one is visible.
- **When closing several tabs**, the program asks about unsaved files one by one. `Cancel` stops and leaves the remaining tabs.
- You can also run every item with the shortcut shown next to it, or from the palette (`F1`).

### How to select and copy text

1. Put the pointer at the start of the text.
2. Press the left mouse button or the trackpad and **do not release it**.
3. Move the pointer to the end of the text. The selection grows with it.
4. Release the button and press `Ctrl+C`.

This is how you select in the editor, in text fields and in the terminal at the bottom of the window. `Cmd+C` does not work here, because the terminal does not pass the `Cmd` key on to the program.

**Text that the program does not select**, such as file names in the Explorer or the status bar, can be selected by the terminal itself:

| Terminal | How to select |
|---|---|
| iTerm2 | hold `Option` the whole time you are selecting, then press `Cmd+C` |
| Terminal.app | turn off View → Allow Mouse Reporting, select, press `Cmd+C` and turn the option back on |
| many terminals on Linux | hold `Shift` the whole time you are selecting, then use that terminal's copy shortcut |

**If you cannot paste the text in another application after `Ctrl+C`**, the terminal does not let the program access the clipboard (OSC 52). Pasting inside the program still works.

- iTerm2: allow clipboard access in the settings. Until then, copy with `Option` and `Cmd+C`, as above.
- `tmux`: add the line `set -g set-clipboard on` to `~/.tmux.conf`.

### How to copy a file or folder

1. In the Explorer, select a file or folder and press `Ctrl+C`.
2. Go to the target folder and press `Ctrl+V`.

- **A copy next to the original:** press `Ctrl+C` and right after that `Ctrl+V`. This creates, for example, `plan copy.md`, and the next one is `plan copy 2.md`. Copying never replaces anything.
- You can paste many times, also after opening another folder with `Ctrl+O`.
- What gets copied is what is on disk. Save unsaved changes (`●` on the tab) with `Ctrl+S` first.
- With the mouse: the [right button](#right-click-menu) and "Copy", then "Paste" on the target folder.

### How to move a file, folder or tab

**A file or folder with the mouse**, in the Explorer:

1. Press the left button on the file and **do not release it**.
2. Move the pointer to the target folder. It lights up, and the status bar at the bottom says what will happen, for example `Move 'plan.md' into 'docs'`.
3. Release the button and confirm with `Enter`.

- A collapsed folder expands when you hold the pointer over it for half a second. At the top and bottom edges the list scrolls by itself.
- To move something to the root folder, drop it on the folder's name or on the empty area below the list.
- `Escape` before releasing the button cancels.

**The same with the keyboard:** select the file, press `Ctrl+X`, go to the target folder and press `Ctrl+V`. A cut file is dimmed, and nothing changes on disk until you paste it. `Escape` cancels. To select the root folder, press `↑` on the first item.

**If the target folder already has that name**, the program asks. `Replace` permanently deletes what was there. For two folders, `Merge` combines their contents and replaces only files with the same names.

Open files stay on their tabs together with unsaved changes. A move cannot be undone with `Ctrl+Z`; move the file back instead.

**A tab:** drag it to the place of another tab; `┃` shows where it will go. With the keyboard, `Ctrl+K Shift+←` and `Ctrl+K Shift+→` move the active tab by one place.

## Custom shortcuts

`Ctrl+K Ctrl+S` or `F1` and "Open Keyboard Shortcuts" opens the list of all commands and shortcuts. A change takes effect right away.

1. Type the name of a command, for example `delete line`, and go to the list: `Enter` or `↓`.
2. Choose a line and press:
   - `Enter` to **change** the shortcut or assign the first one,
   - `Ctrl+K Ctrl+A` to **add another** and keep the existing ones.
3. Press the new shortcut, in at most two parts, for example `Ctrl+K` and `U`. The window shows the commands that already have it. `Enter` saves, `Escape` clears, and pressed a second time cancels.

| Shortcut | Action |
|---|---|
| `Ctrl+K Ctrl+S` | open the list of shortcuts |
| `Space` or the right mouse button on the list | all actions, also those without a shortcut, such as "Reset Keybinding" (restore the defaults) and "Show Same Keybindings" (what else has this shortcut) |
| `Enter` on the list | change the shortcut |
| `Ctrl+K Ctrl+A` | add another shortcut to the same command |
| `Delete`, `Backspace` | remove the shortcut |
| `Ctrl+K Ctrl+E` | change the "when" condition, which is where the shortcut works |
| `Ctrl+C` | copy the entry in the `keybindings.json` format |
| `Ctrl+F`, `↑` from the first line | go back to the search field |
| `Alt+K` in the field or the `Record` button | search by a pressed shortcut instead of by name; `Escape` ends it |
| `Alt+P` or the `Sort` button | sort by precedence |

In the search field, `@source:user` shows only your shortcuts, and `"ctrl+d"` in quotes shows exactly that shortcut.

- **File:** the shortcuts are in `~/.term-code/User/keybindings.json`, in the VS Code format. `F1` and "Open Keyboard Shortcuts (JSON)" opens it. You can copy your own file from VS Code here; shortcuts with `cmd` usually will not work, because the terminal does not pass that key on.
- **The recording window shows what the terminal sent.** If you see `ctrl+l` after `Ctrl+Shift+L`, your terminal does not tell them apart. Choose another shortcut or see [when `Ctrl+Shift` works](differences.md#when-ctrlshift-works).
- **In the terminal**, a single-part shortcut works only for commands from the VS Code list, such as the palette; the shell gets the other keys. A two-part shortcut always works.
- **`Enter` and `Escape` alone** cannot be recorded, because they control the window; type them in the file as `enter` and `escape`. `Tab` in the search windows is fixed.

## Settings and theme

| Shortcut | Action |
|---|---|
| `Ctrl+,`\* | open the settings file; `F1` and "Open User Settings (JSON)" always works |
| `Ctrl+K Ctrl+T` | choose a color theme; the arrows show it right away, `Enter` selects it, `Escape` cancels |

`F1` and "Open Workspace Settings (JSON)" opens the project settings. All settings and examples: [Settings](settings.md).

## File menu

`F10` or `Alt+F` opens the menu with actions on files and folders, together with their shortcuts. From the terminal, open it with `F1` and "Focus Application Menu", because there the shell gets `F10` and `Alt+F`.

| Key in the menu | Action |
|---|---|
| `↑`, `↓`, `Enter` | choose and run |
| the underlined letter, such as `N`, `O`, `S` | run right away; `F` moves between "Open Folder" and "Close Folder", and `Enter` runs the item |
| `←`, `→` | go to the next menu: [Edit](#edit-menu), [Selection](#selection-menu) |
| `Escape`, `F10` | close |

These shortcuts also work without opening the menu:

| Shortcut | Action |
|---|---|
| `Ctrl+O` | open: the chosen folder or repository replaces the current one, and a file opens on a tab |
| `Ctrl+K Ctrl+O` | open a folder; the list contains only folders, and a missing one can be created |
| `Ctrl+N` | new untitled file; you give it a name when saving |
| `Ctrl+K N` | new file in the selected folder or next to the open file |
| `Ctrl+K Shift+N` | new folder in the same place |
| `Ctrl+S`, `Ctrl+K S` | save, save all; "Auto Save" in the menu turns on [auto save](settings.md#files) |
| `Ctrl+Shift+S`\* | save under another name; without extended keys: `F10`, `A` |
| `F2` in the Explorer | rename; a path such as `docs/a.md` moves the file |
| `Ctrl+C`, `Ctrl+V` in the Explorer | [copy](#how-to-copy-a-file-or-folder) to the selected folder; in the menu they are under "Edit" |
| `Ctrl+X`, `Ctrl+V` in the Explorer | cut and [move](#how-to-move-a-file-folder-or-tab) to the selected folder |
| `Delete`, `Backspace` in the Explorer | delete permanently, after confirmation |
| `Ctrl+W` | close the tab |
| `Ctrl+K F` | close the folder |
| `Ctrl+Q` | quit |

- **The name of a new file** can contain folders: `docs/plan.md` also creates `docs`. A slash at the end, as in `docs/`, creates just the folder. `Enter` confirms, `Escape` cancels.
- **A new file in the root folder:** in the Explorer, press `↑` on the first item. The folder name becomes selected and the new file is created in it.
- **"Rename" and "Delete Permanently" from the menu** apply to the item selected in the Explorer, and when you are typing in a file, to that file.

### Edit menu

It is next to "File". A click, `Alt+E` or `F10` and `→` opens it. The keys in the menu are the same as in "File".

| Item | Shortcut | Action |
|---|---|---|
| Undo, Redo | `Ctrl+Z`, `Ctrl+Y` | undo, redo |
| Cut, Copy, Paste | `Ctrl+X`, `Ctrl+C`, `Ctrl+V` | cut, copy, paste |
| Find, Replace | `Ctrl+F`, `Ctrl+H` | [find, replace in a file](#find-and-replace-in-a-file) |
| Find in Files, Replace in Files | `Ctrl+Shift+F`\*, `Ctrl+Shift+H`\* | [find, replace in the project](#find-and-replace-in-the-project) |
| Toggle Line Comment | `Ctrl+/` | turn a line into a comment and back |
| Toggle Block Comment | `Ctrl+Shift+A`\* | the same for the selected text |

- **"Cut", "Copy" and "Paste" apply to where you are:** text in the editor, files in the Explorer, the selection in the terminal. An item is grayed out when it cannot be used there, for example "Cut" in the terminal.
- **The menu also works without extended keys**, so from here you can run the commands marked with an asterisk.

### Selection menu

It is next to "Edit". A click, `Alt+S` or `F10` and `→` twice opens it.

| Item | Shortcut | Action |
|---|---|---|
| Select All | `Ctrl+A` | select everything; in the terminal from the menu, because there the shell gets `Ctrl+A` |
| Expand Selection, Shrink Selection | `Shift+Alt+→`, `Shift+Alt+←` | expand the selection: a word, the content of the brackets, the brackets, the line and so on; shrink it back |
| Copy Line Up, Copy Line Down | `Ctrl+Shift+Alt+↑`, `Ctrl+Shift+Alt+↓` | duplicate the line; the cursor is then in the upper or the lower one |
| Move Line Up, Move Line Down | `Alt+↑`, `Alt+↓` | move the line |
| Duplicate Selection | none | duplicate the selected text, or the whole line without a selection |
| Add Cursor Above, Add Cursor Below | `Shift+Alt+↑`, `Shift+Alt+↓` | add a cursor one line above, below |
| Add Cursors to Line Ends | `Shift+Alt+I` | put a cursor at the end of every selected line |
| Add Next Occurrence | `Ctrl+K D` | also select the next identical word |
| Add Previous Occurrence | none | also select the previous identical word |
| Select All Occurrences | `Ctrl+Shift+L`\* | select all identical words |
| Switch to Ctrl+Click for Multi-Cursor | none | add a cursor by clicking with `Ctrl` instead of `Alt`; the item then switches back to `Alt` |
| Column Selection Mode | none | select a rectangle instead of whole lines; `✓` means the mode is on |

- **Commands on lines and cursors apply to the open file**, also when you are typing in the search field.
- **The last two items** apply to all tabs until you quit the program.

### Multiple cursors

You then type in several places at once. The status bar shows how many, for example `3 selections`, and `Escape` leaves a single cursor.

**Changing a word in several places:**

1. Put the cursor on the word.
2. Press `Ctrl+K`, release, and press `D` alone: this selects the word. Each further `Ctrl+K D` adds the next occurrence. "Select All Occurrences" selects all of them at once.
3. Start typing. The new text appears everywhere.

To skip the most recently selected occurrence and go to the next one, press `Ctrl+K Ctrl+D`, that is, do not release `Ctrl`.

**A column of text:** turn on "Column Selection Mode", drag with the mouse or use `Shift` with the arrows, and start typing. When you are done, turn the mode off with the same item.

**By clicking:** hold `Alt` and click further places. In iTerm2 the terminal itself keeps `Option` with a click. Instead:

1. In iTerm2 open Settings (`Cmd+,`) → Pointer → General and check "^-Click reported to apps, does not open menu".
2. In the program choose "Switch to Ctrl+Click for Multi-Cursor" and click with `Ctrl`.

### File and folder picker

The field contains a path, with the contents of the folder below it.

| Key | Action |
|---|---|
| typing | changes the path and suggests a matching name; `~` leads to the home folder |
| `↓`, `↑` | choose an item; `..` is the parent folder |
| `Enter` on a folder from the list | go into it |
| `Enter` when nothing is selected | open or save what is in the field |
| `Escape` | cancel |

To open another repository, press `Ctrl+O` and type the start of its name: the list begins with the folders next to the open one. The first `Enter` goes into the folder, and the second opens it. To open a file, choose it from the list instead of pressing `Enter` a second time.

## Explorer and editor

| Shortcut | Action |
|---|---|
| `F6`, `Shift+F6` | go to the next, previous visible part: editor, terminal, side bar |
| `Ctrl+Shift+E`\* | go to the Explorer and back; also shows a hidden side bar |
| `Ctrl+0`\*, `Ctrl+1`\* | go to the side bar, to the editor |
| `Ctrl+Shift+F`\* | show project search |
| `Ctrl+K G`, `Ctrl+Shift+G`\* | show [Git](#git) |
| `Ctrl+K H` | show the [commit history](#commit-history) |
| `Ctrl+B` | show or hide the side bar |
| `Ctrl+J` | open the terminal or go to it; from the terminal: hide it |

In the Explorer:

| Shortcut | Action |
|---|---|
| `↑`, `↓`, `Home`, `End`, `PageUp`, `PageDown` | move through the list |
| `Enter` | open a file and go to it; collapse or expand a folder |
| `Space` | the same, but stay on the list |
| `→`, `←` | expand a folder, collapse it or go to its parent |
| `Ctrl+K N`, `Ctrl+K Shift+N` | new file, new folder |
| `F2` | rename or move |
| `Ctrl+C`, `Ctrl+V` | copy to the selected folder; in the same folder this creates `name copy` |
| `Ctrl+X`, `Ctrl+V` | cut, move to the selected folder; `Escape` cancels the cut |
| `Delete`, `Backspace` | delete permanently, after confirmation |
| `Shift+Alt+F` | search in the selected folder |
| `Ctrl+Alt+C`, `Ctrl+Shift+Alt+C`\* | copy the full path, the path relative to the open folder |

From the palette (`F1`): "Open in Integrated Terminal" opens a terminal in the selected folder, and "Reveal Active File in Explorer View" selects the open file on the list.

## Git

`Ctrl+K G`, that is, `Ctrl+K`, release and `G` alone, or the `⎇` icon on the left opens the "Source Control" view. It works in a folder with a repository and in its subfolders.

**The first time, the program asks whether you trust the authors of the repository.** Settings stored in a repository can tell Git to run programs on this computer, so without your approval the program does not run Git at all. You can usually trust your own or your company's repository: press `Enter`. The program remembers the approval.

### How to make a commit

1. Open the view: `Ctrl+K G`. The "Changes" list shows the changed files. The letter at the end is the kind of change: `M` modified, `U` new, `D` deleted, `R` renamed, `!` conflict.
2. Choose a file with the arrows and press `Space` to [see what changed in it](#what-changed).
3. Press `+` to stage the file for the commit. It moves to "Staged Changes" and the next one is selected. On the "Changes" header, `+` stages all files at once.
4. Press `Tab` and type a message. `Enter` adds a new line to the message.
5. Press `Tab`, and on the `✓ Commit` button press `Enter`.

If you stage nothing, the program asks whether to commit all changes.

You can also [push a commit right away, amend it or make it on a new branch](#other-kinds-of-commits).

On the list of changes:

| Shortcut | Action |
|---|---|
| `Enter` | show the changes and go to them; on a header: collapse or expand the group |
| `Space` | the same, but stay on the list |
| `+` or `=` | stage |
| `-` | unstage; the file on disk does not change |
| `Delete`, `Backspace` | discard the changes, after confirmation; a new file disappears from the disk |
| `Tab`, `Shift+Tab` | move between the message, the button and the list |
| `↓` from the last file | go to the [commit history](#commit-history) |
| `Ctrl+Enter`\* in the message | make the commit |

- **Discarded changes cannot be recovered.** The file goes back to the staged version, or to the last commit if there is none.
- **A commit includes what is on disk.** The program asks about unsaved files.
- **Changes made in the terminal**, for example with `git add`, appear on the list after a few seconds. `F1` and "Git: Refresh" refreshes it right away.
- **A conflict** (`!`) opens as an ordinary file. [How to resolve it](#when-there-is-a-conflict).
- From the palette (`F1`) there are also commands for the open file, such as "Git: Open Changes" and "Git: Stage Changes".

### Other kinds of commits

The `✓ Commit` button has an arrow `⌄` at the end. To open the list, go to the button (`Tab`) and press `→`, or click the arrow.

| Item | What happens |
|---|---|
| `Commit & Push` | the commit is made and goes to the server right away |
| `Commit (Amend)` | the staged changes are added to the last commit, and the message you typed replaces its message; an empty field keeps the existing one |
| `Create New Branch & Commit` | the program asks for a name, creates the branch and makes the commit on it; the previous branch does not change |
| `Commit & Force Push` | the commit is made, and the branch on the server is replaced with yours |
| `Amend & Force Push` | the last commit is amended and replaces its previous version on the server |

- **Which option amends a commit?** Not pushed yet: `Commit (Amend)`. Already pushed: `Amend & Force Push`, because the server has its previous version.
- **Changing only the message:** type a new one and choose `Commit (Amend)`. If you have unstaged changes, the program asks whether to include them (`Yes`) or change only the message (`Change Message Only`).
- **`Force Push` changes the history on the server.** The program asks for approval every time and names the branch it will replace. On a branch that others also work on, use the ordinary `Commit & Push`.
- **"Can't force push":** someone pushed commits to this branch that you do not have. The program will not delete them. Your commit stayed on your side; [pull the changes](#pull-and-push) first.
- **A grayed-out item** does not apply right now, for example there are no changes or the repository has no server. During a merge you cannot amend a commit or create a branch.
- `Commit (Amend)` is also in the palette (`F1`), the others only on this list.

### What changed

The changes are shown in two columns: the previous version on the left, the new one on the right. Deleted lines have a red background and a `-` sign, added ones a green background and `+`. The slashes `╱╱╱` fill the space where the other side has extra lines.

| Shortcut | Action |
|---|---|
| `F7`, `Shift+F7` | next, previous change; also `Alt+F5`, `Shift+Alt+F5` |
| `Ctrl+B` | hide or show the side bar |
| `Ctrl+F` | search the side with the cursor |
| `Ctrl+W` | close the comparison |

- **On the right you can edit the file right away** and save it with `Ctrl+S`. The left side is read-only, as are both sides of a file that is already staged.
- To go to the other side, click it or use `F1` and "Focus Other Side of Comparison".
- `F1` and "Git: Open File" opens the file itself at the same place.

### Commit history

Press `Ctrl+K H`, that is, `Ctrl+K`, release and `H` alone. Below the list of changes there is the "Graph" section with commits, newest first. The lines on the left show the branches and the places where they join, `◉` is where you are now, and the colored labels are branches and tags.

**To see what a commit changed:**

1. Choose a commit with the arrows and press `Enter`. Below it you will see its identifier, author, date, message and the list of files.
2. Go down to a file with the arrow and press `Space`. On the right you will see [the changes in two columns](#what-changed).

| Shortcut | Action |
|---|---|
| `Enter` | commit: expand or collapse; file: show the changes and go to them |
| `Space` | commit: show [what you can do with it](#what-you-can-do-with-a-commit); file: show the changes and stay on the list |
| `→`, `←` | expand; collapse or go back to the commit |
| `Home`, `End` | the newest, the oldest loaded commit; older ones load by themselves |

**Commits from another branch:** select the "Graph" header (`Home`) and press `Space`, or click "Auto" next to it. "Auto" is the current branch together with its counterpart on the server, and "All" is all branches and tags. You can also choose a single branch from the list. `Enter` on the header collapses the whole section.

### What you can do with a commit

Select a commit in the history and press `Space`. With the mouse: the right button or `…` in the selected line.

| Item | What happens |
|---|---|
| `Checkout (Detached)` | the files go back to their state from this commit; to return, [switch to a branch](#branches) |
| `Create Branch...` | creates a branch that starts at this commit |
| `Create Tag...` | creates a tag; you can skip the message with `Enter` |
| `Cherry Pick` | the changes from this commit are repeated on the current branch as a new commit |
| `Revert Commit` | creates a new commit that reverses the changes from this one; the history stays as it is |
| `Undo Last Commit` | only the newest one: the commit disappears, its changes stay in the files, and its message returns to the field |
| `Reset to Commit...` | the branch goes back to this commit and the newer ones disappear from it; the program asks what to do with their changes |
| `Compare with Remote`, `Compare with...` | a list appears above the history with the files that differ between this commit and the branch on the server, or the branch or tag you choose; `Delete` or `Backspace` closes it |
| `Copy Commit ID`, `Copy Commit Message` | the identifier or the message goes to the clipboard |

- **How to copy a commit from another branch (cherry-pick):** switch to the branch where it should go, choose "All" or that other branch in the history, select the commit, press `Space` and choose "Cherry Pick".
- **`Revert` or `Reset`?** If the commit is already on the server, use "Revert Commit". "Undo Last Commit" and "Reset to Commit..." change the history, so they are for commits that have not been pushed yet. Pushed ones come back with the next pull.
- **The question on a reset:** `Keep Changes` leaves the changes from the newer commits in the files, staged. `Discard Changes` removes them. In neither case does the program overwrite your uncommitted changes.
- **A commit that joins branches (merge):** for `Revert` and `Cherry Pick` the program asks for approval, because they then cover everything the merge brought in.
- **A conflict** is resolved [the same way as when pulling](#when-there-is-a-conflict).
- From the palette (`F1`) there are also "Git: Revert Commit...", "Git: Cherry Pick...", "Git: Reset to Commit...", "Git: Undo Last Commit" and "Git: Create Tag...". If no commit is selected in the history, the first three ask for its identifier.

### History of a single file

Below the file tree in the Explorer there is a collapsed "Timeline" section. It shows the commits that changed the open file, also from before it was renamed.

1. Open a file, press `F1`, type `timeline` and press `Enter`. For a file that is not open: the right button in the Explorer and "Open Timeline".
2. Choose a commit with the arrows and press `Space` to see what it changed in this file. `Enter` goes to the changes.

The down arrow from the last file in the tree also leads to this section. `Enter` on the header collapses and expands it.

### Branches

The current branch is shown at the bottom of the window, on the status bar, next to the `⎇` sign. To switch it:

1. Press `F1`, type `checkout` and press `Enter`. With the mouse, just click the branch name at the bottom.
2. Type the start of the name or choose a branch with the arrows. The list has the branches from this computer, those from the server ("remote branches") and tags, most recently changed first.
3. Press `Enter`. Open files show their content from that branch.

To **create a new branch**, type its name on the same list and choose "+ Create new branch...". It starts at the current place. "+ Create new branch from..." first asks which branch to start from.

To **delete a branch**, press `F1` and choose "Git: Delete Branch...". If commits that exist nowhere else would disappear with it, the program asks.

**Do you have uncommitted changes in files that differ on the other branch?** The program asks what to do with them:

| Button | What happens |
|---|---|
| `Stash & Checkout` | the changes are put away for later; `F1` and "Git: Pop Latest Stash" brings them back |
| `Migrate` | the changes move to the other branch |
| `Force Checkout` | the changes disappear **permanently**; the program asks once more |
| `Cancel` | nothing changes |

### Pull and push

Next to the branch on the status bar you can see the connection to the server, for example GitLab:

| Sign | Meaning |
|---|---|
| `↻` | here and on the server everything is the same |
| `↻ 1↓ 2↑` | 1 commit is waiting to be pulled, 2 to be pushed |
| `⇡ Publish` | the branch is not on the server yet |

The easiest way is to **pull and push at once**: click this sign, or press `F1`, type `git sync` and press `Enter`. After a commit, the button above the list of changes does the same: "↻ Sync Changes", or "⇡ Publish Branch" for a new branch.

Separately, also from the palette (`F1`), there are:

| Command | Action |
|---|---|
| "Git: Fetch" | check what is new on the server; the files do not change |
| "Git: Pull" | pull commits |
| "Git: Pull (Rebase)" | pull commits and put yours after them |
| "Git: Push" | push your commits |
| "Git: Publish Branch..." | push a new branch |

- **The number to pull comes from the last check.** The program does not contact the server on its own, so use "Git: Fetch" first.
- **Pulling and pushing run in the background.** You then see "Syncing..." at the bottom, and you can keep typing.
- **"have new commits"**: there are commits both on your side and on the server. `Merge` joins them with an extra commit, and `Rebase` puts yours after those from the server.

### Password, token and SSH key

When the server asks for something, a field appears at the top of the window. Type the answer and press `Enter`. `Escape` stops the pull or push.

- **The password and token are not visible**: there are dots instead of characters. They cannot be copied either.
- **GitLab and GitHub** usually do not accept the account password. Paste an access token into the password field.
- **The program remembers nothing.** To avoid typing the password every time, use `ssh-agent` or the Git setting `credential.helper`. On a Mac, Git usually saves the password in the keychain by itself.
- **The first connection over SSH** requires approval: compare the fingerprint with the one given by the server's administrator, choose "yes" with the arrow and press `Enter`. `Enter` alone means "no".
- **A hardware key (FIDO):** when the program says "Touch your security key", touch it. `Enter` does nothing there, and `Escape` stops the pull or push. If the key has a PIN, a field for it appears first.

### Signed commits and tags

The program signs commits and tags when your Git settings say so (`commit.gpgSign`, `tag.gpgSign`).

- **An SSH key:** if it has a passphrase, a field appears at the top of the window.
- **A hardware key (FIDO):** the button shows "Committing..." until you touch the key. SSH does not pass on any other sign, so look at the key: it usually blinks.
- **A GPG key:** the program cannot ask for its passphrase. If you see "Git can't sign", open the terminal (`Ctrl+J`), type `export GPG_TTY=$(tty); echo | gpg --clearsign`, enter the passphrase and make the commit again. GPG remembers the passphrase for some time, usually 10 minutes from the last use.
- **A signed tag needs a message**, so do not leave that field empty.

### When there is a conflict

The same part was changed in two places, for example on your side and on the server. The program says "There are merge conflicts", and "(Merging)", "(Rebasing)", "(Cherry-picking)" or "(Reverting)" appears next to the branch.

1. Open the Git view: `Ctrl+K G`. Files with a conflict are in the "Merge Changes" group and have `!`.
2. Open a file with `Enter`. Your version and the other one are between the markers `<<<<<<<`, `=======` and `>>>>>>>`. Keep the right content and delete the markers.
3. Save the file (`Ctrl+S`), go back to the list and press `+`.
4. When all files are ready:
   - with "(Merging)", type a message and make the commit,
   - in the other cases, press the "✓ Continue" button. The message is already there. With "(Rebasing)" the next commit may have a conflict too.

To give up and go back to the previous state, press `F1`, type `git abort` and press `Enter`. The palette shows only the command that stops the operation in progress, for example "Git: Abort Merge".

### More room for the comparison

Press `Ctrl+B` or click the `⎇` icon: the side bar hides and both columns get wider. The bar comes back when:

- you press `Ctrl+B`,
- **you point the mouse at one of the icons on the left** and keep the pointer there for a moment. The cursor stays in the comparison, so you can keep typing,
- you click an icon.

## Terminal

| Shortcut | Action |
|---|---|
| `Ctrl+J`, ``Ctrl+` ``\* | open the terminal or return to it, for example after opening a file; from the terminal: hide it, the shell keeps running |
| `Ctrl+Shift+J`\*, ``Ctrl+Shift+` ``\* | another terminal; without extended keys: `F1` and "Create New Terminal" |
| `Ctrl+Shift+W`\* | end the shell together with the running program and close its tab; after the last one the panel disappears. Without extended keys: `exit` or `F1` and "Kill the Active Terminal Instance" |
| `Ctrl+]`, `Ctrl+[`\* | next, previous terminal |
| `Ctrl+Shift+[`\*, `Ctrl+Shift+]`\* or `Shift+PageUp`, `Shift+PageDown` | scroll by a page |
| `Ctrl+Shift+↑`, `Ctrl+Shift+↓` | scroll by a line |
| `Shift+Home`, `Shift+End` | the start, the end of the scrolled content |
| `Ctrl+C`, `Ctrl+Shift+C`\* | copy the selected text; without a selection `Ctrl+C` interrupts the program |
| `Escape` | clear the selection |
| `Ctrl+Shift+V`\* | paste text copied in the program; the terminal's own shortcut pastes text from your computer |

From the palette (`F1`): "Toggle Maximized Panel" enlarges the panel to the full height, "Terminal: Clear" clears the content, and "Terminal: Select All" selects all of it.

The other keys go to the shell, such as `Ctrl+C`, `Ctrl+D` (end of input), `Ctrl+W` (delete a word) or `Ctrl+R`. The exceptions are the same as in VS Code, including `F1`, `F6`, `Ctrl+P`, `Ctrl+E`, `Ctrl+J`, `Ctrl+K` and `Ctrl+Q`. A shortcut that starts with `Ctrl+K` goes to the program as a whole.

## Files and tabs

| Shortcut | Action |
|---|---|
| `Ctrl+P`, `Ctrl+E` | open a file by name |
| `Ctrl+N`, `Ctrl+O` | new file, open a file or folder ([File menu](#file-menu)) |
| `Ctrl+S`, `Ctrl+K S` | save, save all |
| `Ctrl+W` | close the file's tab; does not work from the terminal |
| `Ctrl+K W` | close all tabs; the program asks about unsaved files |
| `Ctrl+K U` | close tabs without unsaved changes |
| `Ctrl+K P` | copy the full path of the open file |
| `Ctrl+]`, `Ctrl+PageDown` | next tab |
| `Ctrl+[`\*, `Ctrl+PageUp` | previous tab |
| `Alt+1`…`Alt+9` | the tab with that number |
| `Ctrl+K Shift+←`, `Ctrl+K Shift+→` | move the tab left, right; also `Ctrl+Shift+PageUp`, `Ctrl+Shift+PageDown` |
| `Ctrl+Q` | quit |

From the palette (`F1`): "Close Other Editors in Group" leaves only the active tab, and "Close Editors to the Right in Group" closes the tabs to its right.

## Command Palette and file list

| Shortcut | Action |
|---|---|
| `F1`, `Ctrl+Shift+P`\* | Command Palette |
| `Ctrl+P` | file list; pressing it again selects the next one |
| `↑`, `↓`, `PageUp`, `PageDown`, `Ctrl+Home`, `Ctrl+End` | choose an item |
| `Enter` | run the command or open the file |
| `Escape` | close the list |

On the file list, `name:12` opens the file at line 12, and `name:12:5` also at column 5. A full path opens a file from outside the folder. The `>` character at the start turns the list into the palette.

## Find and replace in a file

| Shortcut | Action |
|---|---|
| `Ctrl+F` | find; the field starts with the word under the cursor or the selection |
| `Ctrl+H` | replace; with a selection within one line the cursor goes straight to the "Replace" field |
| `Enter`, `F3` | next match; `F3` also works after the window is closed |
| `Shift+F3`, `Shift+Enter`\* | previous match |
| `Ctrl+F3` | next occurrence of the word under the cursor |
| `Alt+Enter` | select all matches |
| `Enter` in the "Replace" field | replace the current match |
| `Ctrl+Alt+Enter`\* | replace all |
| `Tab`, `Shift+Tab` | move between fields and buttons |
| `Space`, `Enter` on a button | turn an option on or off, replace all (`All`) |
| `Escape` | close the window |

| Button | Shortcut | Option |
|---|---|---|
| `Aa` | `Alt+C` | match case |
| `ab` | `Alt+W` | whole words only |
| `.*` | `Alt+R` | regular expression |
| `≡` | `Alt+L` | only in the selected text |
| `AB` | `Alt+P` | preserve case when replacing |

## Find and replace in the project

| Shortcut | Action |
|---|---|
| `Ctrl+Shift+F`\* | find; starts with the selection in the editor |
| `Ctrl+Shift+H`\* | replace |
| `F4`, `Shift+F4` | open the next, previous match |
| `Tab`, `Shift+Tab` | move between fields, buttons and results |
| `Ctrl+Shift+J`\* in this view or the `…` button | show or hide the "files to include" and "files to exclude" fields |
| `Escape` | stop a long search; in the "Replace" field, hide that field |

Without extended keys, open search from the palette: `F1` and "Find in Files" or "Replace in Files".

In the fields:

| Shortcut | Action |
|---|---|
| `Enter` | search right away, without waiting for you to stop typing |
| `↓`, `↑` | the next field or the results, the previous field |
| `Alt+C`, `Alt+W`, `Alt+R` | match case, whole words, regular expression |
| `Alt+P` | preserve case when replacing |
| `Ctrl+Alt+Enter`\* or the `All` button | replace all, after confirmation |

When the `⊘` button next to "files to exclude" is off, files listed in `.gitignore` and folders such as `node_modules` are searched too.

On the list of results:

| Shortcut | Action |
|---|---|
| `↑`, `↓`, `Home`, `End`, `PageUp`, `PageDown` | move through the list; `↑` from the first line goes back to the fields |
| `Enter` | open the match and go to it |
| `Space` | show the match but stay on the list; collapse or expand a file |
| `→`, `←` | expand a file, collapse it or go to it from a match |
| `Delete`, `Backspace` | remove the match or file from the list; replacing will skip it |
| `Ctrl+C` | copy the match, or on a file all its matches; "Search: Copy All" from the palette copies the whole list |
| `Ctrl+Alt+C` on a file | copy its path |
| `Ctrl+Shift+1`\* or "Search: Replace" from the palette | replace the match, or on a file all its matches |

## Editing

The shortcuts for the cursor, selecting, deleting and the clipboard also work in text fields, such as the palette.

| Shortcut | Action |
|---|---|
| `Ctrl+←`, `Ctrl+→` | move by a word |
| `Home`, `End` | the start, the end of the line |
| `Ctrl+Home`, `Ctrl+End` | the start, the end of the file |
| `Ctrl+↑`, `Ctrl+↓` | scroll without moving the cursor |
| `Shift` with the above and with the arrows | select (does not apply to scrolling) |
| `Ctrl+A` | select all |
| `Ctrl+C`, `Ctrl+X`, `Ctrl+V` | copy, cut, paste; without a selection in a file, applies to the whole line |
| `Ctrl+Z` | undo; the selection also returns, and the view scrolls to the place of the change |
| `Ctrl+Y`, `Ctrl+Shift+Z`\* | redo |
| `Ctrl+Backspace`\*, `Ctrl+Delete` | delete the word before the cursor, after the cursor |
| `Alt+↑`, `Alt+↓` | move the line |
| `Ctrl+Shift+Alt+↑`, `Ctrl+Shift+Alt+↓` | duplicate the line |
| `Shift+Alt+→`, `Shift+Alt+←` | expand, shrink the selection |
| `Shift+Alt+↑`, `Shift+Alt+↓` | add a [cursor](#multiple-cursors) above, below |
| `Shift+Alt+I` | a cursor at the end of every selected line |
| `Ctrl+K D` | select the word, then [the next identical ones](#multiple-cursors) |
| `Ctrl+K Ctrl+D` | skip the most recently selected word and select the next one |
| `Ctrl+Shift+L`\* | select all identical words |
| `Ctrl+D`, `Ctrl+Shift+K`\* | delete the line with the cursor or all selected lines; `Ctrl+D` works only in a file, not in text fields |
| `Ctrl+Enter`\*, `Ctrl+Shift+Enter`\* | new line below, above |
| `Tab`, `Shift+Tab` | increase, decrease the indentation of the selected lines |
| `Ctrl+/` | add or remove a line comment |
| `Ctrl+Shift+A`\* | block comment |
| `Ctrl+K Ctrl+C`, `Ctrl+K Ctrl+U` | add a comment, remove a comment |
| `Ctrl+K Ctrl+X` | remove spaces from the ends of lines |
